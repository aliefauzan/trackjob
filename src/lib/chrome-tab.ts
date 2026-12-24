import { execFile } from "node:child_process";

/**
 * Brings a tab that is already open in the user's Chrome to the front. The assistant leaves the
 * filled-in form there; a normal link would open a second, empty form.
 *
 * Two fixed scripts: one lists the tabs, one focuses a tab by its id. Which tab it is gets decided
 * here, in `matchTab`. Nothing from a URL ever becomes part of a script: values go in as arguments.
 */

export interface ChromeTab {
  id: string;
  url: string;
}

export type FocusResult = { ok: true } | { ok: false; reason: "closed" | "unsupported" | "permission" | "invalid" | "failed"; message: string };

const FAIL = {
  closed: "Tab-nya sudah ketutup.",
  unsupported: "TrackJob cuma bisa buka tab Chrome di Mac. Cari tab form-nya di browser lo.",
  permission: "macOS belum ngizinin TrackJob ngatur Chrome. Izinin di System Settings, Privacy & Security, Automation.",
  invalid: "Alamat form-nya bukan link web.",
  failed: "Chrome nggak ngerespons. Buka tab form-nya langsung di Chrome.",
} as const;
const fail = (reason: keyof typeof FAIL): FocusResult => ({ ok: false, reason, message: FAIL[reason] });

export function webUrl(value: string): URL | null {
  try {
    const u = new URL(value);
    return u.protocol === "http:" || u.protocol === "https:" ? u : null;
  } catch {
    return null;
  }
}

/** Query keys that say which job a form is for. Others (utm_*, session, locale) change all the time. */
const JOB_KEY = /^(gh_jid|jk|jid|id|token|job|job_?id|currentjobid|req|req_?id|requisition_?id|posting_?id|vacancy_?id)$/i;

const place = (u: URL) => {
  // "#/apply/12" and "#!/apply/12" are paths in single-page sites; "#section" is not.
  const route = /^#!?\//.test(u.hash) ? u.hash.replace(/\/+$/, "") : "";
  return `${u.host.replace(/^www\./, "").toLowerCase()}${u.pathname.replace(/\/+$/, "")}${route}`;
};

/**
 * The open tab that shows this form: same host and path. The query may differ, but never in a
 * value that names the job, because that is another application or the list of all jobs. The tab
 * that shares the most of the query wins, then the first one. A site can also move on to a page
 * below the form's own ("/jobs/12" to "/jobs/12/apply"): that tab counts when the address ends in
 * something with a number in it, like a job id, and no tab matches exactly.
 */
export function matchTab<T extends { url: string }>(target: string, tabs: T[]): T | null {
  const want = webUrl(target);
  if (!want) return null;
  const at = place(want);
  const deeper = /\/[^/]*\d[^/]*$/.test(at) ? `${at}/` : null;
  let best: { tab: T; shared: number } | null = null;
  for (const tab of tabs) {
    const have = webUrl(tab.url);
    if (!have) continue;
    const exact = place(have) === at;
    if (!exact && !(deeper && place(have).startsWith(deeper))) continue;
    let shared = exact ? 0 : -1000;
    let other = false;
    for (const [k, v] of want.searchParams) {
      const theirs = have.searchParams.get(k);
      if (theirs === v) shared++;
      else if (JOB_KEY.test(k)) other = true;
    }
    if (!other && (!best || shared > best.shared)) best = { tab, shared };
  }
  return best?.tab ?? null;
}

// `is running` first, so the check never starts Chrome.
export const LIST_TABS = `on run
  if application id "com.google.Chrome" is not running then return ""
  set out to ""
  -- "tab" means a browser tab inside the tell block.
  set sep to character id 9
  tell application id "com.google.Chrome"
    repeat with w in windows
      repeat with t in tabs of w
        set out to out & (id of t) & sep & (URL of t) & linefeed
      end repeat
    end repeat
  end tell
  return out
end run`;

export const FOCUS_TAB = `on run argv
  set wanted to item 1 of argv
  tell application id "com.google.Chrome"
    repeat with w in windows
      set i to 0
      repeat with t in tabs of w
        set i to i + 1
        if ((id of t) as text) is wanted then
          set active tab index of w to i
          if minimized of w then set minimized of w to false
          set index of w to 1
          activate
          return "ok"
        end if
      end repeat
    end repeat
  end tell
  return "closed"
end run`;

export type RunScript = (script: string, args: string[]) => Promise<string>;

const osascript: RunScript = (script, args) =>
  new Promise((resolve, reject) => {
    // The first call waits for the macOS permission question, so the limit is generous.
    execFile("/usr/bin/osascript", ["-e", script, ...args], { timeout: 30_000, maxBuffer: 4_000_000 }, (error, stdout, stderr) => {
      if (error) reject(new Error(stderr || error.message));
      else resolve(stdout);
    });
  });

export function parseTabs(out: string): ChromeTab[] {
  return out.split("\n").flatMap((line) => {
    const at = line.indexOf("\t");
    return at > 0 ? [{ id: line.slice(0, at), url: line.slice(at + 1).trim() }] : [];
  });
}

export async function focusChromeTab(url: string, run: RunScript = osascript, platform: string = process.platform): Promise<FocusResult> {
  if (!webUrl(url)) return fail("invalid");
  if (platform !== "darwin") return fail("unsupported");
  try {
    const tab = matchTab(url, parseTabs(await run(LIST_TABS, [])));
    if (!tab) return fail("closed");
    return (await run(FOCUS_TAB, [tab.id])).trim() === "ok" ? { ok: true } : fail("closed");
  } catch (e) {
    // -1743: the user said no to "TrackJob wants to control Chrome".
    return fail(/-1743|not authori[sz]ed/i.test((e as Error).message) ? "permission" : "failed");
  }
}
