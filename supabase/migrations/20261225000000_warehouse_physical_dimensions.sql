-- Component 3: physical dimensions for storage allocation.
--
--   carton_dimension_profiles   reusable shipping-carton sizes (suggestions)
--   shelf_dimension_presets     reusable shelf sizes (suggestions)
--   medicines                 + the medicine's own carton size and weight
--   storage_locations         + the location's own shelf size and load limit
--   warehouses                + how locations without measurements are treated
--
-- Profiles and presets only pre-fill forms. Medicines and locations keep their
-- own copies of the values, so changing a profile or preset never changes a
-- medicine or a location that already uses it.
--
-- record_inventory_movement() now also checks that the cartons physically fit
-- (same rules as the Python service, ai-service/warehouse/packing.py) inside
-- the transaction that moves the stock.
--
-- Additive: no table, column or row is removed, and medicines and locations
-- without measurements keep working on carton counts alone. Run after
-- 20261220000000_remove_member.sql. Safe to re-run. Sample measurements for the
-- sample warehouse: supabase/seed/sample_warehouse_dimensions.sql.

-- ---------------------------------------------------------------------------
-- Suggestion libraries
-- ---------------------------------------------------------------------------

create table if not exists public.carton_dimension_profiles (
  id                      uuid primary key default gen_random_uuid(),
  profile_name            text not null check (length(trim(profile_name)) between 1 and 80),
  length_cm               numeric(6, 1) not null check (length_cm > 0),
  width_cm                numeric(6, 1) not null check (width_cm > 0),
  height_cm               numeric(6, 1) not null check (height_cm > 0),
  -- Full carton, packaging included.
  gross_weight_kg         numeric(8, 3) not null check (gross_weight_kg > 0),
  -- upright_only: the height must stay vertical ("this way up").
  orientation_restriction text not null default 'none' check (orientation_restriction in ('none', 'upright_only')),
  packaging_category      text not null default 'standard'
                          check (packaging_category in ('standard', 'bulk', 'cold_chain', 'fragile', 'other')),
  description             text,
  -- One of the starting examples below (not an official or measured size).
  is_example              boolean not null default false,
  is_active               boolean not null default true,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);
create unique index if not exists carton_dimension_profiles_name_key
  on public.carton_dimension_profiles (lower(profile_name));

create table if not exists public.shelf_dimension_presets (
  id               uuid primary key default gen_random_uuid(),
  preset_name      text not null check (length(trim(preset_name)) between 1 and 80),
  length_cm        numeric(6, 1) not null check (length_cm > 0),
  width_cm         numeric(6, 1) not null check (width_cm > 0),
  height_cm        numeric(6, 1) not null check (height_cm > 0),
  max_load_kg      numeric(8, 1) not null check (max_load_kg > 0),
  -- Free height to keep above the top carton.
  clearance_cm     numeric(5, 1) not null default 0 check (clearance_cm >= 0),
  storage_category text not null default 'general'
                   check (storage_category in ('general', 'heavy_duty', 'cold_storage', 'secure', 'other')),
  description      text,
  is_example       boolean not null default false,
  is_active        boolean not null default true,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check (clearance_cm < height_cm)
);
create unique index if not exists shelf_dimension_presets_name_key
  on public.shelf_dimension_presets (lower(preset_name));

-- Starting examples. Illustrative sizes for the demo system: not WHO, GS1, ISO
-- or manufacturer figures. Existing rows (also edited ones) are left alone.
insert into public.carton_dimension_profiles
  (profile_name, length_cm, width_cm, height_cm, gross_weight_kg, orientation_restriction, packaging_category, description, is_example)
values
  ('Small',       20, 15, 10,  1.2, 'none',         'standard',   'Small medicine cartons', true),
  ('Medium',      30, 20, 15,  3.5, 'none',         'standard',   'General pharmaceutical products', true),
  ('Large',       40, 30, 25,  9.0, 'none',         'standard',   'Larger medicine shipping cartons', true),
  ('Extra Large', 60, 40, 35, 18.0, 'none',         'bulk',       'Bulk pharmaceutical shipments', true),
  ('Cold Chain',  40, 30, 30,  6.5, 'upright_only', 'cold_chain', 'Insulated cold-chain shipping boxes', true)
on conflict do nothing;

insert into public.shelf_dimension_presets
  (preset_name, length_cm, width_cm, height_cm, max_load_kg, clearance_cm, storage_category, description, is_example)
values
  ('Small Shelf',         60,  40, 40,  50, 5, 'general',      'Small bays and secure cabinets', true),
  ('Medium Shelf',        90,  60, 50, 100, 5, 'general',      'Standard shelving', true),
  ('Large Shelf',        120,  80, 60, 150, 5, 'general',      'Wide shelving for ambient stock', true),
  ('Heavy-Duty Shelf',   150, 100, 80, 250, 5, 'heavy_duty',   'Reinforced racking for heavy cartons', true),
  ('Cold Storage Shelf', 100,  60, 50, 100, 5, 'cold_storage', 'Cold-room shelving; the clearance keeps air moving', true)
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- The medicine's shipping carton (one medicines.unit)
-- ---------------------------------------------------------------------------

alter table public.medicines
  -- Where the values came from; the values below are what counts.
  add column if not exists carton_profile_id uuid references public.carton_dimension_profiles (id) on delete set null,
  add column if not exists carton_length_cm  numeric(6, 1),
  add column if not exists carton_width_cm   numeric(6, 1),
  add column if not exists carton_height_cm  numeric(6, 1),
  add column if not exists carton_weight_kg  numeric(8, 3),
  add column if not exists upright_only      boolean not null default false;

alter table public.medicines
  drop constraint if exists medicines_carton_check,
  -- All four values or none.
  add constraint medicines_carton_check check (
    num_nonnulls(carton_length_cm, carton_width_cm, carton_height_cm, carton_weight_kg) in (0, 4)
    and coalesce(least(carton_length_cm, carton_width_cm, carton_height_cm, carton_weight_kg), 1) > 0
  );

-- ---------------------------------------------------------------------------
-- The location's usable shelf space
-- ---------------------------------------------------------------------------

alter table public.storage_locations
  add column if not exists shelf_preset_id    uuid references public.shelf_dimension_presets (id) on delete set null,
  add column if not exists usable_length_cm   numeric(6, 1),
  add column if not exists usable_width_cm    numeric(6, 1),
  add column if not exists usable_height_cm   numeric(6, 1),
  add column if not exists max_load_kg        numeric(8, 1),
  add column if not exists clearance_cm       numeric(5, 1) not null default 0,
  -- demo: sample values. preset: taken from a preset, not measured.
  -- custom: entered by a manager. verified: confirmed as measured on site.
  add column if not exists measurement_source text;

alter table public.storage_locations
  drop constraint if exists storage_locations_measurements_check,
  add constraint storage_locations_measurements_check check (
    num_nonnulls(usable_length_cm, usable_width_cm, usable_height_cm, max_load_kg) in (0, 4)
    and coalesce(least(usable_length_cm, usable_width_cm, usable_height_cm, max_load_kg), 1) > 0
    and clearance_cm >= 0 and clearance_cm < coalesce(usable_height_cm, 'infinity')
  ),
  drop constraint if exists storage_locations_measurement_source_check,
  add constraint storage_locations_measurement_source_check check (
    (measurement_source is null) = (usable_length_cm is null)
    and (measurement_source is null or measurement_source in ('demo', 'preset', 'custom', 'verified'))
  );

alter table public.storage_locations
  add column if not exists dimension_configuration_status text
    generated always as (case when usable_length_cm is null then 'not_configured' else 'configured' end) stored;

alter table public.warehouses
  -- standard: a location or medicine without measurements is still usable, on
  --           carton counts alone, and shown as not physically checked.
  -- strict:   no stock goes anywhere that cannot be physically checked.
  add column if not exists physical_validation text not null default 'standard';
alter table public.warehouses
  drop constraint if exists warehouses_physical_validation_check,
  add constraint warehouses_physical_validation_check check (physical_validation in ('standard', 'strict'));

-- Same view as before with the measurements added at the end.
create or replace view public.storage_location_overview
with (security_invoker = true) as
select
  l.id                                           as storage_location_id,
  l.code                                         as location_code,
  l.level,
  l.accessibility,
  l.capacity_units,
  coalesce(s.occupied_units, 0)::integer         as occupied_units,
  (l.capacity_units - coalesce(s.occupied_units, 0))::integer as available_units,
  coalesce(s.batch_count, 0)::integer            as batch_count,
  l.is_active,
  r.id                                           as rack_id,
  r.code                                         as rack_code,
  r.distance_to_dispatch_m,
  z.id                                           as zone_id,
  z.code                                         as zone_code,
  z.name                                         as zone_name,
  z.zone_type,
  z.storage_condition,
  z.is_secure,
  w.id                                           as warehouse_id,
  w.code                                         as warehouse_code,
  w.name                                         as warehouse_name,
  l.shelf_preset_id,
  l.usable_length_cm,
  l.usable_width_cm,
  l.usable_height_cm,
  l.max_load_kg,
  l.clearance_cm,
  l.measurement_source,
  l.dimension_configuration_status
from public.storage_locations l
join public.warehouse_racks r on r.id = l.rack_id
join public.warehouse_zones z on z.id = r.zone_id
join public.warehouses w on w.id = z.warehouse_id
left join (
  select storage_location_id, sum(quantity) as occupied_units, count(*) as batch_count
  from public.warehouse_stock
  group by storage_location_id
) s on s.storage_location_id = l.id;

-- ---------------------------------------------------------------------------
-- Physical fit
--
-- A grid heuristic, not exact 3D packing. Cartons of one size stand in one
-- orientation in rows, columns and layers. Different sizes never share a
-- cross-section: each takes its own full-width slices along the shelf length.
-- Every arrangement it accepts can really be built (existing cartons may have
-- to be pushed together); it may refuse a mixed load that clever packing
-- could still fit. Keep in step with ai-service/warehouse/packing.py: both are
-- checked against ai-service/tests/fixtures/packing_cases.json.
-- ---------------------------------------------------------------------------

-- How one carton size stands on a shelf, per permitted orientation. per_slice:
-- cartons in one full-width, full-height slice; slices: how many fit in p_length.
create or replace function public.warehouse_carton_orientations(
  p_length numeric, p_width numeric, p_height numeric,
  p_carton_length numeric, p_carton_width numeric, p_carton_height numeric,
  p_upright_only boolean
)
returns table (
  seq integer, orientation text, along_length numeric, along_width numeric, layer_height numeric,
  per_slice integer, slices integer
)
language sql
immutable
set search_path = ''
as $$
  select o.seq, o.name, o.l, o.w, o.h,
         (div(greatest(p_width, 0), o.w) * div(greatest(p_height, 0), o.h))::integer,
         div(greatest(p_length, 0), o.l)::integer
  from (values
    (1, 'LWH', p_carton_length, p_carton_width,  p_carton_height, true),
    (2, 'LHW', p_carton_length, p_carton_height, p_carton_width,  false),
    (3, 'WLH', p_carton_width,  p_carton_length, p_carton_height, true),
    (4, 'WHL', p_carton_width,  p_carton_height, p_carton_length, false),
    (5, 'HLW', p_carton_height, p_carton_length, p_carton_width,  false),
    (6, 'HWL', p_carton_height, p_carton_width,  p_carton_length, false)
  ) as o(seq, name, l, w, h, upright)
  where o.upright or not coalesce(p_upright_only, false)
$$;

-- What a location physically holds, and how many more cartons of one medicine
-- fit. Stock without a carton size is ignored in the figures and reported in
-- `missing`, so the figures are then upper bounds.
create or replace function public.warehouse_location_fit(p_location_id uuid, p_medicine_id uuid default null)
returns table (
  missing            text[],   -- 'location', 'stock', 'carton': measurements not configured
  stock_fits         boolean,  -- the measured stock fits; null when the location is not measured
  used_length_cm     numeric,
  load_kg            numeric,
  -- For p_medicine_id (null without it, or without measurements):
  fits_empty         boolean,  -- a carton fits the empty shelf in a permitted orientation
  fits_no_clearance  boolean,  -- it would fit if the clearance were given up
  space_remaining    integer,  -- more cartons by space
  load_remaining     integer   -- more cartons by weight
)
language plpgsql
stable
set search_path = ''
as $$
declare
  v_loc     public.storage_locations;
  v_med     public.medicines;
  v_group   record;
  v_height  numeric;
  v_needed  numeric;
  v_others  numeric := 0;
  v_same    bigint := 0;
  v_misfit  boolean := false;
begin
  missing := '{}';
  used_length_cm := 0;
  load_kg := 0;

  select * into v_loc from public.storage_locations where id = p_location_id;
  if v_loc.usable_length_cm is null then
    missing := missing || 'location'::text;
  end if;
  if p_medicine_id is not null then
    select * into v_med from public.medicines where id = p_medicine_id;
    if v_med.carton_length_cm is null then
      missing := missing || 'carton'::text;
    end if;
  end if;
  v_height := v_loc.usable_height_cm - v_loc.clearance_cm;

  for v_group in
    select m.carton_length_cm as l, m.carton_width_cm as w, m.carton_height_cm as h, m.upright_only as upright,
           sum(st.quantity) as quantity, sum(st.quantity * m.carton_weight_kg) as weight
    from public.warehouse_stock st
    join public.batches b on b.id = st.batch_id
    join public.medicines m on m.id = b.medicine_id
    where st.storage_location_id = p_location_id
    group by 1, 2, 3, 4
  loop
    if v_group.l is null then
      missing := missing || 'stock'::text;
      continue;
    end if;
    load_kg := load_kg + v_group.weight;
    if v_loc.usable_length_cm is null then
      continue;
    end if;
    -- The orientation that takes the least shelf length.
    select min(ceil(v_group.quantity::numeric / o.per_slice) * o.along_length) into v_needed
    from public.warehouse_carton_orientations(
      v_loc.usable_length_cm, v_loc.usable_width_cm, v_height, v_group.l, v_group.w, v_group.h, v_group.upright) o
    where o.per_slice > 0 and o.slices > 0;
    if v_needed is null then
      v_misfit := true;
      v_needed := v_loc.usable_length_cm;
    end if;
    used_length_cm := used_length_cm + v_needed;
    -- Cartons of the same size and restriction share one block.
    if v_med.carton_length_cm is not null
       and (v_group.l, v_group.w, v_group.h, v_group.upright)
         = (v_med.carton_length_cm, v_med.carton_width_cm, v_med.carton_height_cm, v_med.upright_only) then
      v_same := v_same + v_group.quantity;
    else
      v_others := v_others + v_needed;
    end if;
  end loop;

  if v_loc.usable_length_cm is null then
    used_length_cm := null;
    return next;
    return;
  end if;
  stock_fits := not v_misfit and used_length_cm <= v_loc.usable_length_cm and load_kg <= v_loc.max_load_kg;

  if v_med.carton_length_cm is not null then
    select coalesce(max(o.per_slice * o.slices), 0) > 0 into fits_empty
    from public.warehouse_carton_orientations(
      v_loc.usable_length_cm, v_loc.usable_width_cm, v_height,
      v_med.carton_length_cm, v_med.carton_width_cm, v_med.carton_height_cm, v_med.upright_only) o;
    select coalesce(max(o.per_slice * o.slices), 0) > 0 into fits_no_clearance
    from public.warehouse_carton_orientations(
      v_loc.usable_length_cm, v_loc.usable_width_cm, v_loc.usable_height_cm,
      v_med.carton_length_cm, v_med.carton_width_cm, v_med.carton_height_cm, v_med.upright_only) o;
    select greatest(coalesce(max(o.per_slice * o.slices), 0) - v_same, 0) into space_remaining
    from public.warehouse_carton_orientations(
      v_loc.usable_length_cm - v_others, v_loc.usable_width_cm, v_height,
      v_med.carton_length_cm, v_med.carton_width_cm, v_med.carton_height_cm, v_med.upright_only) o;
    load_remaining := greatest(div(v_loc.max_load_kg - load_kg, v_med.carton_weight_kg), 0);
  end if;
  return next;
end;
$$;

-- "20 x 15 x 10 cm" without trailing zeros.
create or replace function public.warehouse_dimensions_text(p_length numeric, p_width numeric, p_height numeric)
returns text
language sql
immutable
set search_path = ''
as $$
  select trim_scale(p_length)::text || ' x ' || trim_scale(p_width)::text || ' x ' || trim_scale(p_height)::text || ' cm'
$$;

-- Physical state of every location of a warehouse, for the storage pages.
create or replace function public.warehouse_physical_overview(p_warehouse_id uuid)
returns table (
  storage_location_id uuid,
  missing             text[],
  stock_fits          boolean,
  used_length_cm      numeric,
  load_kg             numeric,
  -- [{ medicineId, remainingUnits }] for each measured medicine stored there.
  remaining           jsonb
)
language sql
stable
set search_path = ''
as $$
  select l.id, f.missing, f.stock_fits, f.used_length_cm, f.load_kg,
         coalesce((
           select jsonb_agg(jsonb_build_object('medicineId', held.medicine_id,
                                               'remainingUnits', least(mf.space_remaining, mf.load_remaining)))
           from (select distinct b.medicine_id
                 from public.warehouse_stock st
                 join public.batches b on b.id = st.batch_id
                 where st.storage_location_id = l.id) held
           cross join lateral public.warehouse_location_fit(l.id, held.medicine_id) mf
           where mf.space_remaining is not null
         ), '[]'::jsonb)
  from public.storage_locations l
  join public.warehouse_racks r on r.id = l.rack_id
  join public.warehouse_zones z on z.id = r.zone_id
  cross join lateral public.warehouse_location_fit(l.id) f
  where z.warehouse_id = p_warehouse_id
$$;

-- ---------------------------------------------------------------------------
-- Changing measurements: refused when the stock already there would not fit,
-- and written to audit_logs in the same transaction.
-- ---------------------------------------------------------------------------

create or replace function public.warehouse_set_location_measurements(
  p_location_id uuid,
  p_length_cm   numeric,
  p_width_cm    numeric,
  p_height_cm   numeric,
  p_max_load_kg numeric,
  p_clearance_cm numeric,
  p_source      text,
  p_preset_id   uuid default null,
  p_actor       uuid default null,
  p_actor_role  text default null
)
returns public.storage_locations
language plpgsql
set search_path = ''
as $$
declare
  v_before public.storage_locations;
  v_after  public.storage_locations;
  v_fit    record;
begin
  -- Same lock as put-aways, so stock cannot arrive between check and change.
  select * into v_before from public.storage_locations where id = p_location_id for no key update;
  if not found then
    raise exception 'Storage location not found' using errcode = 'P0002';
  end if;

  update public.storage_locations
  set usable_length_cm = p_length_cm, usable_width_cm = p_width_cm, usable_height_cm = p_height_cm,
      max_load_kg = p_max_load_kg, clearance_cm = coalesce(p_clearance_cm, 0),
      measurement_source = p_source, shelf_preset_id = p_preset_id
  where id = p_location_id
  returning * into v_after;

  select * into v_fit from public.warehouse_location_fit(p_location_id);
  if v_fit.load_kg > v_after.max_load_kg then
    raise exception 'Location % already holds % kg; the load limit cannot be % kg. Move stock first or check the measurement.',
      v_after.code, trim_scale(round(v_fit.load_kg, 1)), trim_scale(v_after.max_load_kg);
  end if;
  if not v_fit.stock_fits then
    raise exception 'The cartons already stored at location % would not fit % with % cm clearance. Move stock first or check the measurements.',
      v_after.code, public.warehouse_dimensions_text(p_length_cm, p_width_cm, p_height_cm), trim_scale(v_after.clearance_cm);
  end if;

  insert into public.audit_logs (actor_id, module, action, entity_type, entity_id, organization_id, actor_role, details)
  select p_actor, 'warehouse', 'location.measurements_updated', 'storage_location', v_after.id, w.organization_id, p_actor_role,
         jsonb_build_object(
           'code', v_after.code,
           'before', jsonb_build_object('lengthCm', v_before.usable_length_cm, 'widthCm', v_before.usable_width_cm,
             'heightCm', v_before.usable_height_cm, 'maxLoadKg', v_before.max_load_kg,
             'clearanceCm', v_before.clearance_cm, 'source', v_before.measurement_source),
           'after', jsonb_build_object('lengthCm', v_after.usable_length_cm, 'widthCm', v_after.usable_width_cm,
             'heightCm', v_after.usable_height_cm, 'maxLoadKg', v_after.max_load_kg,
             'clearanceCm', v_after.clearance_cm, 'source', v_after.measurement_source))
  from public.warehouse_racks r
  join public.warehouse_zones z on z.id = r.zone_id
  join public.warehouses w on w.id = z.warehouse_id
  where r.id = v_after.rack_id;

  return v_after;
end;
$$;

-- p_warehouse_id is the caller's warehouse: its locations are named in the
-- refusal, other warehouses' locations are only counted.
create or replace function public.warehouse_set_medicine_carton(
  p_medicine_id  uuid,
  p_length_cm    numeric,
  p_width_cm     numeric,
  p_height_cm    numeric,
  p_weight_kg    numeric,
  p_upright_only boolean,
  p_profile_id   uuid default null,
  p_warehouse_id uuid default null,
  p_actor        uuid default null,
  p_actor_role   text default null
)
returns public.medicines
language plpgsql
set search_path = ''
as $$
declare
  v_before public.medicines;
  v_after  public.medicines;
  v_own    text;
  v_other  integer;
begin
  -- Movements of this medicine hold a share lock on the row, so they finish first.
  select * into v_before from public.medicines where id = p_medicine_id for update;
  if not found then
    raise exception 'Medicine not found' using errcode = 'P0002';
  end if;

  update public.medicines
  set carton_length_cm = p_length_cm, carton_width_cm = p_width_cm, carton_height_cm = p_height_cm,
      carton_weight_kg = p_weight_kg, upright_only = coalesce(p_upright_only, false), carton_profile_id = p_profile_id
  where id = p_medicine_id
  returning * into v_after;

  select string_agg(l.location_code, ', ' order by l.location_code) filter (where l.warehouse_id = p_warehouse_id),
         count(*) filter (where l.warehouse_id is distinct from p_warehouse_id)
  into v_own, v_other
  from public.storage_location_overview l
  cross join lateral public.warehouse_location_fit(l.storage_location_id) f
  where f.stock_fits = false
    and exists (select 1 from public.warehouse_stock st
                join public.batches b on b.id = st.batch_id
                where st.storage_location_id = l.storage_location_id and b.medicine_id = p_medicine_id);
  if v_own is not null or v_other > 0 then
    raise exception 'The stock of % would not fit where it is stored now with cartons of % and % kg: %. Move stock first or check the measurements.',
      v_after.name, public.warehouse_dimensions_text(p_length_cm, p_width_cm, p_height_cm), trim_scale(p_weight_kg),
      concat_ws(' and ', 'location ' || v_own, case when v_other > 0 then v_other || ' location(s) in other warehouses' end);
  end if;

  insert into public.audit_logs (actor_id, module, action, entity_type, entity_id, organization_id, actor_role, details)
  values (
    p_actor, 'warehouse', 'medicine.carton_updated', 'medicine', v_after.id,
    (select organization_id from public.warehouses where id = p_warehouse_id), p_actor_role,
    jsonb_build_object(
      'name', v_after.name,
      'before', jsonb_build_object('lengthCm', v_before.carton_length_cm, 'widthCm', v_before.carton_width_cm,
        'heightCm', v_before.carton_height_cm, 'weightKg', v_before.carton_weight_kg, 'uprightOnly', v_before.upright_only),
      'after', jsonb_build_object('lengthCm', v_after.carton_length_cm, 'widthCm', v_after.carton_width_cm,
        'heightCm', v_after.carton_height_cm, 'weightKg', v_after.carton_weight_kg, 'uprightOnly', v_after.upright_only)));
  return v_after;
end;
$$;

-- ---------------------------------------------------------------------------
-- record_inventory_movement(): same signature and rules as in
-- 20261018000000_warehouse_order_fulfilment.sql, plus the physical check on
-- the destination (marked below) and a share lock on the medicine.
-- ---------------------------------------------------------------------------
create or replace function public.record_inventory_movement(
  p_batch_id             uuid,
  p_movement_type        text,
  p_quantity             integer,
  p_from_location_id     uuid default null,
  p_to_location_id       uuid default null,
  p_performed_by         uuid default null,
  p_performed_via        text default 'manual',
  p_fefo_compliant       boolean default null,
  p_fefo_override_reason text default null,
  p_reference            text default null,
  p_notes                text default null,
  p_today                date default current_date,
  -- The order pick whose reservation this movement consumes (dispatch of an order).
  p_pick_id              uuid default null,
  -- Idempotency key: a repeated key returns the movement it created.
  p_client_request_id    uuid default null
)
returns public.inventory_movements
language plpgsql
set search_path = ''
as $$
declare
  v_batch            public.batches;
  v_medicine         public.medicines;
  v_from_stock       public.warehouse_stock;
  v_from_warehouse   uuid;
  v_to               record;
  v_occupied         integer;
  v_fit              record;
  v_reserved         integer;
  v_pick             public.warehouse_order_picks;
  v_needs_quarantine boolean;
  v_movement         public.inventory_movements;
begin
  if p_client_request_id is not null then
    -- Concurrent duplicates wait here; the second one finds the first movement.
    perform pg_advisory_xact_lock(hashtextextended(p_client_request_id::text, 0));
    select * into v_movement from public.inventory_movements where client_request_id = p_client_request_id;
    if found then
      return v_movement;
    end if;
  end if;

  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Quantity must be a positive whole number';
  end if;

  -- Concurrent movements of the same batch run one after another.
  select * into v_batch from public.batches where id = p_batch_id for no key update;
  if not found then
    raise exception 'Batch not found' using errcode = 'P0002';
  end if;
  -- The carton size must not change while its fit is being checked.
  select * into v_medicine from public.medicines where id = v_batch.medicine_id for share;

  if v_batch.status = 'disposed' then
    raise exception 'Batch % has been disposed; it cannot be moved', v_batch.batch_number;
  end if;
  if p_movement_type = 'receive' and v_batch.expiry_date < p_today then
    raise exception 'Batch % expired on %; expired stock cannot be received',
      v_batch.batch_number, v_batch.expiry_date;
  end if;
  if p_movement_type = 'dispatch' and (v_batch.status <> 'active' or v_batch.expiry_date < p_today) then
    raise exception 'Batch % cannot be dispatched: only active, unexpired batches can leave the warehouse',
      v_batch.batch_number;
  end if;

  if p_pick_id is not null then
    select * into v_pick from public.warehouse_order_picks where id = p_pick_id;
    if not found then
      raise exception 'Order pick not found' using errcode = 'P0002';
    end if;
    if v_pick.status not in ('reserved', 'picked') or v_pick.batch_id <> p_batch_id
       or v_pick.storage_location_id is distinct from p_from_location_id or p_quantity > v_pick.quantity then
      raise exception 'The movement does not match the reserved order pick';
    end if;
  end if;

  -- Take stock out of the source location (never stock reserved for other orders).
  if p_from_location_id is not null then
    select * into v_from_stock
    from public.warehouse_stock
    where batch_id = p_batch_id and storage_location_id = p_from_location_id
    for no key update;
    if not found then
      raise exception 'Batch % is not stored at the source location', v_batch.batch_number;
    end if;
    v_reserved := public.warehouse_reserved_quantity(p_batch_id, p_from_location_id, p_pick_id);
    if v_from_stock.quantity - v_reserved < p_quantity then
      if v_reserved > 0 then
        raise exception 'Not enough unreserved stock: % unit(s) at the source location, % reserved for orders, % requested',
          v_from_stock.quantity, v_reserved, p_quantity;
      end if;
      raise exception 'Not enough stock: % unit(s) at the source location, % requested',
        v_from_stock.quantity, p_quantity;
    end if;

    if v_from_stock.quantity = p_quantity then
      delete from public.warehouse_stock where id = v_from_stock.id;
    else
      update public.warehouse_stock set quantity = quantity - p_quantity where id = v_from_stock.id;
    end if;

    select z.warehouse_id into v_from_warehouse
    from public.storage_locations l
    join public.warehouse_racks r on r.id = l.rack_id
    join public.warehouse_zones z on z.id = r.zone_id
    where l.id = p_from_location_id;
  end if;

  -- Put stock into the destination location.
  if p_to_location_id is not null then
    -- Locking the location serialises concurrent put-aways into it.
    select l.id, l.code, l.capacity_units, l.is_active,
           z.zone_type, z.storage_condition, z.is_secure, z.warehouse_id, w.physical_validation
    into v_to
    from public.storage_locations l
    join public.warehouse_racks r on r.id = l.rack_id
    join public.warehouse_zones z on z.id = r.zone_id
    join public.warehouses w on w.id = z.warehouse_id
    where l.id = p_to_location_id
    for no key update of l;
    if not found then
      raise exception 'Destination location not found' using errcode = 'P0002';
    end if;

    if not v_to.is_active then
      raise exception 'Location % is inactive', v_to.code;
    end if;
    if v_from_warehouse is not null and v_from_warehouse <> v_to.warehouse_id then
      raise exception 'Transfers must stay within one warehouse';
    end if;
    if v_to.storage_condition <> v_medicine.storage_condition then
      raise exception '% needs % storage; location % is %',
        v_medicine.name, v_medicine.storage_condition, v_to.code, v_to.storage_condition;
    end if;
    if v_medicine.is_controlled and not v_to.is_secure then
      raise exception '% is a controlled medicine and must be stored in a secure zone', v_medicine.name;
    end if;

    v_needs_quarantine := v_batch.status in ('quarantined', 'recalled') or v_batch.expiry_date < p_today;
    if v_needs_quarantine and v_to.zone_type <> 'quarantine' then
      raise exception 'Batch % is % and must be moved to a quarantine zone',
        v_batch.batch_number,
        case when v_batch.status = 'active' then 'expired' else v_batch.status end;
    end if;
    if not v_needs_quarantine and v_to.zone_type = 'quarantine' then
      raise exception 'Batch % is active; set its status to quarantined before moving it to quarantine',
        v_batch.batch_number;
    end if;

    select coalesce(sum(quantity), 0) into v_occupied
    from public.warehouse_stock
    where storage_location_id = p_to_location_id;
    if v_occupied + p_quantity > v_to.capacity_units then
      raise exception 'Location % has space for % more unit(s); % requested',
        v_to.code, v_to.capacity_units - v_occupied, p_quantity;
    end if;

    -- Physical check: carton size, clearance, load limit and shelf space.
    select * into v_fit from public.warehouse_location_fit(p_to_location_id, v_medicine.id);
    if v_fit.space_remaining is not null then
      if not v_fit.fits_empty then
        if v_fit.fits_no_clearance then
          raise exception 'Cartons of % (%) fit location % only without its required clearance',
            v_medicine.name, public.warehouse_dimensions_text(v_medicine.carton_length_cm, v_medicine.carton_width_cm, v_medicine.carton_height_cm), v_to.code;
        end if;
        raise exception 'Cartons of % (%) do not fit location % in any permitted orientation',
          v_medicine.name, public.warehouse_dimensions_text(v_medicine.carton_length_cm, v_medicine.carton_width_cm, v_medicine.carton_height_cm), v_to.code;
      end if;
      if v_fit.load_remaining < p_quantity then
        raise exception 'Location % can carry the weight of % more carton(s) of %; % requested',
          v_to.code, v_fit.load_remaining, v_medicine.name, p_quantity;
      end if;
      if v_fit.space_remaining < p_quantity then
        raise exception 'Location % has shelf space for % more carton(s) of %; % requested',
          v_to.code, v_fit.space_remaining, v_medicine.name, p_quantity;
      end if;
    end if;
    if cardinality(v_fit.missing) > 0 and v_to.physical_validation = 'strict' then
      raise exception 'Location % cannot be physically checked (no measurements for: %). This warehouse only stores stock where the fit is checked.',
        v_to.code, array_to_string(array_replace(array_replace(array_replace(v_fit.missing,
          'location', 'the shelf'), 'carton', 'cartons of ' || v_medicine.name), 'stock', 'other stock on the shelf'), ', ');
    end if;

    insert into public.warehouse_stock (batch_id, storage_location_id, quantity)
    values (p_batch_id, p_to_location_id, p_quantity)
    on conflict (batch_id, storage_location_id)
    do update set quantity = public.warehouse_stock.quantity + excluded.quantity;
  end if;

  insert into public.inventory_movements (
    batch_id, movement_type, quantity, from_location_id, to_location_id,
    performed_by, performed_via, fefo_compliant, fefo_override_reason, reference, notes, client_request_id
  )
  values (
    p_batch_id, p_movement_type, p_quantity, p_from_location_id, p_to_location_id,
    p_performed_by, p_performed_via, p_fefo_compliant, p_fefo_override_reason, p_reference, p_notes,
    p_client_request_id
  )
  returning * into v_movement;

  -- A batch whose last stock was disposed of is closed.
  if p_movement_type = 'disposal'
     and not exists (select 1 from public.warehouse_stock where batch_id = p_batch_id) then
    update public.batches set status = 'disposed' where id = p_batch_id;
  end if;

  return v_movement;
end;
$$;

-- ---------------------------------------------------------------------------
-- Triggers, row level security and grants
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
  f regprocedure;
begin
  foreach t in array array['carton_dimension_profiles', 'shelf_dimension_presets']
  loop
    execute format('drop trigger if exists %1$s_set_updated_at on public.%1$I', t);
    execute format(
      'create trigger %1$s_set_updated_at before update on public.%1$I
         for each row execute function public.set_updated_at()', t);
    -- Read by approved users like the medicine catalogue; written by the
    -- backend only (warehouse managers).
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "Approved users can read" on public.%I', t);
    execute format(
      'create policy "Approved users can read" on public.%I
         for select to authenticated using ((select public.is_approved_user()))', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;

  for f in
    select p.oid::regprocedure
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('record_inventory_movement', 'warehouse_carton_orientations', 'warehouse_location_fit',
                        'warehouse_dimensions_text', 'warehouse_physical_overview',
                        'warehouse_set_location_measurements', 'warehouse_set_medicine_carton')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end;
$$;

grant select on public.storage_location_overview to authenticated, service_role;
