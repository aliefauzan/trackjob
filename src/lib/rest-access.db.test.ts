import { afterAll, describe, expect, it, vi } from "vitest";
import nextEnv from "@next/env";

// Real-Postgres check. Opt in with TRACKJOB_DB_TESTS=1 (needs the local Supabase stack), like hunt/store.db.test.ts.
const enabled = process.env.TRACKJOB_DB_TESTS === "1";

describe.skipIf(!enabled)("the public key of Supabase", () => {
  afterAll(async () => {
    if (enabled) await (await import("./db")).closeDb();
  });

  it("opens no table: every table has row level security, and the REST roles have no rights on any", async () => {
    const mode = process.env.NODE_ENV;
    vi.stubEnv("NODE_ENV", "development");
    nextEnv.loadEnvConfig(process.cwd(), true);
    vi.stubEnv("NODE_ENV", mode ?? "test");
    const { getDb } = await import("./db");
    const sql = getDb();
    expect(await sql`select tablename from pg_tables where schemaname = 'public' and not rowsecurity`).toHaveLength(0);
    expect(await sql`select table_name, grantee, privilege_type from information_schema.role_table_grants where table_schema = 'public' and grantee in ('anon', 'authenticated')`).toHaveLength(0);
    expect(await sql`select proname from pg_proc where pronamespace = 'public'::regnamespace and prosecdef and has_function_privilege('authenticated', oid, 'execute')`).toHaveLength(0);
  });
});
