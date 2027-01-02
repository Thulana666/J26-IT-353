-- Component 2 update: ESP32 loggers upload straight to Supabase.
--
-- The device no longer needs the Node.js backend to be reachable: it calls
--   POST https://<project>.supabase.co/rest/v1/rpc/cold_chain_ingest_readings
--   headers  apikey: <publishable key>, Content-Type: application/json
--   body     { "p_device_code": "ESP32-C3", "p_device_key": "ccd_...",
--              "p_readings": [ { "device_id": "ESP32-C3", "recorded_at": "2026-12-03T10:00:00Z",
--                                "temperature": 5.2, "humidity": 58.5, "lat": 6.9271, "lng": 79.8612,
--                                "speed_kmh": 35.5 }, ... ] }
--
-- Additive only; no table is dropped or recreated:
--   * cold_chain_ingest_readings(): checks the device's own key (stored as a
--     SHA-256 hash, as for the backend API), validates each reading and files
--     it under the trip that used this device at the reading's recorded_at
--     (trip start .. delivery). The payload needs no trip id; a buffered
--     reading that arrives late still reaches its trip, and a reading recorded
--     after a delivery is refused instead of being filed under a finished trip.
--     The publishable key alone cannot write anything: the table itself has no
--     insert policy for anon.
--   * cold_chain_readings.processed_at: null until the backend has added
--     data-quality flags, observed alerts and the risk prediction for the
--     reading (readings sent to the backend API get it at once, by default).
--   * indexes for the device -> trip lookup and the backend's pending queue.

-- ---------------------------------------------------------------------------
-- Pending readings for the backend
-- ---------------------------------------------------------------------------

-- Existing rows and readings stored through the backend API are processed.
alter table public.cold_chain_readings
  add column if not exists processed_at timestamptz default now();

comment on column public.cold_chain_readings.processed_at is
  'When the backend added quality flags, alerts and risk for this reading; null = uploaded straight to Supabase and still pending.';

create index if not exists cold_chain_readings_pending_idx
  on public.cold_chain_readings (shipment_id, recorded_at) where processed_at is null;
create index if not exists cold_chain_readings_device_idx
  on public.cold_chain_readings (device_id, recorded_at desc);
create index if not exists cold_chain_shipments_device_trip_idx
  on public.cold_chain_shipments (device_id, trip_started_at desc) where device_id is not null;

-- ---------------------------------------------------------------------------
-- Ingest
-- ---------------------------------------------------------------------------

-- A number field of a reading under any of its accepted names; null when
-- absent or null. Wrong types and values outside the sensor's range raise.
create or replace function public.cold_chain_reading_number(
  p_item  jsonb,
  p_names text[],
  p_min   numeric,
  p_max   numeric
)
returns numeric
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_name  text;
  v_value jsonb;
  v_num   numeric;
begin
  foreach v_name in array p_names loop
    if p_item ? v_name then
      v_value := p_item -> v_name;
      exit;
    end if;
  end loop;
  if v_value is null or jsonb_typeof(v_value) = 'null' then
    return null;
  end if;
  if jsonb_typeof(v_value) <> 'number' then
    raise exception '% must be a number or null', v_name;
  end if;
  v_num := (v_value #>> '{}')::numeric;
  if v_num < p_min or v_num > p_max then
    raise exception '% must be between % and %', v_name, p_min, p_max;
  end if;
  return v_num;
end;
$$;

-- Same rules as the backend's POST /api/cold-chain/readings (validation.js).
-- Answers { accepted, duplicates: [recorded_at], rejected: [{ index, error }],
-- shipments: [shipment numbers] }; a bad key or body raises (HTTP 4xx).
create or replace function public.cold_chain_ingest_readings(
  p_device_code text,
  p_device_key  text,
  p_readings    jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_device     public.cold_chain_devices;
  v_now        timestamptz := now();
  v_item       jsonb;
  v_index      int := -1;
  v_raw_at     jsonb;
  v_text_at    text;
  v_at         timestamptz;
  v_temp       numeric;
  v_hum        numeric;
  v_lat        numeric;
  v_lng        numeric;
  v_speed      numeric;
  v_vib        numeric;
  v_trip_id    uuid;
  v_trip_test  boolean;
  v_trip_no    text;
  v_rows       int;
  v_accepted   int := 0;
  v_duplicates jsonb := '[]'::jsonb;
  v_rejected   jsonb := '[]'::jsonb;
  v_shipments  text[] := '{}';
begin
  -- The device and its own key: the publishable key alone is not enough.
  select * into v_device from public.cold_chain_devices where device_code = p_device_code;
  if not found or p_device_key is null
     or v_device.key_hash <> encode(sha256(convert_to(p_device_key, 'UTF8')), 'hex') then
    raise exception 'Invalid device credentials' using errcode = '28000';
  end if;
  if not v_device.is_active then
    raise exception 'This device is deactivated' using errcode = '28000';
  end if;
  if p_readings is null or jsonb_typeof(p_readings) <> 'array' or jsonb_array_length(p_readings) = 0 then
    raise exception 'p_readings must be a non-empty array of readings' using errcode = '22023';
  end if;
  if jsonb_array_length(p_readings) > 300 then
    raise exception 'At most 300 readings per request' using errcode = '22023';
  end if;

  for v_item in select value from jsonb_array_elements(p_readings) loop
    v_index := v_index + 1;
    begin
      if jsonb_typeof(v_item) <> 'object' then
        raise exception 'must be an object';
      end if;
      if v_item ? 'device_id' and v_item ->> 'device_id' is distinct from p_device_code then
        raise exception 'device_id % is not the device sending it', v_item ->> 'device_id';
      end if;

      -- Sensor time: ISO 8601 with a time zone, or Unix seconds.
      v_raw_at := coalesce(v_item -> 'recorded_at', v_item -> 'recordedAt');
      v_text_at := v_raw_at #>> '{}';
      v_at := case jsonb_typeof(v_raw_at)
        when 'number' then to_timestamp(v_text_at::double precision)
        when 'string' then case
          when v_text_at ~* '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2})$'
            then v_text_at::timestamptz
          end
        end;
      if v_at is null then
        raise exception 'recorded_at must be an ISO 8601 date-time with a time zone, or Unix time in seconds';
      end if;
      if v_at < '2020-01-01T00:00:00Z'::timestamptz then
        raise exception 'recorded_at is before 2020: the device clock is not set (sync it with NTP or GPS time)';
      end if;
      if v_at > v_now + interval '2 minutes' then
        raise exception 'recorded_at is in the future: check the device clock';
      end if;

      v_temp  := public.cold_chain_reading_number(v_item, array['temperature', 'temperature_c', 'temperatureC'], -60, 85);
      v_hum   := public.cold_chain_reading_number(v_item, array['humidity', 'humidity_pct', 'humidityPct'], 0, 100);
      v_lat   := public.cold_chain_reading_number(v_item, array['lat', 'latitude'], -90, 90);
      v_lng   := public.cold_chain_reading_number(v_item, array['lng', 'lon', 'longitude'], -180, 180);
      v_speed := public.cold_chain_reading_number(v_item, array['speed_kmh', 'speedKmh'], 0, 250);
      v_vib   := public.cold_chain_reading_number(v_item, array['vibration_g', 'vibrationG'], 0, 16);
      if (v_lat is null) <> (v_lng is null) then
        raise exception 'lat and lng must be sent together';
      end if;
      if v_lat = 0 and v_lng = 0 then
        raise exception '0, 0 is not a GPS fix; send null when the GPS has no fix';
      end if;
      if v_temp is null and v_hum is null and v_lat is null then
        raise exception 'has no temperature, humidity or GPS value';
      end if;

      -- The trip that used this device when the reading was taken.
      select c.shipment_id, c.is_test, s.shipment_number
        into v_trip_id, v_trip_test, v_trip_no
        from public.cold_chain_shipments c
        join public.shipments s on s.id = c.shipment_id
       where c.device_id = v_device.id
         and c.trip_status in ('in_transit', 'delivered')
         and c.trip_started_at <= v_at
         and (c.delivered_at is null or v_at <= c.delivered_at)
       order by c.trip_started_at desc
       limit 1;
      if v_trip_id is null then
        raise exception 'no trip of this device was in progress at %', v_text_at;
      end if;
      if v_device.device_type = 'simulator' and not v_trip_test then
        raise exception 'a simulator can only report for test shipments';
      end if;

      insert into public.cold_chain_readings
        (shipment_id, pharmacy_id, device_id, source, recorded_at, received_at,
         temperature_c, humidity_pct, latitude, longitude, speed_kmh, vibration_g, processed_at)
      values
        (v_trip_id, null, v_device.id, case when v_device.device_type = 'simulator' then 'simulator' else 'device' end,
         v_at, v_now, v_temp, v_hum, v_lat, v_lng, v_speed, v_vib, null)
      on conflict (shipment_id, recorded_at) do nothing;
      get diagnostics v_rows = row_count;
      if v_rows = 0 then
        v_duplicates := v_duplicates || to_jsonb(v_text_at);
      else
        v_accepted := v_accepted + 1;
        if not v_trip_no = any(v_shipments) then
          v_shipments := v_shipments || v_trip_no;
        end if;
      end if;
    exception when others then
      v_rejected := v_rejected || jsonb_build_object('index', v_index, 'error', sqlerrm);
    end;
    v_trip_id := null;
  end loop;

  update public.cold_chain_devices set last_seen_at = v_now where id = v_device.id;
  return jsonb_build_object(
    'accepted', v_accepted,
    'duplicates', v_duplicates,
    'rejected', v_rejected,
    'shipments', to_jsonb(v_shipments)
  );
end;
$$;

-- Devices call the ingest function with the publishable key; nobody else
-- needs the helper. Direct writes to the readings table stay closed to anon.
revoke execute on function public.cold_chain_reading_number(jsonb, text[], numeric, numeric) from public, anon, authenticated;
revoke execute on function public.cold_chain_ingest_readings(text, text, jsonb) from public;
grant execute on function public.cold_chain_ingest_readings(text, text, jsonb) to anon, authenticated, service_role;
revoke insert, update, delete on public.cold_chain_readings from anon;
