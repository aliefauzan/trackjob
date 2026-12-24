import { NextRequest } from "next/server";
import { expect, it, vi } from "vitest";
import nextConfig from "../../next.config";

const auth = vi.hoisted(() => ({ getUser: vi.fn(), signInWithPassword: vi.fn() }));
vi.mock("@supabase/ssr", () => ({ createServerClient: () => ({ auth }) }));

import { proxy } from "@/proxy";

const send = async (method: string, headers: Record<string, string>) => {
  for (const [k, v] of [["NODE_ENV", "development"], ["TRACKJOB_LOCAL_AUTO_LOGIN", "true"], ["TRACKJOB_DEV_LOGIN_EMAIL", "a@b.c"], ["TRACKJOB_DEV_LOGIN_PASSWORD", "x"], ["NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:1"], ["NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "k"]]) vi.stubEnv(k, v);
  auth.getUser.mockResolvedValue({ data: { user: null }, error: null });
  auth.signInWithPassword.mockResolvedValue({ data: { user: { id: "me" } }, error: null });
  return (await proxy(new NextRequest("http://127.0.0.1:3000/api/hunt/run", { method, headers: { host: "127.0.0.1:3000", ...headers } }))).status;
};

it("does not sign in a request that another website sends, so it cannot start a hunt", async () => {
  const foreign: Record<string, string>[] = [
    { "sec-fetch-site": "cross-site", origin: "https://evil.example" },
    { "sec-fetch-site": "same-site", origin: "http://127.0.0.1:8080" },
    { origin: "https://evil.example" },
    { origin: "http://127.0.0.1:8080" },
    { origin: "null" },
  ];
  for (const headers of foreign) {
    expect(await send("POST", headers), JSON.stringify(headers)).toBe(403);
    expect(auth.signInWithPassword).not.toHaveBeenCalled();
  }
});

it("lets the app itself, tools without a browser, a tunnel and a link from elsewhere through", async () => {
  expect(await send("POST", { "sec-fetch-site": "same-origin", origin: "http://127.0.0.1:3000" })).toBe(200);
  expect(await send("POST", { origin: "http://127.0.0.1:3000" })).toBe(200);
  expect(await send("POST", {})).toBe(200);
  expect(await send("POST", { origin: "https://jobs.example.com", "x-forwarded-host": "jobs.example.com" })).not.toBe(403);
  expect(await send("GET", { "sec-fetch-site": "cross-site" })).toBe(200);
});

it("cannot be shown in a frame of another website", async () => {
  const [all] = await nextConfig.headers!();
  expect(all.source).toBe("/:path*");
  expect(all.headers).toContainEqual({ key: "Content-Security-Policy", value: "frame-ancestors 'self'" });
});
