import { randomBytes, randomUUID } from "node:crypto";
import nextEnv from "@next/env";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { runAsOwner } from "../lib/auth";
import { closeDb } from "../lib/db";
import { insertJob } from "../lib/repo";

nextEnv.loadEnvConfig(process.cwd());

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
const serviceKey = process.env.TRACKJOB_E2E_SERVICE_KEY?.trim();
const appUrl = process.env.TRACKJOB_APP_URL?.trim();

if (!supabaseUrl || !publishableKey || !serviceKey || !appUrl) {
  throw new Error("Supabase URL, publishable key, TRACKJOB_E2E_SERVICE_KEY, and TRACKJOB_APP_URL are required.");
}

const admin = createClient(supabaseUrl, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});
const email = `trackjob-e2e-${randomUUID()}@example.com`;
const password = randomBytes(24).toString("base64url");
const jobTitle = `TrackJob E2E ${randomUUID()}`;
let userId: string | undefined;

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

try {
  const created = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: "TrackJob E2E" },
  });
  if (created.error) throw created.error;
  userId = created.data.user.id;

  await runAsOwner(userId, () => insertJob({
    source: "e2e",
    external_id: randomUUID(),
    url: "https://example.com/jobs/e2e",
    apply_type: "company",
    title: jobTitle,
    company: "TrackJob Test",
    location: "Worldwide",
  }));

  const cookieJar = new Map<string, string>();
  const auth = createServerClient(supabaseUrl, publishableKey, {
    cookies: {
      getAll: () => [...cookieJar].map(([name, value]) => ({ name, value })),
      setAll: (cookies) => {
        for (const cookie of cookies) {
          if (cookie.options.maxAge === 0) cookieJar.delete(cookie.name);
          else cookieJar.set(cookie.name, cookie.value);
        }
      },
    },
  });
  const signedIn = await auth.auth.signInWithPassword({ email, password });
  if (signedIn.error) throw signedIn.error;
  assert(cookieJar.size > 0, "Supabase SSR did not create session cookies.");

  const cookie = [...cookieJar].map(([name, value]) => `${name}=${value}`).join("; ");
  const request = (path: string, init?: RequestInit) => fetch(new URL(path, appUrl), {
    ...init,
    headers: { ...init?.headers, cookie },
    redirect: "manual",
  });

  const home = await request("/");
  assert(home.status === 200, `Authenticated home returned ${home.status}.`);

  const jobs = await request("/jobs?tab=new");
  const jobsHtml = await jobs.text();
  assert(jobs.status === 200, `Authenticated jobs page returned ${jobs.status}.`);
  assert(jobsHtml.includes(jobTitle), "Jobs page did not return account-owned test job.");

  const tasks = await request("/api/tasks");
  const taskPayload = await tasks.json() as { active?: unknown; recent?: unknown };
  assert(tasks.status === 200, `Authenticated tasks API returned ${tasks.status}.`);
  assert(Array.isArray(taskPayload.active) && Array.isArray(taskPayload.recent), "Tasks API returned an invalid payload.");

  const signOut = await request("/auth/sign-out", { method: "POST" });
  assert(signOut.status === 303, `Sign-out returned ${signOut.status}.`);
  assert(signOut.headers.get("location") === `${new URL(appUrl).origin}/login`, "Sign-out redirect used wrong origin.");

  console.log(JSON.stringify({
    auth: "passed",
    database: "passed",
    owner_scope: "passed",
    pages: ["/", "/jobs?tab=new"],
    api: "/api/tasks",
    sign_out: "passed",
  }));
} finally {
  if (userId) await admin.auth.admin.deleteUser(userId);
  await closeDb();
}
