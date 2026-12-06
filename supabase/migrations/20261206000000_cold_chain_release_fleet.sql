-- Component 2 fix: a driver and a truck are freed whenever their trip ends,
-- however it ends.
--
-- cold_chain_deliver_trip() frees the driver and the truck itself, but a trip
-- marked delivered (or deleted) any other way, e.g. by editing the row in the
-- Supabase table editor or SQL editor, left them 'on_trip' / 'in_use' with no
-- live trip, so they could not be allocated again. Additive only:
--   * trigger cold_chain_shipments_release_fleet: when a trip leaves the live
--     states (allocated, in transit), is deleted, or changes driver or truck,
--     the previous driver and truck become available again, unless another
--     live trip uses them or they were deactivated;
--   * a one-time repair of drivers and trucks already left in that state.

create or replace function public.cold_chain_release_fleet()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old_live boolean := old.trip_status in ('allocated', 'in_transit');
  v_new_live boolean := tg_op = 'UPDATE' and new.trip_status in ('allocated', 'in_transit');
begin
  if not v_old_live then
    return null;
  end if;
  if old.driver_id is not null
     and (not v_new_live or new.driver_id is distinct from old.driver_id) then
    update public.cold_chain_drivers d
       set status = 'available'
     where d.id = old.driver_id
       and d.status in ('assigned', 'on_trip')
       and not exists (
         select 1 from public.cold_chain_shipments c
          where c.driver_id = d.id and c.trip_status in ('allocated', 'in_transit'));
  end if;
  if old.truck_id is not null
     and (not v_new_live or new.truck_id is distinct from old.truck_id) then
    update public.cold_chain_trucks t
       set status = 'available'
     where t.id = old.truck_id
       and t.status in ('assigned', 'in_use')
       and not exists (
         select 1 from public.cold_chain_shipments c
          where c.truck_id = t.id and c.trip_status in ('allocated', 'in_transit'));
  end if;
  return null;
end;
$$;

revoke execute on function public.cold_chain_release_fleet() from public, anon, authenticated;

drop trigger if exists cold_chain_shipments_release_fleet on public.cold_chain_shipments;
create trigger cold_chain_shipments_release_fleet
  after update of trip_status, driver_id, truck_id or delete on public.cold_chain_shipments
  for each row execute function public.cold_chain_release_fleet();

-- Repair: drivers and trucks marked busy without a live trip.
update public.cold_chain_drivers d
   set status = 'available'
 where d.status in ('assigned', 'on_trip')
   and not exists (
     select 1 from public.cold_chain_shipments c
      where c.driver_id = d.id and c.trip_status in ('allocated', 'in_transit'));

update public.cold_chain_trucks t
   set status = 'available'
 where t.status in ('assigned', 'in_use')
   and not exists (
     select 1 from public.cold_chain_shipments c
      where c.truck_id = t.id and c.trip_status in ('allocated', 'in_transit'));
