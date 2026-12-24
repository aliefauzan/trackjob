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
    return setStatus("Isi alamat lengkap, misalnya http://127.0.0.1:3000 atau https://tj.example.com", "error");
  }
  // The extension needs host access to send your TrackJob session cookie with its requests.
  const granted = await chrome.permissions.request({ origins: [`${origin}/*`] });
  if (!granted) return setStatus("Izinnya ditolak, jadi extension nggak bisa nyambung ke TrackJob itu.", "error");
  await chrome.storage.sync.set({ baseUrl: origin });
  $("url").value = origin;
  setStatus("Lagi dites…");
  const ctx = await chrome.runtime.sendMessage({ type: "context" });
  if (ctx?.error) return setStatus(ctx.error, "error");
  setStatus(`Tersambung${ctx.applicant?.fullName ? ` sebagai ${ctx.applicant.fullName}` : ""}. ${ctx.jobs.length} loker bisa dipilih.`, "ok");
});

$("all").addEventListener("change", async (e) => {
  const ok = e.target.checked ? await chrome.permissions.request(ALL_SITES) : await chrome.permissions.remove(ALL_SITES);
  if (!ok) e.target.checked = !e.target.checked;
});

load();
