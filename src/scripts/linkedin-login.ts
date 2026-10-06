import { isLoggedIn, openProfileContext } from "../lib/apply/linkedin";

/**
 * One-time setup: opens a browser window with TrackJob's own profile so you can
 * log in to LinkedIn yourself. The session cookie stays in data/browser-profile
 * and is reused by the apply assistant. Your password is never stored by TrackJob.
 */
const ctx = await openProfileContext();
const page = ctx.pages()[0] ?? (await ctx.newPage());
await page.goto("https://www.linkedin.com/login");
console.log("Log in to LinkedIn in the opened window. This script exits once you're logged in.");
for (;;) {
  if (page.isClosed()) break;
  if (await isLoggedIn(page)) {
    console.log("✔ Logged in. Session saved — you can close this.");
    await new Promise((r) => setTimeout(r, 2000));
    break;
  }
  await new Promise((r) => setTimeout(r, 2000));
}
await ctx.close();
