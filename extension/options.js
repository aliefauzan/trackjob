const $ = (id) => document.getElementById(id);
const ALL_SITES = { origins: ["https://*/*", "http://*/*"] };

function setStatus(text, cls = "muted") {
  $("status").textContent = text;
  $("status").className = cls;
}

async function load() {
  const { baseUrl } = await chrome.runtime.sendMessage({ type: "baseUrl" });
  $("url").value = baseUrl;
  $("all").checked = await chrome.permissions.contains(ALL_SITES);
}

$("save").addEventListener("click", async () => {
  let origin;
  try {
    origin = new URL($("url").value.trim()).origin;
  } catch {
    return setStatus("Enter a full URL, like https://tj.example.com or http://127.0.0.1:3210", "error");
  }
  // The extension needs host access to send your TrackJob session cookie with its requests.
  const granted = await chrome.permissions.request({ origins: [`${origin}/*`] });
  if (!granted) return setStatus("Permission refused, so the extension can't talk to that TrackJob.", "error");
  await chrome.storage.sync.set({ baseUrl: origin });
  $("url").value = origin;
  setStatus("Testing…");
  const ctx = await chrome.runtime.sendMessage({ type: "context" });
  if (ctx?.error) return setStatus(ctx.error, "error");
  setStatus(`Connected${ctx.applicant?.fullName ? ` as ${ctx.applicant.fullName}` : ""}. ${ctx.jobs.length} job${ctx.jobs.length === 1 ? "" : "s"} available.`, "ok");
});

$("all").addEventListener("change", async (e) => {
  const ok = e.target.checked ? await chrome.permissions.request(ALL_SITES) : await chrome.permissions.remove(ALL_SITES);
  if (!ok) e.target.checked = !e.target.checked;
});

load();
