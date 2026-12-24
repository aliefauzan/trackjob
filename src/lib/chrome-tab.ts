import { execFile } from "node:child_process";
import { requireThisComputer } from "./this-computer";

/**
 * Brings a tab that is already open in the user's Chrome to the front. The assistant leaves the
 * filled-in form there; a normal link would open a second, empty form.
 *
 * Two fixed scripts: one lists the tabs of one Chrome process, one focuses a tab by its id. Which tab it is gets decided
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

/**
 * The user's Chrome windows, by process. By name ("Google Chrome") macOS picks any running copy, and
 * that can be the one Playwright started to read job sites. Those copies carry a debugging option.
 */
export function chromePids(ps: string): string[] {
  return ps.split("\n").flatMap((line) => {
    // The helpers live at ".../Google Chrome Helper", Canary and the test build at ".../Google Chrome Canary".
    const m = /^\s*(\d+)\s+\/.*?\/MacOS\/Google Chrome(?:\s+((?:-|\/|[a-z]+:).*))?$/.exec(line.trimEnd());
    return m && !/(^|\s)--(headless|remote-debugging-(pipe|port))\b/.test(m[2] ?? "") ? [m[1]] : [];
  });
}

/**
 * ScriptingBridge, because it is the only one that really talks to a process: with two copies open,
 * AppleScript's `application id` and JavaScript's `Application(pid)` both answer from whichever they
 * like. It stays silent when macOS refuses, so `Application(pid)` goes first, for the error it throws.
 * A process id never starts Chrome.
 */
const CHROME = `ObjC.import("ScriptingBridge");
function chromeWindows(pid) {
  Application(pid).windows.length;
  const app = $.SBApplication.applicationWithProcessIdentifier(pid);
  const list = app.valueForKey("windows").get;
  return { app, windows: Array.from({ length: list.count }, (_, i) => list.objectAtIndex(i)) };
}
const texts = (w, name) => ObjC.deepUnwrap(w.valueForKey("tabs").arrayByApplyingSelector(name)).map(String);
`;

export const LIST_TABS = `${CHROME}function run(argv) {
  const out = [];
  for (const w of chromeWindows(Number(argv[0])).windows) {
    const ids = texts(w, "id"), urls = texts(w, "URL");
    ids.forEach((id, i) => out.push(id + "\\t" + urls[i]));
  }
  return out.join("\\n");
}`;

export const FOCUS_TAB = `${CHROME}function run(argv) {
  const { app, windows } = chromeWindows(Number(argv[0]));
  for (const w of windows) {
    const i = texts(w, "id").indexOf(argv[1]);
    if (i < 0) continue;
    w.setValueForKey($(i + 1), "activeTabIndex");
    if (ObjC.unwrap(w.valueForKey("minimized"))) w.setValueForKey($(false), "minimized");
    w.setValueForKey($(1), "index");
    app.activate;
    return "ok";
  }
  return "closed";
}`;

export type Run = (file: string, args: string[]) => Promise<string>;

const exec: Run = async (file, args) => {
  await requireThisComputer();
  return new Promise((resolve, reject) => {
    // The first call waits for the macOS permission question, so the limit is generous.
    execFile(file, args, { timeout: 30_000, maxBuffer: 8_000_000 }, (error, stdout, stderr) => {
      if (error) reject(new Error(stderr || error.message));
      else resolve(stdout);
    });
  });
};
const script = (run: Run, source: string, args: string[]) => run("/usr/bin/osascript", ["-l", "JavaScript", "-e", source, ...args]);

export function parseTabs(out: string): ChromeTab[] {
  return out.split("\n").flatMap((line) => {
    const at = line.indexOf("\t");
    return at > 0 ? [{ id: line.slice(0, at), url: line.slice(at + 1).trim() }] : [];
  });
}

export async function focusChromeTab(url: string, run: Run = exec, platform: string = process.platform): Promise<FocusResult> {
  if (!webUrl(url)) return fail("invalid");
  if (platform !== "darwin") return fail("unsupported");
  // -1743: the user said no to "TrackJob wants to control Chrome".
  const why = (e: unknown) => (/-1743|not authori[sz]ed/i.test((e as Error).message) ? "permission" : "failed");
  try {
    const pids = chromePids(await run("/bin/ps", ["-axwwo", "pid=,command="]));
    // One copy that does not answer must not hide the tab in another.
    const answers = await Promise.allSettled(pids.map(async (pid) => parseTabs(await script(run, LIST_TABS, [pid])).map((t) => ({ ...t, pid }))));
    const tab = matchTab(url, answers.flatMap((a) => (a.status === "fulfilled" ? a.value : [])));
    if (tab) return (await script(run, FOCUS_TAB, [tab.pid, tab.id])).trim() === "ok" ? { ok: true } : fail("closed");
    const problems = answers.flatMap((a) => (a.status === "rejected" ? [why(a.reason)] : []));
    return fail(problems.includes("permission") ? "permission" : problems.length ? "failed" : "closed");
  } catch (e) {
    return fail(why(e));
  }
}
