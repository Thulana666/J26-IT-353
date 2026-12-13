# Multi-tenant platform: Phase 6 Main Admin inspection mode

Migration: `supabase/migrations/20261217000000_inspection_sessions.sql`.

## Flow

1. The Main Admin opens an organization (`/dashboard/admin/organizations/[id]`)
   and starts an inspection with a reason (at least 5 characters).
2. `start_inspection(org, reason)` ends any open session of that admin
   (recorded as `replaced`, or `expired` if its time had run out), opens a new
   one that expires after the platform setting `inspection_session_minutes`
   (default 60, 5 to 480), and writes `inspection.started` to the audit log.
3. The Main Admin stays signed in as themselves and lands on `/dashboard`, which
   now shows the inspected organization's workspace. Every dashboard page shows
   the banner "Inspecting: Organization name", the reason, the end time and an
   "End inspection" button.
4. `end_inspection()` closes the session and writes `inspection.ended` (or
   `inspection.expired`), then the Main Admin returns to the organization page.

## Enforcement

| Layer | Rule |
| --- | --- |
| Database | `is_inspecting(org)` is true only for an open, unexpired session of an active Main Admin. `can_read_org()` and `can_read_org_as_manager()` use it, so row level security returns the organization's rows only during the session. There are no write policies for tenant tables. |
| Backend | `user_access()` returns the session; `toUser()` gives the Main Admin the inspected organization's manager view, with `readOnly`. `loadUser()` refuses every request that is not GET, HEAD or OPTIONS with 403 "You are inspecting ... read-only". This includes QR lookups, which record a scan. |
| Frontend | `legacyRole()` maps the session to the organization's workspace; `profile.readOnly` hides the cold-chain change controls; the pharmacy context reports `isManager: false`; warehouse manager controls stay hidden (the Main Admin has no warehouse membership). |

Expiry needs no job. An expired session stops granting access at once,
because every check compares `expires_at` with `now()`. The row is closed and
the expiry audited when the Main Admin next starts or ends a session.

## Audit

Start, end, expiry and replacement are written to `audit_logs` with
`module = 'platform'`, `actor_role = 'main_admin'`, the organization and
`inspection_session_id`. The audit log page marks entries made during an
inspection.

## Tests

- `backend/test/platform/inspection.test.mjs` (PGlite, all migrations):
  - no access without a session;
  - only the Main Admin can start one, and only with a reason;
  - access during a session;
  - the session is read-only;
  - ending or expiry removes access;
  - replacement works;
  - the internal `close_inspection` cannot be called directly.
- `backend/test/platform/identity.test.js`: the read-only manager view, and
  that an inspection field on any other account is ignored.
- `backend/test/warehouse/access.test.js`: the inspector reads the warehouse
  but no other warehouse, and every change is refused.

## Known limitations

- The driver and truck pages still show their forms during an inspection.
  Submitting them is refused with the read-only message.
- One open session per Main Admin at a time.
