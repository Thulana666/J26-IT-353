-- SAMPLE MEASUREMENTS FOR THE SAMPLE WAREHOUSE (Component 3).
--
-- Illustrative values for the demo, NOT measurements of a real warehouse or of
-- real cartons. Locations get measurement_source 'demo', which the app labels
-- "Demo measurements" until a manager replaces them.
--
--   * the 78 locations of SAMPLE-CMB get a shelf size and a load limit
--   * nine sample medicines get the "Small" carton. Sodium Chloride 0.9% is
--     left without one on purpose: a carton of 20 x 500 mL bottles weighs over
--     10 kg, and the sample stock of about 110 such cartons in one location
--     cannot be real, so there is no honest size to give it. It also shows how
--     the app treats a medicine that is not measured yet.
--
-- Run once in the Supabase SQL editor after sample_warehouse.sql and
-- 20261225000000_warehouse_physical_dimensions.sql. Safe to re-run: only
-- medicines and locations that have no measurements are filled in, so values
-- edited in the app are never overwritten. The same database gives the same
-- result every time (nothing is random). Stock, capacities and codes are not
-- changed.

-- Cartons ---------------------------------------------------------------------
-- Injections must stay upright. ORS overrides the profile's weight: 100 sachets
-- of 20.5 g already weigh 2.05 kg.
do $$
declare
  v_item    record;
  v_profile public.carton_dimension_profiles;
begin
  select * into v_profile from public.carton_dimension_profiles where lower(profile_name) = 'small';
  if not found then
    raise notice 'No "Small" carton profile; sample medicines are left without a carton size';
    return;
  end if;
  for v_item in
    select m.id, m.name, s.weight_kg, s.upright
    from (values
      ('Paracetamol',            '500 mg',       null::numeric, false),
      ('Amoxicillin',            '500 mg',       null,          false),
      ('Oral Rehydration Salts', '20.5 g',       2.2,           false),
      ('Salbutamol',             '100 mcg/dose', null,          false),
      ('Metformin',              '500 mg',       null,          false),
      ('Insulin (soluble)',      '100 IU/mL',    null,          true),
      ('Tetanus Toxoid Vaccine', '0.5 mL dose',  null,          true),
      ('Oxytocin',               '10 IU/mL',     null,          true),
      ('Morphine Sulfate',       '10 mg/mL',     null,          true)
    ) as s(name, strength, weight_kg, upright)
    join public.medicines m on m.name = s.name and m.strength = s.strength
    where m.carton_length_cm is null
    order by m.name
  loop
    begin
      perform public.warehouse_set_medicine_carton(
        v_item.id, v_profile.length_cm, v_profile.width_cm, v_profile.height_cm,
        coalesce(v_item.weight_kg, v_profile.gross_weight_kg),
        v_item.upright or v_profile.orientation_restriction = 'upright_only', v_profile.id);
    exception when raise_exception then
      -- Its stock would not fit a location that is already measured.
      raise notice 'Skipped %: %', v_item.name, sqlerrm;
    end;
  end loop;
end;
$$;

-- Locations -------------------------------------------------------------------
-- Base size by zone (the presets), with small fixed differences: the last
-- position of a shelf is 5 cm shorter (rack upright) and the top shelf carries
-- a little less. A location whose current stock needs more gets it: a higher
-- load limit, then the full preset, then the heavy-duty size.
do $$
declare
  v_loc    record;
  v_size   record;
  v_fit    record;
  v_done   boolean;
  v_count  integer := 0;
begin
  for v_loc in
    select l.id, l.code, l.level, p.id as preset_id, p.preset_name,
           p.length_cm, p.width_cm, p.height_cm, p.clearance_cm, p.max_load_kg,
           l.code like '%-P' || last_value(split_part(l.code, '-P', 2)) over (
             partition by l.rack_id, l.level order by l.code
             rows between unbounded preceding and unbounded following) as is_last,
           l.level = max(l.level) over (partition by l.rack_id) as is_top
    from public.storage_locations l
    join public.warehouse_racks r on r.id = l.rack_id
    join public.warehouse_zones z on z.id = r.zone_id
    join public.warehouses w on w.id = z.warehouse_id and w.code = 'SAMPLE-CMB'
    join (values ('A', 'large shelf'), ('R', 'cold storage shelf'), ('S', 'medium shelf'),
                 ('Q', 'medium shelf'), ('QC', 'cold storage shelf')) as s(zone_code, preset) on s.zone_code = z.code
    join public.shelf_dimension_presets p on lower(p.preset_name) = s.preset
    where l.usable_length_cm is null
    order by l.code
  loop
    select f.load_kg into v_fit from public.warehouse_location_fit(v_loc.id) f;
    v_done := false;
    for v_size in
      select * from (values
        (1, v_loc.length_cm - case when v_loc.is_last then 5 else 0 end, v_loc.width_cm, v_loc.height_cm,
            v_loc.max_load_kg - case when not v_loc.is_top then 0 when v_loc.max_load_kg >= 150 then 10 else 5 end),
        (2, v_loc.length_cm, v_loc.width_cm, v_loc.height_cm, v_loc.max_load_kg),
        (3, 150::numeric, 100::numeric, 80::numeric, 250::numeric)
      ) as t(seq, length_cm, width_cm, height_cm, max_load_kg)
      order by seq
    loop
      begin
        perform public.warehouse_set_location_measurements(
          v_loc.id, v_size.length_cm, v_size.width_cm, v_size.height_cm,
          greatest(v_size.max_load_kg, ceil(v_fit.load_kg / 10) * 10), v_loc.clearance_cm, 'demo', v_loc.preset_id);
        v_done := true;
        exit;
      exception when raise_exception then
        null; -- Too small for the stock already there: try the next size.
      end;
    end loop;
    if v_done then
      v_count := v_count + 1;
    else
      raise notice 'Location % is left unmeasured: its stock does not fit any sample shelf', v_loc.code;
    end if;
  end loop;
  raise notice 'Sample measurements set for % location(s)', v_count;
end;
$$;

-- To remove the sample measurements again (locations a manager has edited keep theirs):
--
-- update public.storage_locations
--   set usable_length_cm = null, usable_width_cm = null, usable_height_cm = null, max_load_kg = null,
--       clearance_cm = 0, measurement_source = null, shelf_preset_id = null
--   where measurement_source = 'demo';
