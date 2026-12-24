import { describe, expect, it, vi } from "vitest";
import { chromePids, FOCUS_TAB, focusChromeTab, LIST_TABS, matchTab, parseTabs, type Run } from "./chrome-tab";

const tabs = (...urls: string[]) => urls.map((url, i) => ({ id: String(i + 1), url }));
const hit = (target: string, ...urls: string[]) => matchTab(target, tabs(...urls))?.id ?? null;

describe("matchTab", () => {
  it("matches host and path, whatever happened to www, the slash or the tracking", () => {
    expect(hit("https://jobs.example.com/apply/12?utm_source=x", "https://example.com/", "https://www.jobs.example.com/apply/12/?step=2")).toBe("2");
    expect(hit("https://jobs.example.com/apply/12", "https://jobs.example.com/apply/13", "https://jobs.example.com/apply")).toBeNull();
    expect(hit("https://jobs.example.com/apply/12", "https://evil.example/jobs.example.com/apply/12")).toBeNull();
  });
  it("never picks the form of another job on the same page", () => {
    expect(hit("https://example.com/careers?gh_jid=1", "https://example.com/careers?gh_jid=2")).toBeNull();
    expect(hit("https://example.com/careers?gh_jid=1", "https://example.com/careers?gh_jid=2", "https://example.com/careers?gh_jid=1&s=9")).toBe("2");
  });
  it("the list of all jobs is not the form", () => {
    expect(hit("https://example.com/careers?gh_jid=1", "https://example.com/careers")).toBeNull();
  });
  it("follows the form to a page below it, but only from an address with a number", () => {
    expect(hit("https://jobs.example.com/acme/3f2a-9", "https://jobs.example.com/acme/3f2a-90/apply", "https://jobs.example.com/acme/3f2a-9/apply?step=2")).toBe("2");
    expect(hit("https://jobs.example.com/acme/3f2a-9", "https://jobs.example.com/acme/3f2a-9/apply", "https://jobs.example.com/acme/3f2a-9")).toBe("2");
    expect(hit("https://jobs.example.com/acme/jobs", "https://jobs.example.com/acme/jobs/other")).toBeNull();
  });
  it("ports, IDN hosts, quotes and two of the same", () => {
    expect(hit("http://localhost:3000/f", "http://localhost:3001/f", "http://localhost:3000/f")).toBe("2");
    expect(hit("https://example.com:443/f", "https://example.com/f")).toBe("1");
    expect(hit("https://bücher.example/f", "https://xn--bcher-kva.example/f")).toBe("1");
    expect(hit('https://example.com/a"b\' & do shell script "x"', "https://example.com/a%22b'%20&%20do%20shell%20script%20%22x%22")).toBe("1");
    expect(hit("https://example.com/f", "https://example.com/f", "https://example.com/f")).toBe("1");
  });
  it("prefers the tab that shares the most of the query", () => {
    expect(hit("https://example.com/form?lang=id&x=1", "https://example.com/form", "https://example.com/form?lang=id")).toBe("2");
  });
  it("reads a #/ route as part of the path", () => {
    expect(hit("https://example.com/#!/apply/1", "https://example.com/#!/apply/2")).toBeNull();
    expect(hit("https://example.com/#/apply/1", "https://example.com/#/apply/2", "https://example.com/#/apply/1/")).toBe("2");
  });
  it("only web links", () => {
    expect(hit("javascript:alert(1)", "javascript:alert(1)")).toBeNull();
    expect(hit("https://example.com/a", "chrome://settings", "not a url")).toBeNull();
  });
});

const APP = "/Applications/Google Chrome.app/Contents";
const MINE = `  501 ${APP}/MacOS/Google Chrome`;
const ROBOT = `  777 ${APP}/MacOS/Google Chrome --disable-field-trial-config --user-data-dir=/tmp/x --remote-debugging-pipe --no-startup-window`;

describe("chromePids", () => {
  it("finds the user's Chrome, also with options or from another folder", () => {
    expect(chromePids([MINE, `502 /Users/a b${APP}/MacOS/Google Chrome --profile-directory=Default`, `503 ${APP}/MacOS/Google Chrome https://example.com/`].join("\n"))).toEqual(["501", "502", "503"]);
  });
  it("leaves out helpers, robots, other builds and programs that only name it", () => {
    expect(chromePids([
      ROBOT,
      `778 ${APP}/MacOS/Google Chrome --headless=new`,
      `779 ${APP}/MacOS/Google Chrome --remote-debugging-port=9222`,
      `780 ${APP}/Frameworks/Google Chrome Framework.framework/Versions/1/Helpers/Google Chrome Helper.app/Contents/MacOS/Google Chrome Helper --type=gpu-process`,
      `781 ${APP}/Frameworks/x/Google Chrome Helper (Renderer).app/Contents/MacOS/Google Chrome Helper (Renderer) --type=renderer`,
      "782 /Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary",
      "783 grep Google Chrome",
      "",
    ].join("\n"))).toEqual([]);
  });
});

describe("focusChromeTab", () => {
  const list = "11\thttps://example.com/a\n12\thttps://example.com/form?x=1\n";
  /** `chromes`: what each process answers to the list script. */
  const mac = (ps: string, chromes: Record<string, string | Error>) => vi.fn<Run>(async (file, args) => {
    if (file === "/bin/ps") return ps;
    const [, , , source, pid] = args;
    const answer = chromes[pid];
    if (answer instanceof Error) throw answer;
    return source === LIST_TABS ? answer : "ok\n";
  });
  it("focuses the matching tab by process and id, with fixed scripts", async () => {
    const run = mac(`${ROBOT}\n${MINE}`, { 501: list });
    expect(await focusChromeTab("https://example.com/form", run, "darwin")).toEqual({ ok: true });
    expect(run.mock.calls.slice(1)).toEqual([
      ["/usr/bin/osascript", ["-l", "JavaScript", "-e", LIST_TABS, "501"]],
      ["/usr/bin/osascript", ["-l", "JavaScript", "-e", FOCUS_TAB, "501", "12"]],
    ]);
  });
  it("looks in every Chrome: the first has no such tab or does not answer, the second has it", async () => {
    const two = `${MINE}\n  502 ${APP}/MacOS/Google Chrome --user-data-dir=/tmp/y`;
    for (const first of ["5\thttps://example.org/\n", "", new Error("Application can't be found. (-2700)")]) {
      const run = mac(two, { 501: first, 502: list });
      expect(await focusChromeTab("https://example.com/form", run, "darwin")).toEqual({ ok: true });
      expect(run.mock.calls.at(-1)![1].slice(-2)).toEqual(["502", "12"]);
    }
  });
  it("never runs anything for a bad link or another system", async () => {
    const run = mac(MINE, {});
    expect(await focusChromeTab("file:///etc/passwd", run, "darwin")).toMatchObject({ reason: "invalid" });
    expect(await focusChromeTab("https://example.com", run, "linux")).toMatchObject({ reason: "unsupported" });
    expect(run).not.toHaveBeenCalled();
  });
  it("says why it did not work", async () => {
    const at = (url: string, run: Run) => focusChromeTab(url, run, "darwin");
    expect(await at("https://example.com/gone", mac(MINE, { 501: list }))).toMatchObject({ reason: "closed", message: "Tab-nya sudah ketutup." });
    expect(await at("https://example.com/a", mac(ROBOT, {}))).toMatchObject({ reason: "closed" });
    expect(await at("https://example.com/a", mac(MINE, { 501: new Error("execution error: Error: Not authorized to send Apple events to Google Chrome. (-1743)") }))).toMatchObject({ reason: "permission" });
    expect(await at("https://example.com/a", mac(MINE, { 501: new Error("timeout") }))).toMatchObject({ reason: "failed" });
    expect(await at("https://example.com/a", async () => { throw new Error("ps"); })).toMatchObject({ reason: "failed" });
  });
  it("parses the list", () => {
    expect(parseTabs(`${list}\n`)).toHaveLength(2);
  });
});
