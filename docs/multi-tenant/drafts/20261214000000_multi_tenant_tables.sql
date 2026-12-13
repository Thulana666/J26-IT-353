-- Multi-tenant platform, step 1 of 6: new tables and profile columns.
-- DRAFT for review (Phase 2). Not applied.
--
-- Additive only: no table, column or row is removed or renamed.
--
--   profiles.platform_role       super_admin | main_admin | null (normal users)
--   organizations                pharmacy, warehouse or delivery organization (the tenant)
--   organization_roles           role catalogue: which organization type a role
--                                belongs to and whether it is a manager role
--   organization_memberships     user <-> organization, with the role inside it
--   admin_inspection_sessions    Main Admin read-only inspection of one organization
--   platform_settings            platform switches (e.g. registration approval)
--   audit_logs                   existing table, extended (not duplicated)
--
-- Tenant keys: pharmacy rows keep their pharmacy_id and warehouse rows their
-- warehouse_id; pharmacies and warehouses get organization_id in step 2. No
-- second, redundant organization_id is added to tables that already carry
-- one of those keys.
--
-- Row level security is enabled on every new table here with no policies, so
-- until step 6 only the service role (backend) can read or write them.

-- ---------------------------------------------------------------------------
-- Profiles: platform role and status
-- ---------------------------------------------------------------------------

-- Authorization never reads user_metadata. The platform role lives here and
-- can be set only from the SQL editor (see the guard trigger below).
alter table public.profiles
  add column if not exists platform_role text;

alter table public.profiles drop constraint if exists profiles_platform_role_check;
alter table public.profiles add constraint profiles_platform_role_check
  check (platform_role is null or platform_role in ('super_admin', 'main_admin'));

-- Adds 'suspended'. 'inactive' keeps its meaning (deactivated). The login
-- action already refuses every status other than 'active'.
alter table public.profiles drop constraint if exists profiles_status_check;
alter table public.profiles add constraint profiles_status_check
  check (status in ('active', 'inactive', 'suspended'));

-- Nobody can give themselves (or anyone) a platform role through the API:
-- not the browser roles, and not the backend's service role either. Only a
-- database owner session (SQL editor, migrations) can.
create or replace function public.profiles_guard_platform_role()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (tg_op = 'INSERT' and new.platform_role is not null)
     or (tg_op = 'UPDATE' and new.platform_role is distinct from old.platform_role) then
    if current_user not in ('postgres', 'supabase_admin') then
      raise exception 'platform_role can only be changed from the SQL editor' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_guard_platform_role on public.profiles;
create trigger profiles_guard_platform_role
  before insert or update of platform_role on public.profiles
  for each row execute function public.profiles_guard_platform_role();

-- ---------------------------------------------------------------------------
-- Organizations
-- ---------------------------------------------------------------------------

create table if not exists public.organizations (
  id                  uuid primary key default gen_random_uuid(),
  name                text not null check (length(btrim(name)) between 2 and 160),
  type                text not null check (type in ('pharmacy', 'warehouse', 'delivery')),
  status              text not null default 'pending'
                      check (status in ('pending', 'active', 'suspended', 'rejected', 'deactivated')),
  -- Shown to the organization on its status page (rejection or suspension reason).
  status_reason       text check (length(status_reason) <= 1000),
  -- Pharmacy licence / warehouse registration number, where applicable.
  registration_number text check (length(registration_number) <= 100),
  contact_person      text check (length(contact_person) <= 160),
  email               text check (email is null or email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone               text check (length(phone) <= 40),
  address             text check (length(address) <= 500),
  created_by          uuid references auth.users (id) on delete set null,
  approved_at         timestamptz,
  approved_by         uuid references auth.users (id) on delete set null,
  status_changed_at   timestamptz,
  status_changed_by   uuid references auth.users (id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  -- An active organization has been approved at some point.
  check (status <> 'active' or approved_at is not null)
);

create index if not exists organizations_type_status_idx on public.organizations (type, status);

-- ---------------------------------------------------------------------------
-- Roles inside an organization
-- ---------------------------------------------------------------------------

-- A small catalogue instead of a check constraint: adding a role is one
-- insert, and is_manager drives the manager-only rules in row level security
-- without naming roles in every policy. What each role may do in the app is a
-- permission map in code (backend and frontend), not a table.
create table if not exists public.organization_roles (
  role              text primary key check (role ~ '^[a-z][a-z_]{2,39}$'),
  organization_type text not null check (organization_type in ('pharmacy', 'warehouse', 'delivery')),
  is_manager        boolean not null default false,
  label             text not null,
  sort_order        smallint not null default 0
);

insert into public.organization_roles (role, organization_type, is_manager, label, sort_order) values
  ('pharmacy_manager',  'pharmacy',  true,  'Pharmacy manager',            1),
  ('pharmacy_staff',    'pharmacy',  false, 'Pharmacy staff',              2),
  ('warehouse_manager', 'warehouse', true,  'Warehouse manager',           1),
  ('warehouse_staff',   'warehouse', false, 'Warehouse staff',             2),
  ('delivery_manager',  'delivery',  true,  'Delivery manager',            1),
  ('delivery_operator', 'delivery',  false, 'Delivery operator (driver)',  2)
on conflict (role) do nothing;

-- One row per user per organization. The UI supports one organization per
-- user for now; the table already allows more.
create table if not exists public.organization_memberships (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references public.profiles (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete restrict,
  role            text not null references public.organization_roles (role) on update cascade,
  status          text not null default 'active' check (status in ('active', 'suspended', 'deactivated')),
  created_by      uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (user_id, organization_id)
);

create index if not exists organization_memberships_org_idx
  on public.organization_memberships (organization_id, status);

-- The role must belong to the organization's type (no warehouse_manager in a pharmacy).
create or replace function public.organization_memberships_check_role()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1
    from public.organizations o
    join public.organization_roles r on r.organization_type = o.type
    where o.id = new.organization_id and r.role = new.role
  ) then
    raise exception 'Role % does not belong to this organization type', new.role using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists organization_memberships_check_role on public.organization_memberships;
create trigger organization_memberships_check_role
  before insert or update of role, organization_id on public.organization_memberships
  for each row execute function public.organization_memberships_check_role();

-- ---------------------------------------------------------------------------
-- Main Admin inspection sessions
-- ---------------------------------------------------------------------------

-- The Main Admin stays signed in as themselves. Row level security grants read
-- access to the organization only while a session is active:
--   ended_at is null and expires_at > now()
-- Sessions are started and ended by database functions (Phase 6), which also
-- write audit_logs.
create table if not exists public.admin_inspection_sessions (
  id              uuid primary key default gen_random_uuid(),
  admin_id        uuid not null references public.profiles (id) on delete restrict,
  organization_id uuid not null references public.organizations (id) on delete restrict,
  reason          text not null check (length(btrim(reason)) between 5 and 1000),
  started_at      timestamptz not null default now(),
  expires_at      timestamptz not null default (now() + interval '1 hour'),
  ended_at        timestamptz,
  end_reason      text check (end_reason in ('ended', 'expired', 'replaced')),
  check (expires_at > started_at and expires_at <= started_at + interval '8 hours'),
  check (ended_at is null or ended_at >= started_at),
  check ((ended_at is null) = (end_reason is null))
);

-- One open session per admin at a time.
create unique index if not exists admin_inspection_sessions_one_open
  on public.admin_inspection_sessions (admin_id) where ended_at is null;
create index if not exists admin_inspection_sessions_org_idx
  on public.admin_inspection_sessions (organization_id, started_at desc);

-- ---------------------------------------------------------------------------
-- Platform settings
-- ---------------------------------------------------------------------------

create table if not exists public.platform_settings (
  key         text primary key check (key ~ '^[a-z][a-z0-9_]{2,63}$'),
  value       jsonb not null,
  description text,
  updated_by  uuid references auth.users (id) on delete set null,
  updated_at  timestamptz not null default now()
);

insert into public.platform_settings (key, value, description) values
  ('registration_requires_approval', 'true'::jsonb,
   'New organizations start as pending until a Main Admin approves them.'),
  ('inspection_session_minutes', '60'::jsonb,
   'How long a Main Admin inspection session lasts before it expires (max 480).')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- Audit log: extend the existing table
-- ---------------------------------------------------------------------------

-- Existing columns cover the rest of the requested shape:
--   actor_id, action, details, created_at   as requested
--   entity_type / entity_id                  = target_type / target_id
--   module                                   'pharmacy', 'warehouse', 'cold_chain', 'platform'
alter table public.audit_logs
  add column if not exists organization_id       uuid references public.organizations (id) on delete set null,
  add column if not exists actor_role            text,
  add column if not exists inspection_session_id uuid references public.admin_inspection_sessions (id) on delete set null;

-- ---------------------------------------------------------------------------
-- updated_at triggers, row level security (no policies yet), grants
-- ---------------------------------------------------------------------------

do $$
declare
  t text;
begin
  foreach t in array array['organizations', 'organization_memberships', 'platform_settings']
  loop
    execute format('drop trigger if exists %1$s_set_updated_at on public.%1$I', t);
    execute format(
      'create trigger %1$s_set_updated_at before update on public.%1$I
         for each row execute function public.set_updated_at()', t);
  end loop;

  foreach t in array array['organizations', 'organization_roles', 'organization_memberships',
                           'admin_inspection_sessions', 'platform_settings']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end;
$$;
