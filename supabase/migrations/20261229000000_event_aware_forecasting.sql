-- Component 1: event-aware demand forecasting.
--
-- Additive only. Nothing existing is dropped, renamed or overwritten.
--   1. Medicine categories named like the event-to-medicine reference map
--      (frontend/src/lib/event-medicine-map.js), and a category on each
--      catalogue medicine that has none yet.
--   2. A district for the two SAMPLE pharmacies (demo data), so their demand
--      can be matched to event districts. Real pharmacies are not touched.
--   3. forecast_runs and demand_forecasts. Every run is a new row; earlier
--      forecasts are never overwritten.

-- ---------------------------------------------------------------------------
-- 1. Categories
-- ---------------------------------------------------------------------------

insert into public.medicine_categories (name, description) values
  ('Antipyretics and analgesics', 'Fever and pain relief, e.g. paracetamol'),
  ('Oral rehydration salts', 'ORS for fluid loss'),
  ('IV fluids', 'Intravenous fluids, e.g. sodium chloride 0.9%'),
  ('Antibiotics', 'Antibacterial medicines, e.g. amoxicillin'),
  ('Tetanus vaccine', 'Tetanus toxoid vaccines'),
  ('Long-term medicines', 'Chronic disease medicines, e.g. insulin, metformin'),
  ('Respiratory medicines', 'Bronchodilators and other respiratory medicines'),
  ('Opioid analgesics', 'Controlled strong pain relief'),
  ('Maternal health medicines', 'Obstetric medicines, e.g. oxytocin')
on conflict (name) do nothing;

update public.medicines m
set medicine_category_id = c.id
from (values
  ('Paracetamol', 'Antipyretics and analgesics'),
  ('Oral Rehydration Salts', 'Oral rehydration salts'),
  ('Sodium Chloride 0.9%', 'IV fluids'),
  ('Amoxicillin', 'Antibiotics'),
  ('Tetanus Toxoid Vaccine', 'Tetanus vaccine'),
  ('Insulin (soluble)', 'Long-term medicines'),
  ('Metformin', 'Long-term medicines'),
  ('Salbutamol', 'Respiratory medicines'),
  ('Morphine Sulfate', 'Opioid analgesics'),
  ('Oxytocin', 'Maternal health medicines')
) as v(medicine_name, category_name)
join public.medicine_categories c on c.name = v.category_name
where m.name = v.medicine_name
  and m.medicine_category_id is null;

-- ---------------------------------------------------------------------------
-- 2. Districts for the SAMPLE pharmacies only
-- ---------------------------------------------------------------------------

update public.pharmacies p
set location_id = l.id
from (values ('SAMPLE-PH-COL', 'Colombo'), ('SAMPLE-PH-KDY', 'Kandy')) as v(code, district)
join public.locations l on l.name = v.district and l.location_type = 'district'
where p.code = v.code
  and p.location_id is null;

-- ---------------------------------------------------------------------------
-- 3. Forecast runs and forecasts
-- ---------------------------------------------------------------------------

create table if not exists public.forecast_runs (
  id                 uuid primary key default gen_random_uuid(),
  status             text not null default 'running'
                     check (status in ('running', 'succeeded', 'failed')),
  model_version      text,
  -- Where the demand history came from: 'synthetic_seed' (demo), 'pos' (real
  -- sales) or 'mixed'. Shown on the dashboard so demo results are never read
  -- as real-world forecasts.
  data_provenance    text not null
                     check (data_provenance in ('synthetic_seed', 'pos', 'mixed')),
  includes_events    boolean not null default true,
  -- Forecasts start the day after history_end (the last day with sales data).
  history_start      date,
  history_end        date,
  horizon_days       integer not null check (horizon_days between 1 and 90),
  series_count       integer,
  event_count        integer,
  -- Validation/test metrics and settings copied from the model metadata.
  evaluation         jsonb,
  notes              text,
  error_message      text,
  triggered_by       uuid references auth.users (id) on delete set null,
  started_at         timestamptz not null default now(),
  finished_at        timestamptz
);

create index if not exists forecast_runs_started_idx on public.forecast_runs (started_at desc);

create table if not exists public.demand_forecasts (
  id                 uuid primary key default gen_random_uuid(),
  run_id             uuid not null references public.forecast_runs (id) on delete cascade,
  pharmacy_id        uuid not null references public.pharmacies (id) on delete restrict,
  medicine_id        uuid not null references public.medicines (id) on delete restrict,
  location_id        uuid references public.locations (id) on delete set null,
  forecast_date      date not null,
  horizon_day        integer not null check (horizon_day between 1 and 90),
  -- Normal expected demand: history-only model.
  normal_qty         numeric(12, 2) not null check (normal_qty >= 0),
  -- Event-aware expected demand, with an empirical interval from validation errors.
  event_aware_qty    numeric(12, 2) check (event_aware_qty >= 0),
  lower_qty          numeric(12, 2) check (lower_qty >= 0),
  upper_qty          numeric(12, 2) check (upper_qty >= 0),
  related_event_ids  uuid[] not null default '{}',
  -- [{event_id, subject, mapped_direction, scope}] - why an event is attached.
  explanation        jsonb,
  created_at         timestamptz not null default now(),
  unique (run_id, pharmacy_id, medicine_id, forecast_date)
);

create index if not exists demand_forecasts_run_idx on public.demand_forecasts (run_id, pharmacy_id, medicine_id);

alter table public.forecast_runs enable row level security;
alter table public.demand_forecasts enable row level security;

-- Run summaries hold no sales detail: any approved user may read them.
drop policy if exists "Approved users can read" on public.forecast_runs;
create policy "Approved users can read" on public.forecast_runs
  for select to authenticated using ((select public.is_approved_user()));

-- Forecast rows follow the pharmacy's own access rule, like pharmacy_demand_forecasts.
drop policy if exists "Pharmacy readers and main admins can read" on public.demand_forecasts;
create policy "Pharmacy readers and main admins can read" on public.demand_forecasts
  for select to authenticated
  using (public.can_access_pharmacy(pharmacy_id) or (select public.is_main_admin()));

-- Only the backend (service role) writes forecasts.
grant select on public.forecast_runs, public.demand_forecasts to authenticated;
grant all on public.forecast_runs, public.demand_forecasts to service_role;
