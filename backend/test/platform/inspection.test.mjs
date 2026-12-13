// Main Admin inspection sessions
// (supabase/migrations/20261217000000_inspection_sessions.sql): row level
// security opens one organization's rows to the Main Admin only while a
// session is open and unexpired, read-only; start and end are audited.

import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { createDatabase } from "../support/pglite.mjs";

let db, one, all, asUser;
const U = {};

const signUp = async (email) => (await one("insert into auth.users (email) values ($1) returning id", [email])).id;
const call = (userId, sql, params) => asUser(userId, () => one(sql, params));
const start = (userId, org, reason = "Customer reported missing stock") =>
  call(userId, "select public.start_inspection($1, $2) id", [org, reason]).then((r) => r.id);
const salesSeen = (userId, pharmacyId) =>
  call(userId, "select count(*)::int n from sales where pharmacy_id = $1", [pharmacyId]).then((r) => r.n);
const auditActions = (sessionId) =>
  all("select action from audit_logs where inspection_session_id = $1 order by created_at, action", [sessionId]).then((rows) =>
    rows.map((r) => r.action)
  );

before(async () => {
  ({ db, one, all, asUser } = await createDatabase());
  U.mainAdmin = await signUp("main@test.local");
  U.superAdmin = await signUp("super@test.local");
  await db.query("update profiles set platform_role = 'main_admin' where id = $1", [U.mainAdmin]);
  await db.query("update profiles set platform_role = 'super_admin' where id = $1", [U.superAdmin]);
  // A seeded pharmacy organization that has sales.
  const row = await one(
    `select ph.id pharmacy_id, ph.organization_id org from pharmacies ph
     where ph.organization_id is not null and exists (select 1 from sales s where s.pharmacy_id = ph.id) limit 1`
  );
  U.pharmacy = row.pharmacy_id;
  U.org = row.org;
  U.otherOrg = (await one("select id from organizations where id <> $1 limit 1", [U.org])).id;
  U.sales = (await one("select count(*)::int n from sales where pharmacy_id = $1", [U.pharmacy])).n;
  assert.ok(U.sales > 0);
});

describe("inspection sessions", () => {
  test("without a session the Main Admin reads none of the organization's rows", async () => {
    assert.equal(await salesSeen(U.mainAdmin, U.pharmacy), 0);
  });

  test("only the Main Admin can start one, and only with a reason", async () => {
    await assert.rejects(start(U.superAdmin, U.org), /Only the Main Admin/);
    await assert.rejects(start(U.mainAdmin, U.org, "  "), /Give a reason/);
    await assert.rejects(start(U.mainAdmin, "00000000-0000-0000-0000-000000000001"), /Organization not found/);
  });

  test("during a session the Main Admin reads that organization only, and the start is audited", async () => {
    U.session = await start(U.mainAdmin, U.org);
    assert.equal(await salesSeen(U.mainAdmin, U.pharmacy), U.sales);
    const { a } = await call(U.mainAdmin, "select public.my_access() a");
    assert.equal(a.inspection.organizationId, U.org);
    assert.equal(a.inspection.pharmacyId, U.pharmacy);
    assert.deepEqual(await auditActions(U.session), ["inspection.started"]);
    const s = await one("select extract(epoch from expires_at - started_at)::int / 60 m from admin_inspection_sessions where id = $1", [U.session]);
    assert.equal(s.m, 60);
  });

  test("the session is read-only", async () => {
    await assert.rejects(
      call(U.mainAdmin, "update sales set sold_at = sold_at where pharmacy_id = $1", [U.pharmacy]),
      /permission denied|row-level security/
    );
  });

  test("ending it closes access and is audited", async () => {
    const { org } = await call(U.mainAdmin, "select public.end_inspection() org");
    assert.equal(org, U.org);
    assert.equal(await salesSeen(U.mainAdmin, U.pharmacy), 0);
    assert.deepEqual(await auditActions(U.session), ["inspection.started", "inspection.ended"]);
    const { a } = await call(U.mainAdmin, "select public.my_access() a");
    assert.equal(a.inspection, null);
  });

  test("an expired session grants nothing and is recorded as expired when the next one starts", async () => {
    const first = await start(U.mainAdmin, U.org);
    await db.query(
      "update admin_inspection_sessions set started_at = now() - interval '2 hours', expires_at = now() - interval '1 hour' where id = $1",
      [first]
    );
    assert.equal(await salesSeen(U.mainAdmin, U.pharmacy), 0);
    const second = await start(U.mainAdmin, U.otherOrg);
    const closed = await one("select end_reason, ended_at = expires_at as at_expiry from admin_inspection_sessions where id = $1", [first]);
    assert.deepEqual([closed.end_reason, closed.at_expiry], ["expired", true]);
    assert.ok((await auditActions(first)).includes("inspection.expired"));
    // The new session is for another organization: the first one stays closed.
    assert.equal(await salesSeen(U.mainAdmin, U.pharmacy), 0);
    await call(U.mainAdmin, "select public.end_inspection()");
    assert.ok((await auditActions(second)).includes("inspection.ended"));
  });

  test("starting a new session replaces the open one", async () => {
    const first = await start(U.mainAdmin, U.otherOrg);
    await start(U.mainAdmin, U.org);
    assert.equal((await one("select end_reason from admin_inspection_sessions where id = $1", [first])).end_reason, "replaced");
    assert.equal((await one("select count(*)::int n from admin_inspection_sessions where admin_id = $1 and ended_at is null", [U.mainAdmin])).n, 1);
    await call(U.mainAdmin, "select public.end_inspection()");
  });

  test("close_inspection is not callable by signed-in users", async () => {
    await assert.rejects(call(U.mainAdmin, "select public.close_inspection($1, 'ended')", [U.mainAdmin]), /permission denied/);
  });
});
