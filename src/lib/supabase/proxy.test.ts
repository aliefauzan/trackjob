import { AuthRetryableFetchError, AuthSessionMissingError } from "@supabase/supabase-js";
import { NextRequest } from "next/server";
import { beforeEach, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ getUser: vi.fn(), signInWithPassword: vi.fn() }));
vi.mock("@supabase/ssr", () => ({ createServerClient: () => ({ auth }) }));

import { proxy } from "@/proxy";

const down = new AuthRetryableFetchError("fetch failed", 0);
const visit = async (path: string) => {
  const res = await proxy(new NextRequest(`http://127.0.0.1:3000${path}`, { headers: { host: "127.0.0.1:3000" } }));
  const to = res.headers.get("location");
  return to ? new URL(to) : null;
};
beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:1");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "k");
  vi.stubEnv("TRACKJOB_LOCAL_AUTO_LOGIN", "");
  auth.getUser.mockResolvedValue({ data: { user: null }, error: new AuthSessionMissingError() });
});

it("sends you to the login page and back to where you were, without leftovers of the address", async () => {
  const to = (await visit("/settings?tab=ai&error=x"))!;
  expect(to.pathname).toBe("/login");
  expect(Object.fromEntries(to.searchParams)).toEqual({ next: "/settings?tab=ai&error=x" });
});

it("says that the database is off instead of asking for a password you never made", async () => {
  auth.getUser.mockResolvedValue({ data: { user: null }, error: down });
  expect((await visit("/"))!.searchParams.get("error")).toBe("offline");

  // First visit: there is no session yet, and the automatic sign-in cannot reach the database.
  auth.getUser.mockResolvedValue({ data: { user: null }, error: new AuthSessionMissingError() });
  auth.signInWithPassword.mockResolvedValue({ data: { user: null }, error: down });
  for (const [k, v] of [["NODE_ENV", "development"], ["TRACKJOB_LOCAL_AUTO_LOGIN", "true"], ["TRACKJOB_DEV_LOGIN_EMAIL", "a@b.c"], ["TRACKJOB_DEV_LOGIN_PASSWORD", "x"]]) vi.stubEnv(k, v);
  expect((await visit("/"))!.searchParams.get("error")).toBe("offline");
});
