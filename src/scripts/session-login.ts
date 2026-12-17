/**
 * Sign in to a site in TrackJob's own browser profile, once. The scraper uses this
 * session when the site blocks or rate limits searches without a login.
 *
 *   pnpm signin threads            open the Threads login page and wait for you to sign in
 *   pnpm signin linkedin           the same for LinkedIn
 *   pnpm signin status             which sites are signed in (no window)
 *
 * You type the password yourself in the window. TrackJob never reads or stores it;
 * the browser keeps the session cookie in data/browser-profile.
 */
import nextEnv from "@next/env";
import { closeDb, getDb } from "../lib/db";
import { openSession, SESSION_SITES, signedIn, type SessionSite } from "../lib/scraper/session";
import { noteSession, readSessionStatus } from "../lib/session-status";

nextEnv.loadEnvConfig(process.cwd());

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function ownerId(): Promise<string> {
  const fromEnv = process.env.TRACKJOB_OWNER_ID?.trim();
  if (fromEnv) return fromEnv;
  const [owner] = await getDb()<{ id: string }[]>`select id from auth.users order by created_at limit 1`;
  if (!owner) throw new Error("No user found. Open TrackJob once so the user is created.");
  return owner.id;
}

async function main() {
  const arg = (process.argv[2] ?? "").toLowerCase();
  const sites = Object.keys(SESSION_SITES) as SessionSite[];
  const owner = await ownerId();
  if (arg === "status") {
    const ctx = await openSession({ headless: true, ownerId: owner });
    try {
      for (const s of sites) {
        const ok = await signedIn(ctx, s);
        // Keep the app's copy true to the browser profile.
        if (ok && !readSessionStatus()[s]?.signedInAt) noteSession(s, "signed_in");
        if (!ok && readSessionStatus()[s]?.signedInAt) noteSession(s, "signed_out");
        console.log(`${s.padEnd(10)} ${ok ? "signed in" : "NOT signed in"}`);
      }
    } finally {
      await ctx.close();
    }
    return;
  }
  if (!sites.includes(arg as SessionSite)) throw new Error(`Usage: pnpm signin <${sites.join("|")}|status>`);
  const site = arg as SessionSite;
  const ctx = await openSession({ headless: false, ownerId: owner });
  try {
    if (await signedIn(ctx, site)) {
      noteSession(site, "signed_in");
      console.log(`LOGIN_OK ${site}: already signed in to ${SESSION_SITES[site].label}.`);
      return;
    }
    const page = ctx.pages()[0] ?? (await ctx.newPage());
    await page.goto(SESSION_SITES[site].loginUrl, { waitUntil: "domcontentloaded" });
    console.log(`Sign in to ${SESSION_SITES[site].label} in the window that opened. Waiting up to 10 minutes…`);
    const deadline = Date.now() + 10 * 60_000;
    while (Date.now() < deadline) {
      if (ctx.pages().length === 0) throw new Error("The window was closed before sign-in finished.");
      if (await signedIn(ctx, site)) {
        // Let the site finish writing its cookies before the window closes.
        await sleep(4000);
        noteSession(site, "signed_in");
        console.log(`LOGIN_OK ${site}: session saved.`);
        return;
      }
      await sleep(2000);
    }
    throw new Error(`Timed out waiting for the ${SESSION_SITES[site].label} sign-in.`);
  } finally {
    await ctx.close().catch(() => {});
  }
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
