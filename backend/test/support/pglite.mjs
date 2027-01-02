// In-memory PostgreSQL (PGlite) with minimal Supabase stubs, every migration
// and the sample seeds: for row level security and database function tests.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

const SUPABASE_STUBS = `
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), email text unique, raw_user_meta_data jsonb default '{}'::jsonb);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;
create publication supabase_realtime;
`;

// before: a migration file name; that migration and the later ones are not
// applied (run them with the returned migrate()), for tests of a migration's
// data changes.
export async function createDatabase({ seeds = ["sample_warehouse.sql", "sample_pharmacy.sql", "sample_articles.sql"], before } = {}) {
  const db = new PGlite();
  await db.exec(SUPABASE_STUBS);
  const dir = path.join(ROOT, "supabase/migrations");
  const files = fs.readdirSync(dir).sort();
  const migrate = async (file) => db.exec(fs.readFileSync(path.join(dir, file), "utf8"));
  for (const file of files) {
    if (before && file >= before) break;
    await migrate(file);
  }
  for (const file of seeds) await db.exec(fs.readFileSync(path.join(ROOT, "supabase/seed", file), "utf8"));

  const one = async (sql, params) => (await db.query(sql, params)).rows[0];
  const all = async (sql, params) => (await db.query(sql, params)).rows;

  // Runs fn as the signed-in user (role authenticated, auth.uid() = userId).
  async function asUser(userId, fn) {
    await db.exec("set role authenticated");
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [userId]);
    try {
      return await fn();
    } finally {
      await db.exec("reset role");
      await db.query("select set_config('request.jwt.claim.sub', '', false)");
    }
  }

  async function asRole(role, fn) {
    await db.exec(`set role ${role}`);
    try {
      return await fn();
    } finally {
      await db.exec("reset role");
    }
  }

  return { db, one, all, asUser, asRole, migrate };
}
