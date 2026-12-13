-- Multi-tenant platform, Phase 6: Main Admin inspection sessions.
--
-- The Main Admin stays signed in as themselves and opens a session for one
-- organization, with a reason. While the session is open and unexpired,
-- is_inspecting() (20261214000004) lets row level security return that
-- organization's rows to the Main Admin, read-only: there are no write
-- policies for tenant tables, and the backend refuses every change while a
-- session is open (backend/src/platform/identity.js).
--
-- A session ends when the Main Admin ends it, starts another one, or its
-- time runs out (platform setting inspection_session_minutes). Starting and
-- ending are written to audit_logs with the session id. A session that ran
-- out is recorded as expired the next time the Main Admin starts or ends one.
--
-- Adds no tables and changes no data. Depends on 20261214000000 .. 20261216000000.

-- Closes the caller's open session, if any: 'expired' when its time has run
-- out, otherwise p_end_reason. Writes the audit entry. Returns the session.
create or replace function public.close_inspection(p_admin uuid, p_end_reason text)
returns public.admin_inspection_sessions
language plpgsql security definer set search_path = ''
as $$
declare
  v_session public.admin_inspection_sessions%rowtype;
  v_reason  text;
begin
  select * into v_session from public.admin_inspection_sessions
  where admin_id = p_admin and ended_at is null
  for update;
  if v_session.id is null then
    return null;
  end if;

  v_reason := case when v_session.expires_at <= now() then 'expired' else p_end_reason end;
  update public.admin_inspection_sessions
  set ended_at = least(now(), greatest(v_session.expires_at, v_session.started_at)), end_reason = v_reason
  where id = v_session.id
  returning * into v_session;

  insert into public.audit_logs (actor_id, module, action, entity_type, entity_id, organization_id, actor_role,
                                 inspection_session_id, details)
  values (p_admin, 'platform', 'inspection.' || v_reason, 'organization', v_session.organization_id,
          v_session.organization_id, 'main_admin', v_session.id,
          jsonb_build_object('startedAt', v_session.started_at, 'endedAt', v_session.ended_at));
  return v_session;
end;
$$;

-- Main Admin: start inspecting an organization. Ends any open session first.
create or replace function public.start_inspection(p_org uuid, p_reason text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_admin   uuid := (select auth.uid());
  v_reason  text := btrim(coalesce(p_reason, ''));
  v_minutes integer;
  v_id      uuid;
begin
  if not public.is_main_admin() then
    raise exception 'Only the Main Admin can inspect an organization' using errcode = '42501';
  end if;
  if length(v_reason) < 5 then
    raise exception 'Give a reason for the inspection (at least 5 characters)' using errcode = '22023';
  end if;
  if not exists (select 1 from public.organizations where id = p_org) then
    raise exception 'Organization not found' using errcode = 'P0002';
  end if;

  perform public.close_inspection(v_admin, 'replaced');

  select coalesce((value #>> '{}')::integer, 60) into v_minutes
  from public.platform_settings where key = 'inspection_session_minutes';
  v_minutes := least(greatest(coalesce(v_minutes, 60), 5), 480);

  insert into public.admin_inspection_sessions (admin_id, organization_id, reason, expires_at)
  values (v_admin, p_org, left(v_reason, 1000), now() + make_interval(mins => v_minutes))
  returning id into v_id;

  insert into public.audit_logs (actor_id, module, action, entity_type, entity_id, organization_id, actor_role,
                                 inspection_session_id, details)
  values (v_admin, 'platform', 'inspection.started', 'organization', p_org, p_org, 'main_admin', v_id,
          jsonb_build_object('reason', left(v_reason, 1000), 'minutes', v_minutes));
  return v_id;
end;
$$;

-- Main Admin: end the open inspection. Returns the organization that was
-- inspected, or null when no session was open.
create or replace function public.end_inspection()
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_session public.admin_inspection_sessions%rowtype;
begin
  if not public.is_main_admin() then
    raise exception 'Only the Main Admin can end an inspection' using errcode = '42501';
  end if;
  v_session := public.close_inspection((select auth.uid()), 'ended');
  return v_session.organization_id;
end;
$$;

revoke all on function
  public.close_inspection(uuid, text),
  public.start_inspection(uuid, text),
  public.end_inspection()
from public, anon, authenticated;

-- close_inspection is internal (it takes any admin id): no grant.
grant execute on function public.start_inspection(uuid, text), public.end_inspection() to authenticated;
