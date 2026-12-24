/**
 * Pure helpers shared by the content script (classic script, injected) and the
 * service worker (side-effect module import). No DOM access in here, so it is
 * unit-tested by vitest in extension/lib/match.test.ts.
 */
(() => {
  const norm = (s) =>
    String(s ?? "")
      .toLowerCase()
      .replace(/['’`]/g, "")
      .replace(/[^\p{L}\p{N} ]+/gu, " ")
      .replace(/\s+/g, " ")
      .trim();

  /** "First Name ✱", "Email*:", "Phone (required)" → "First Name", "Email", "Phone". */
  const cleanLabel = (s) =>
    String(s ?? "")
      .replace(/[✱*]/g, " ")
      .replace(/\((required|optional|wajib)\)/gi, " ")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/^(required|wajib)\s+|\s+(required|wajib)$/i, "")
      .replace(/[:：]\s*$/, "")
      .trim()
      .slice(0, 300);

  /**
   * Field name/id as a last-resort label: "first_name" → "first name",
   * "linkedinUrl" → "linkedin url". Generated names
   * ("job_application[answers_attributes][0][text_value]", "q_1234") say nothing.
   */
  const humanizeName = (name) => {
    const s = String(name ?? "");
    if (!s || /[[\]]|\d{3,}|^(input|field|text|q)[-_]?\d*$/i.test(s) || s.length > 40) return "";
    return s
      .replace(/([a-z])([A-Z])/g, "$1 $2")
      .replace(/[-_.]+/g, " ")
      .toLowerCase()
      .trim();
  };

  /** HTML autocomplete tokens are the most reliable signal a form gives us. */
  const AUTOCOMPLETE = {
    "given-name": "First name",
    "family-name": "Last name",
    name: "Full name",
    email: "Email",
    tel: "Phone",
    "tel-national": "Phone",
    "address-level2": "City",
    url: "Website",
  };
  const autocompleteLabel = (token) => {
    const parts = String(token ?? "").toLowerCase().split(/\s+/).filter(Boolean);
    return AUTOCOMPLETE[parts[parts.length - 1]] ?? "";
  };

  const isPlaceholderOption = (text) =>
    !norm(text) || /^(select|choose|please select|pilih|none selected|-+)\b/i.test(String(text).trim());

  /**
   * Index of the option that best matches an answer, or -1.
   * Exact → option starts with answer → answer starts with option ("Yes, I am
   * authorised" picks "Yes") → leading Yes/No → containment.
   */
  const pickOption = (options, answer) => {
    const a = norm(answer);
    if (!a) return -1;
    const opts = options.map((o) => (isPlaceholderOption(o) ? "" : norm(o)));
    const find = (test) => opts.findIndex((o) => o && test(o));
    let i = find((o) => o === a);
    if (i < 0) i = find((o) => o.startsWith(a));
    if (i < 0) i = find((o) => a.startsWith(o + " ") || a === o);
    if (i < 0) {
      const yn = a.match(/^(yes|no|ya|tidak)\b/)?.[1];
      if (yn) {
        const word = yn === "ya" ? "yes" : yn === "tidak" ? "no" : yn;
        i = find((o) => o.split(" ")[0] === word || (word === "yes" && o.split(" ")[0] === "ya") || (word === "no" && o.split(" ")[0] === "tidak"));
      }
    }
    if (i < 0 && a.length >= 3) i = find((o) => o.includes(a) || (o.length >= 3 && a.includes(o)));
    return i;
  };

  /**
   * The number to type into a field that takes digits only. "+62 812-0000-1" and "Rp 12.000.000"
   * are one number with separators, "3.71 / 4.00" and "2 years" start with one. Empty when there is none.
   */
  const numberText = (answer) => {
    const s = String(answer ?? "");
    if (/^\s*\+?\d[\d\s().-]{7,}$/.test(s) && !/\s-\s|^\s*\d{4}-\d\d-\d\d|\d\.\d{1,2}\b(?!\.)/.test(s)) return s.replace(/\D/g, "");
    const m = s.match(/\d+(?:[.,]\d{3})+(?!\d)|\d+(?:[.,]\d+)?/)?.[0] ?? "";
    return /[.,]\d{3}(?!\d)/.test(m) ? m.replace(/[.,]/g, "") : m.replace(",", ".");
  };

  /** Which PDF a file input wants, from its label/name/id/accept text. */
  const fileKind = (text, onlyFileInput) => {
    const t = norm(text);
    if (/cover|motivation|surat lamaran/.test(t)) return "cover_letter";
    if (/resume|résumé|cv|curriculum|daftar riwayat/.test(t)) return "cv";
    return onlyFileInput ? "cv" : null;
  };

  const slug = (s) =>
    norm(s)
      .replace(/\b(pt|tbk|inc|ltd|llc|gmbh|corp|corporation|co|company|limited|group|technologies|technology|indonesia)\b/g, " ")
      .replace(/\s+/g, "");

  const linkedinJobId = (url) => String(url ?? "").match(/(?:jobs\/view\/(?:[^/?#]*-)?|currentJobId=)(\d{6,})/)?.[1] ?? null;

  const urlKey = (url) => {
    try {
      const u = new URL(url);
      return (u.hostname.replace(/^www\./, "") + u.pathname.replace(/\/+$/, "")).toLowerCase();
    } catch {
      return "";
    }
  };

  /** Query keys that name the job, as in src/lib/chrome-tab.ts: "embed/job_app?token=1" and "?token=2" are two forms. */
  const JOB_KEY = /^(gh_jid|jk|jid|id|token|job|job_?id|currentjobid|req|req_?id|requisition_?id|posting_?id|vacancy_?id)$/i;
  const jobKeys = (url) => {
    try {
      return [...new URL(url).searchParams].filter(([k]) => JOB_KEY.test(k));
    } catch {
      return [];
    }
  };

  /** Of the jobs on the page's path, the one its query names. Null when the query names another, or it could be several. */
  const sameForm = (jobs, tabUrl) => {
    const tab = new Map(jobKeys(tabUrl));
    const open = jobs.filter((j) => jobKeys(j.url).every(([k, v]) => !tab.has(k) || tab.get(k) === v));
    const named = open.find((j) => jobKeys(j.url).some(([k]) => tab.has(k)));
    return named ?? open.find((j) => !jobKeys(j.url).length) ?? (open.length === 1 ? open[0] : null);
  };

  const words = (s) => new Set(norm(s).split(" ").filter((w) => w.length > 2));

  /**
   * Guess which TrackJob job the current tab is an application for:
   * same posting URL/LinkedIn id first, then the company name in the URL or page
   * title (ATS URLs carry it: boards.greenhouse.io/acme, jobs.lever.co/acme),
   * tie-broken by job-title overlap with the page title.
   */
  const matchJob = (jobs, tabUrl, tabTitle) => {
    if (!jobs?.length || !tabUrl) return null;
    const liId = linkedinJobId(tabUrl);
    if (liId) {
      const hit = jobs.find((j) => linkedinJobId(j.url) === liId);
      if (hit) return hit;
    }
    const key = urlKey(tabUrl);
    if (key) {
      const hit = sameForm(jobs.filter((j) => urlKey(j.url) === key), tabUrl);
      if (hit) return hit;
    }
    let haystackUrl = "";
    try {
      const u = new URL(tabUrl);
      haystackUrl = (u.hostname + u.pathname).toLowerCase().replace(/[^a-z0-9]/g, "");
    } catch {
      return null;
    }
    const haystackTitle = norm(tabTitle).replace(/\s+/g, "");
    const titleWords = words(tabTitle);
    const scored = jobs
      .map((job, order) => {
        const s = slug(job.company);
        if (s.length < 3 || !(haystackUrl.includes(s) || haystackTitle.includes(s))) return null;
        let overlap = 0;
        for (const w of words(job.title)) if (titleWords.has(w)) overlap++;
        return { job, rank: overlap * 10 + (job.cvPdf ? 2 : 0) + (job.stage === "ready" ? 1 : 0), order };
      })
      .filter(Boolean)
      .sort((a, b) => b.rank - a.rank || a.order - b.order);
    return scored[0]?.job ?? null;
  };

  globalThis.TrackJobMatch = { norm, cleanLabel, humanizeName, autocompleteLabel, isPlaceholderOption, pickOption, numberText, fileKind, matchJob, linkedinJobId };
})();
