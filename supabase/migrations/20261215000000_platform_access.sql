-- Multi-tenant Phase 4: registration, access summary, member management and
-- organization approval.
--
--   handle_new_user()          also registers the organization chosen on the
--                              sign-up page (pending when approval is on), its
--                              pharmacy or warehouse record and the manager
--                              membership, in the same transaction that creates
--                              the auth user: a failed step creates nothing.
--   user_access(user)          one summary of a user's access (platform role,
--                              organization, role, inspection) for the backend
--                              (service role) and my_access() for the signed-in
--                              user. The backend and the web app's middleware
--                              both authorize from it.
--   org_add_member / org_update_member
--                              organization managers add existing accounts to
--                              their organization and change roles and status.
--   admin_set_organization_status / admin_set_user_status
--                              Main Admin approval, rejection, suspension.
--   set_platform_setting       Super Admin platform settings.
--
-- Every function checks the caller's role in the database (auth.uid()), never
-- user_metadata. Registration details in user_metadata are read once, when the
-- account is created, and only create a pending organization the user manages.

-- ---------------------------------------------------------------------------
-- Settings
-- ---------------------------------------------------------------------------

create or replace function public.registration_requires_approval()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(
    (select (s.value)::boolean from public.platform_settings s
      where s.key = 'registration_requires_approval' and jsonb_typeof(s.value) = 'boolean'),
    true
  );
$$;

-- ---------------------------------------------------------------------------
-- Registration (sign-up page)
-- ---------------------------------------------------------------------------

-- raw_user_meta_data:
--   full_name                     contact person
--   registration.type             pharmacy | warehouse | delivery
--   registration.name             organization name
--   registration.registration_number, contact_person, phone, address
-- Without registration (a staff member who joins an existing organization)
-- only the profile is created; a manager then adds the account.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reg    jsonb := new.raw_user_meta_data -> 'registration';
  v_type   text;
  v_name   text;
  v_status text;
  v_org    uuid;
  v_code   text;
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data ->> 'full_name', ''));

  if v_reg is null or jsonb_typeof(v_reg) <> 'object' then
    return new;
  end if;

  v_type := v_reg ->> 'type';
  if v_type is null or v_type not in ('pharmacy', 'warehouse', 'delivery') then
    raise exception 'Choose a pharmacy, warehouse or delivery organization' using errcode = '22023';
  end if;
  v_name := btrim(coalesce(v_reg ->> 'name', ''));
  v_status := case when public.registration_requires_approval() then 'pending' else 'active' end;

  insert into public.organizations (
    name, type, status, registration_number, contact_person, email, phone, address,
    created_by, approved_at, status_changed_at
  ) values (
    v_name, v_type, v_status,
    nullif(btrim(v_reg ->> 'registration_number'), ''),
    nullif(btrim(coalesce(v_reg ->> 'contact_person', new.raw_user_meta_data ->> 'full_name')), ''),
    new.email,
    nullif(btrim(v_reg ->> 'phone'), ''),
    nullif(btrim(v_reg ->> 'address'), ''),
    new.id,
    case when v_status = 'active' then now() end,
    now()
  )
  returning id into v_org;

  insert into public.organization_memberships (user_id, organization_id, role, created_by)
  values (new.id, v_org, v_type || '_manager', new.id);

  v_code := upper(left(v_type, 2)) || '-' || upper(left(replace(v_org::text, '-', ''), 8));
  if v_type = 'pharmacy' then
    insert into public.pharmacies (code, name, organization_id, address, phone, license_number)
    values (v_code, v_name, v_org, nullif(btrim(v_reg ->> 'address'), ''), nullif(btrim(v_reg ->> 'phone'), ''),
            nullif(btrim(v_reg ->> 'registration_number'), ''));
  elsif v_type = 'warehouse' then
    insert into public.warehouses (code, name, organization_id, address)
    values (v_code, v_name, v_org, nullif(btrim(v_reg ->> 'address'), ''));
  end if;

  insert into public.audit_logs (actor_id, module, action, entity_type, entity_id, organization_id, actor_role, details)
  values (new.id, 'platform', 'organization.registered', 'organization', v_org, v_org, v_type || '_manager',
          jsonb_build_object('type', v_type, 'name', v_name, 'status', v_status));
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Access summary
-- ---------------------------------------------------------------------------

-- state:
--   inactive            the account itself is inactive or suspended
--   platform            Super Admin or Main Admin
--   active              active membership in an active organization
--   no_organization     signed up to join a team; no manager has added them yet
--   membership_suspended / membership_deactivated
--   pending | rejected | suspended | deactivated   the organization's status
-- Only 'platform' and 'active' may use the application.
create or replace function public.user_access(p_user uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  with p as (
    select id, email, full_name, status, platform_role from public.profiles where id = p_user
  ),
  m as (
    select m.id, m.role, m.status, r.label, r.is_manager,
           o.id as org_id, o.name, o.type, o.status as org_status, o.status_reason
    from public.organization_memberships m
    join public.organization_roles r on r.role = m.role
    join public.organizations o on o.id = m.organization_id
    where m.user_id = p_user
    order by (m.status = 'active' and o.status = 'active') desc, m.created_at
    limit 1
  ),
  s as (
    select s.id, s.organization_id, s.reason, s.started_at, s.expires_at, o.name, o.type
    from public.admin_inspection_sessions s
    join public.organizations o on o.id = s.organization_id
    where s.admin_id = p_user and s.ended_at is null and s.expires_at > now()
    limit 1
  )
  select jsonb_build_object(
    'userId', p.id,
    'email', p.email,
    'fullName', p.full_name,
    'profileStatus', p.status,
    'platformRole', case when p.status = 'active' then p.platform_role end,
    'state', case
      when p.status <> 'active' then 'inactive'
      when p.platform_role is not null then 'platform'
      when m.id is null then 'no_organization'
      when m.org_status <> 'active' then m.org_status
      when m.status <> 'active' then 'membership_' || m.status
      else 'active'
    end,
    'membership', case when m.id is not null then jsonb_build_object(
      'id', m.id, 'role', m.role, 'roleLabel', m.label, 'status', m.status, 'isManager', m.is_manager) end,
    'organization', case when m.id is not null then jsonb_build_object(
      'id', m.org_id, 'name', m.name, 'type', m.type, 'status', m.org_status, 'statusReason', m.status_reason,
      'pharmacyId', (select ph.id from public.pharmacies ph where ph.organization_id = m.org_id order by ph.created_at limit 1),
      'warehouseId', (select w.id from public.warehouses w where w.organization_id = m.org_id order by w.created_at limit 1)) end,
    'inspection', case when s.id is not null and p.platform_role = 'main_admin' and p.status = 'active' then jsonb_build_object(
      'id', s.id, 'organizationId', s.organization_id, 'organizationName', s.name, 'organizationType', s.type,
      'reason', s.reason, 'startedAt', s.started_at, 'expiresAt', s.expires_at,
      'pharmacyId', (select ph.id from public.pharmacies ph where ph.organization_id = s.organization_id order by ph.created_at limit 1),
      'warehouseId', (select w.id from public.warehouses w where w.organization_id = s.organization_id order by w.created_at limit 1)) end
  )
  from p
  left join m on true
  left join s on true;
$$;

create or replace function public.my_access()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select public.user_access((select auth.uid()));
$$;

-- ---------------------------------------------------------------------------
-- Organization managers: members
-- ---------------------------------------------------------------------------

-- The organization the signed-in user manages (active manager membership in
-- an active organization), or an error.
create or replace function public.managed_organization()
returns uuid
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_org uuid;
begin
  select m.organization_id into v_org
  from public.organization_memberships m
  where m.user_id = (select auth.uid()) and public.is_org_manager(m.organization_id)
  order by m.created_at
  limit 1;
  if v_org is null then
    raise exception 'Only an organization manager can do this' using errcode = '42501';
  end if;
  return v_org;
end;
$$;

-- Adds an existing account (signed up without an organization) to the
-- manager's organization.
create or replace function public.org_add_member(p_email text, p_role text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_org    uuid := public.managed_organization();
  v_user   public.profiles%rowtype;
  v_member uuid;
begin
  select * into v_user from public.profiles where lower(email) = lower(btrim(p_email));
  if v_user.id is null then
    raise exception 'No account uses this email. Ask them to sign up with "Join an organization", then add them.'
      using errcode = 'P0002';
  end if;
  if v_user.platform_role is not null then
    raise exception 'Platform administrators cannot join an organization' using errcode = '42501';
  end if;
  if exists (select 1 from public.organization_memberships where user_id = v_user.id) then
    raise exception 'This account already belongs to an organization' using errcode = '23505';
  end if;

  insert into public.organization_memberships (user_id, organization_id, role, created_by)
  values (v_user.id, v_org, p_role, (select auth.uid()))
  returning id into v_member;

  insert into public.audit_logs (actor_id, module, action, entity_type, entity_id, organization_id, actor_role, details)
  values ((select auth.uid()), 'platform', 'member.added', 'organization_membership', v_member, v_org,
          (select role from public.organization_memberships where user_id = (select auth.uid()) and organization_id = v_org),
          jsonb_build_object('userId', v_user.id, 'email', v_user.email, 'role', p_role));
  return v_member;
end;
$$;

-- Changes a member's role or status. Managers cannot change their own
-- membership, so an organization always keeps the manager who acts.
create or replace function public.org_update_member(p_membership uuid, p_role text, p_status text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_org uuid := public.managed_organization();
  v_old public.organization_memberships%rowtype;
begin
  select * into v_old from public.organization_memberships where id = p_membership and organization_id = v_org;
  if v_old.id is null then
    raise exception 'Member not found' using errcode = 'P0002';
  end if;
  if v_old.user_id = (select auth.uid()) then
    raise exception 'You cannot change your own role or status' using errcode = '42501';
  end if;
  if p_status not in ('active', 'suspended', 'deactivated') then
    raise exception 'Unknown member status %', p_status using errcode = '22023';
  end if;

  update public.organization_memberships
  set role = coalesce(p_role, role), status = p_status
  where id = p_membership;

  insert into public.audit_logs (actor_id, module, action, entity_type, entity_id, organization_id, actor_role, details)
  values ((select auth.uid()), 'platform', 'member.updated', 'organization_membership', p_membership, v_org,
          (select role from public.organization_memberships where user_id = (select auth.uid()) and organization_id = v_org),
          jsonb_build_object('userId', v_old.user_id, 'from', jsonb_build_object('role', v_old.role, 'status', v_old.status),
                             'to', jsonb_build_object('role', coalesce(p_role, v_old.role), 'status', p_status)));
end;
$$;

-- ---------------------------------------------------------------------------
-- Main Admin: organizations and accounts
-- ---------------------------------------------------------------------------

create or replace function public.admin_set_organization_status(p_org uuid, p_status text, p_reason text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_old    public.organizations%rowtype;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if not public.is_main_admin() then
    raise exception 'Only the Main Admin can do this' using errcode = '42501';
  end if;
  select * into v_old from public.organizations where id = p_org for update;
  if v_old.id is null then
    raise exception 'Organization not found' using errcode = 'P0002';
  end if;
  if p_status not in ('active', 'suspended', 'rejected', 'deactivated') then
    raise exception 'Unknown organization status %', p_status using errcode = '22023';
  end if;
  if p_status = 'rejected' and v_old.status <> 'pending' then
    raise exception 'Only a pending registration can be rejected' using errcode = '22023';
  end if;
  if p_status <> 'active' and v_reason is null then
    raise exception 'Give a reason; the organization sees it on its status page' using errcode = '22023';
  end if;

  update public.organizations
  set status = p_status,
      status_reason = case when p_status = 'active' then null else v_reason end,
      approved_at = case when p_status = 'active' then coalesce(approved_at, now()) else approved_at end,
      approved_by = case when p_status = 'active' and approved_at is null then (select auth.uid()) else approved_by end,
      status_changed_at = now(),
      status_changed_by = (select auth.uid())
  where id = p_org;

  insert into public.audit_logs (actor_id, module, action, entity_type, entity_id, organization_id, actor_role, details)
  values ((select auth.uid()), 'platform', 'organization.status_changed', 'organization', p_org, p_org, 'main_admin',
          jsonb_build_object('from', v_old.status, 'to', p_status, 'reason', v_reason));
end;
$$;

create or replace function public.admin_set_user_status(p_user uuid, p_status text, p_reason text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_old text;
begin
  if not public.is_main_admin() then
    raise exception 'Only the Main Admin can do this' using errcode = '42501';
  end if;
  if p_user = (select auth.uid()) then
    raise exception 'You cannot change your own account status' using errcode = '42501';
  end if;
  if p_status not in ('active', 'inactive', 'suspended') then
    raise exception 'Unknown account status %', p_status using errcode = '22023';
  end if;
  select status into v_old from public.profiles where id = p_user for update;
  if v_old is null then
    raise exception 'Account not found' using errcode = 'P0002';
  end if;

  update public.profiles set status = p_status where id = p_user;

  insert into public.audit_logs (actor_id, module, action, entity_type, entity_id, actor_role, details)
  values ((select auth.uid()), 'platform', 'account.status_changed', 'profile', p_user, 'main_admin',
          jsonb_build_object('from', v_old, 'to', p_status, 'reason', nullif(btrim(coalesce(p_reason, '')), '')));
end;
$$;

-- ---------------------------------------------------------------------------
-- Super Admin: platform settings
-- ---------------------------------------------------------------------------

create or replace function public.set_platform_setting(p_key text, p_value jsonb)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_old jsonb;
begin
  if not public.is_super_admin() then
    raise exception 'Only the Super Admin can change platform settings' using errcode = '42501';
  end if;
  select value into v_old from public.platform_settings where key = p_key for update;
  if v_old is null then
    raise exception 'Unknown setting %', p_key using errcode = 'P0002';
  end if;
  if p_key = 'registration_requires_approval' and jsonb_typeof(p_value) <> 'boolean' then
    raise exception 'registration_requires_approval must be true or false' using errcode = '22023';
  end if;
  if p_key = 'inspection_session_minutes'
     and (jsonb_typeof(p_value) <> 'number' or (p_value)::numeric not between 5 and 480) then
    raise exception 'inspection_session_minutes must be between 5 and 480' using errcode = '22023';
  end if;

  update public.platform_settings
  set value = p_value, updated_by = (select auth.uid()), updated_at = now()
  where key = p_key;

  insert into public.audit_logs (actor_id, module, action, entity_type, actor_role, details)
  values ((select auth.uid()), 'platform', 'setting.changed', 'platform_setting', 'super_admin',
          jsonb_build_object('key', p_key, 'from', v_old, 'to', p_value));
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

revoke all on function
  public.registration_requires_approval(),
  public.user_access(uuid),
  public.my_access(),
  public.managed_organization(),
  public.org_add_member(text, text),
  public.org_update_member(uuid, text, text),
  public.admin_set_organization_status(uuid, text, text),
  public.admin_set_user_status(uuid, text, text),
  public.set_platform_setting(text, jsonb)
from public, anon;

-- The backend (service role) reads any user's access; a signed-in user only their own.
grant execute on function public.user_access(uuid) to service_role;
grant execute on function
  public.registration_requires_approval(),
  public.my_access(),
  public.org_add_member(text, text),
  public.org_update_member(uuid, text, text),
  public.admin_set_organization_status(uuid, text, text),
  public.admin_set_user_status(uuid, text, text),
  public.set_platform_setting(text, jsonb)
to authenticated;
