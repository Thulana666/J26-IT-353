-- Multi-tenant platform, Phase 5: Main Admin and Super Admin consoles.
--
-- Adds no tables and changes no data. Two functions:
--
--   admin_update_member(membership, role, status, reason)
--     Main Admin changes a member's role or status in any organization
--     (managers use org_update_member for their own organization). Audited.
--
--   platform_overview()
--     Totals for the platform consoles: counts only, no organization's rows.
--     The Super Admin has no read access to tenant tables; this is the
--     overview they see.
--
-- Depends on 20261214000000 .. 20261215000000.

-- ---------------------------------------------------------------------------
-- Main Admin: change a member's role or status
-- ---------------------------------------------------------------------------

create or replace function public.admin_update_member(
  p_membership uuid, p_role text, p_status text, p_reason text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_old    public.organization_memberships%rowtype;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if not public.is_main_admin() then
    raise exception 'Only the Main Admin can do this' using errcode = '42501';
  end if;
  select * into v_old from public.organization_memberships where id = p_membership for update;
  if v_old.id is null then
    raise exception 'Member not found' using errcode = 'P0002';
  end if;
  if p_status not in ('active', 'suspended', 'deactivated') then
    raise exception 'Unknown member status %', p_status using errcode = '22023';
  end if;
  if p_status <> 'active' and v_reason is null then
    raise exception 'Give a reason for suspending or removing a member' using errcode = '22023';
  end if;

  -- The role must belong to the organization's type: checked by the
  -- organization_memberships_check_role trigger.
  update public.organization_memberships
  set role = coalesce(nullif(p_role, ''), role), status = p_status, updated_at = now()
  where id = p_membership;

  insert into public.audit_logs (actor_id, module, action, entity_type, entity_id, organization_id, actor_role, details)
  values ((select auth.uid()), 'platform', 'member.updated', 'organization_membership', p_membership,
          v_old.organization_id, 'main_admin',
          jsonb_build_object('userId', v_old.user_id,
                             'from', jsonb_build_object('role', v_old.role, 'status', v_old.status),
                             'to', jsonb_build_object('role', coalesce(nullif(p_role, ''), v_old.role), 'status', p_status),
                             'reason', v_reason));
end;
$$;

-- ---------------------------------------------------------------------------
-- Platform overview (counts only)
-- ---------------------------------------------------------------------------

create or replace function public.platform_overview()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'Only platform administrators can see the platform overview' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'generatedAt', now(),
    'organizations', (
      select coalesce(jsonb_agg(jsonb_build_object('type', type, 'status', status, 'count', n)), '[]'::jsonb)
      from (select type, status, count(*) as n from public.organizations group by type, status) o
    ),
    'registrations', jsonb_build_object(
      'pending', (select count(*) from public.organizations where status = 'pending'),
      'last30Days', (select count(*) from public.organizations where created_at > now() - interval '30 days')
    ),
    'accounts', jsonb_build_object(
      'total', (select count(*) from public.profiles),
      'active', (select count(*) from public.profiles where status = 'active'),
      'suspended', (select count(*) from public.profiles where status = 'suspended'),
      'inactive', (select count(*) from public.profiles where status = 'inactive'),
      'platformAdmins', (select count(*) from public.profiles where platform_role is not null),
      'withoutOrganization', (
        select count(*) from public.profiles p
        where p.platform_role is null
          and not exists (select 1 from public.organization_memberships m where m.user_id = p.id)
      )
    ),
    'memberships', (
      select coalesce(jsonb_agg(jsonb_build_object('role', r.role, 'label', r.label, 'count', coalesce(n, 0))
                                order by r.organization_type, r.sort_order), '[]'::jsonb)
      from public.organization_roles r
      left join (
        select role, count(*) as n from public.organization_memberships where status = 'active' group by role
      ) m on m.role = r.role
    ),
    'activity', jsonb_build_object(
      'purchaseOrders30Days', (select count(*) from public.purchase_orders where created_at > now() - interval '30 days'),
      'shipmentsInTransit', (select count(*) from public.shipments where status = 'in_transit'),
      'shipmentsReceived30Days', (select count(*) from public.shipments where received_at > now() - interval '30 days'),
      'sales30Days', (select count(*) from public.sales where sold_at > now() - interval '30 days'),
      'openColdChainAlerts', (select count(*) from public.cold_chain_alerts where status <> 'resolved'),
      'activeEvents', (select count(*) from public.events where status = 'active'),
      'articles30Days', (select count(*) from public.event_articles where fetched_at > now() - interval '30 days')
    ),
    'auditEvents7Days', (select count(*) from public.audit_logs where created_at > now() - interval '7 days')
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

revoke all on function
  public.admin_update_member(uuid, text, text, text),
  public.platform_overview()
from public, anon;

grant execute on function
  public.admin_update_member(uuid, text, text, text),
  public.platform_overview()
to authenticated;
