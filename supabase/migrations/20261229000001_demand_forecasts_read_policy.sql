-- Faster read policy for demand_forecasts. Same rule as before (main admins,
-- and readers of the forecast's pharmacy), but the pharmacy check runs once
-- per query as a sub-select instead of once per forecast row, which timed out
-- the Forecasts page. Additive: no data changes.

drop policy if exists "Pharmacy readers and main admins can read" on public.demand_forecasts;
create policy "Pharmacy readers and main admins can read" on public.demand_forecasts
  for select to authenticated
  using (
    (select public.is_main_admin())
    or pharmacy_id in (
      select ph.id from public.pharmacies ph
      where public.can_read_org(ph.organization_id)
    )
  );
