-- Organization managers remove staff they added earlier.
--
--   * org_remove_member(membership): a pharmacy or warehouse manager removes a
--     member of their own organization. The membership row is kept with status
--     'deactivated' (history and audit stay); every access check already needs
--     an active membership, so the person loses access at once. A removed
--     driver's account is unlinked from the warehouse's driver records, so the
--     record can be linked to another account. Audited as member.removed.
--   * org_add_member: a removed person can be added again. Re-adding to the
--     same organization reactivates the old membership with the chosen role;
--     a removed person may also be added by another organization.
--
-- Additive: no table or column changes, no rows deleted.

create or replace function public.org_remove_member(p_membership uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_org      uuid := public.managed_organization();
  v_old      public.organization_memberships%rowtype;
  v_email    text;
  v_unlinked int := 0;
begin
  select * into v_old from public.organization_memberships where id = p_membership and organization_id = v_org;
  if v_old.id is null then
    raise exception 'Member not found' using errcode = 'P0002';
  end if;
  if v_old.user_id = (select auth.uid()) then
    raise exception 'You cannot remove yourself' using errcode = '42501';
  end if;
  if v_old.status = 'deactivated' then
    raise exception 'This member was already removed' using errcode = '22023';
  end if;

  update public.organization_memberships set status = 'deactivated' where id = p_membership;

  update public.cold_chain_drivers set profile_id = null
  where organization_id = v_org and profile_id = v_old.user_id;
  get diagnostics v_unlinked = row_count;

  select email into v_email from public.profiles where id = v_old.user_id;

  insert into public.audit_logs (actor_id, module, action, entity_type, entity_id, organization_id, actor_role, details)
  values ((select auth.uid()), 'platform', 'member.removed', 'organization_membership', p_membership, v_org,
          (select role from public.organization_memberships where user_id = (select auth.uid()) and organization_id = v_org),
          jsonb_build_object('userId', v_old.user_id, 'email', v_email, 'role', v_old.role,
                             'fromStatus', v_old.status, 'driverRecordsUnlinked', v_unlinked));
end;
$$;

create or replace function public.org_add_member(p_email text, p_role text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_org    uuid := public.managed_organization();
  v_user   public.profiles%rowtype;
  v_member uuid;
  v_action text := 'member.added';
begin
  select * into v_user from public.profiles where lower(email) = lower(btrim(p_email));
  if v_user.id is null then
    raise exception 'No account uses this email. Ask them to sign up with "Join an organization", then add them.'
      using errcode = 'P0002';
  end if;
  if v_user.platform_role is not null then
    raise exception 'Platform administrators cannot join an organization' using errcode = '42501';
  end if;
  if exists (select 1 from public.organization_memberships where user_id = v_user.id and status <> 'deactivated') then
    raise exception 'This account already belongs to an organization' using errcode = '23505';
  end if;

  select id into v_member from public.organization_memberships where user_id = v_user.id and organization_id = v_org;
  if v_member is not null then
    update public.organization_memberships
    set role = p_role, status = 'active', created_by = (select auth.uid())
    where id = v_member;
    v_action := 'member.readded';
  else
    insert into public.organization_memberships (user_id, organization_id, role, created_by)
    values (v_user.id, v_org, p_role, (select auth.uid()))
    returning id into v_member;
  end if;

  insert into public.audit_logs (actor_id, module, action, entity_type, entity_id, organization_id, actor_role, details)
  values ((select auth.uid()), 'platform', v_action, 'organization_membership', v_member, v_org,
          (select role from public.organization_memberships where user_id = (select auth.uid()) and organization_id = v_org),
          jsonb_build_object('userId', v_user.id, 'email', v_user.email, 'role', p_role));
  return v_member;
end;
$$;

revoke all on function public.org_remove_member(uuid) from public, anon;
grant execute on function public.org_remove_member(uuid) to authenticated;
