import "./lib/match.js";

const { matchJob } = globalThis.TrackJobMatch;
/** Where `pnpm launch` opens TrackJob. Another address goes in the settings of the extension. */
const DEFAULT_BASE_URL = "http://127.0.0.1:3000";

class ApiError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}

async function baseUrl() {
  const { baseUrl } = await chrome.storage.sync.get("baseUrl");
  return (baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, "");
}

/**
 * Calls TrackJob with your normal browser session (same cookie as the
 * dashboard). A redirect means the session is gone: TrackJob or Cloudflare
 * Access is sending us to a login page.
 */
async function api(path, init = {}) {
  const base = await baseUrl();
  let res;
  try {
    res = await fetch(base + path, {
      ...init,
      credentials: "include",
      redirect: "manual",
      headers: { "x-trackjob-extension": "1", ...(init.body ? { "content-type": "application/json" } : {}), ...init.headers },
    });
  } catch {
    throw new ApiError(`TrackJob nggak jawab di ${base}. Sudah jalan? Kalau alamatnya lain, ganti di Setelan.`, "unreachable");
  }
  if (res.type === "opaqueredirect" || res.status === 401) throw new ApiError("Masuk ke TrackJob di browser ini dulu.", "login");
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new ApiError(body.error || `TrackJob jawab error ${res.status}.`, "http");
  }
  return res;
}

async function getContext() {
  const res = await api("/api/extension");
  return res.json();
}

async function fetchPdf(href) {
  const res = await api(href);
  const buf = new Uint8Array(await res.arrayBuffer());
  let binary = "";
  for (let i = 0; i < buf.length; i += 0x8000) binary += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  const name = decodeURIComponent(href.match(/name=([^&]+)/)?.[1] ?? "document.pdf").split("/").pop();
  return { name, base64: btoa(binary) };
}

/** Inject into every frame we're allowed into (ATS forms often live in an iframe), then fill. */
async function fillTab(tabId, job) {
  const inject = (target) =>
    chrome.scripting.executeScript({ target, files: ["lib/match.js", "content.js"] }).then(() =>
      chrome.scripting.executeScript({ target, func: (j) => globalThis.__trackjobFill(j), args: [job] }),
    );
  let results;
  try {
    results = await inject({ tabId, allFrames: true });
  } catch {
    results = await inject({ tabId });
  }
  const frames = results.map((r) => r.result).filter((r) => r && !r.empty);
  const error = frames.find((f) => f.error)?.error;
  return {
    error: error ?? null,
    filled: frames.reduce((n, f) => n + (f.filled || 0), 0),
    needsYou: frames.flatMap((f) => f.needsYou || []),
    files: frames.flatMap((f) => f.files || []),
    addedToBank: frames.reduce((n, f) => n + (f.addedToBank || 0), 0),
    noForm: frames.length === 0,
  };
}

async function setBadge(tabId, result) {
  const text = result.error ? "!" : result.noForm ? "" : String(result.filled);
  await chrome.action.setBadgeBackgroundColor({ tabId, color: result.error || result.needsYou.length ? "#f59e0b" : "#16a34a" });
  await chrome.action.setBadgeText({ tabId, text });
}

const handlers = {
  context: () => getContext(),
  async fill({ tabId, job }) {
    const result = await fillTab(tabId, job);
    await setBadge(tabId, result);
    return result;
  },
  async answers({ questions }) {
    const res = await api("/api/extension/answers", { method: "POST", body: JSON.stringify({ questions }) });
    return res.json();
  },
  file: ({ url }) => fetchPdf(url),
  async learn({ items, company }) {
    const res = await api("/api/extension/learn", { method: "POST", body: JSON.stringify({ items, company }) });
    return res.json();
  },
  async applied({ jobId }) {
    const res = await api("/api/extension/applied", { method: "POST", body: JSON.stringify({ jobId }) });
    return res.json();
  },
  baseUrl: async () => ({ baseUrl: await baseUrl() }),
};

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const handler = handlers[message?.type];
  // Only our own pages and our own injected content script talk to us.
  if (!handler || sender.id !== chrome.runtime.id) return false;
  Promise.resolve(handler(message))
    .then(sendResponse)
    .catch((err) => sendResponse({ error: err.message, code: err.code }));
  return true;
});

// Alt+Shift+F: fill with the job that matches the current tab (no popup needed).
chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command !== "fill-form" || !tab?.id) return;
  let job = null;
  try {
    const { jobs } = await getContext();
    job = matchJob(jobs, tab.url, tab.title);
  } catch (err) {
    await setBadge(tab.id, { error: err.message, needsYou: [] });
    return;
  }
  const result = await fillTab(tab.id, job).catch((err) => ({ error: err.message, needsYou: [] }));
  await setBadge(tab.id, result);
});
