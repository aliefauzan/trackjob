import "./lib/match.js";

const { matchJob } = globalThis.TrackJobMatch;
const $ = (id) => document.getElementById(id);
const PRE_APPLY = new Set(["new", "shortlisted", "ready"]);

const send = (message) => chrome.runtime.sendMessage(message);

let tab;
let jobs = [];
let base = "";

function selectedJob() {
  return jobs.find((j) => String(j.id) === $("job").value) ?? null;
}

function setStatus(text, kind = "muted") {
  $("status").textContent = text;
  $("status").className = kind;
  $("status").hidden = !text;
}

function renderJobs(matched) {
  const select = $("job");
  select.replaceChildren(new Option("Tanpa loker, PDF nggak dilampirin", ""));
  for (const job of jobs) {
    const pdf = job.cvPdf ? " · CV siap" : "";
    select.append(new Option(`${job.company} · ${job.title}${pdf}`, String(job.id)));
  }
  select.value = matched ? String(matched.id) : "";
  updateHints(matched);
}

function updateHints(matchedJob) {
  const job = selectedJob();
  const hint = !job
    ? "Belum pilih loker. Kolomnya tetap diisi dari Data diri dan Jawaban form."
    : job.cvPdf
      ? `${job === matchedJob ? "Cocok sama halaman ini. " : ""}CV${job.coverLetterPdf ? " dan surat lamaran" : ""} bakal dilampirin.`
      : "Loker ini belum punya PDF CV di TrackJob. Upload CV lo sendiri di formnya.";
  $("match").textContent = hint;
  $("actions").hidden = !(job && PRE_APPLY.has(job.stage) && !$("result").hidden);
}

function renderResult(result) {
  const box = $("result");
  box.hidden = false;
  box.replaceChildren();
  const line = (text, cls) => {
    const p = document.createElement("p");
    p.textContent = text;
    if (cls) p.className = cls;
    box.append(p);
  };
  if (result.error) return line(result.error, "error");
  if (result.noForm) return line("Nggak ada form di halaman ini. Buka form lamarannya dulu, lalu coba lagi.", "muted");
  line(`✓ ${result.filled} kolom keisi`, "ok");
  for (const f of result.files) line(`✓ ${f}`, "ok");
  if (result.needsYou.length) {
    line(`● ${result.needsYou.length} butuh lo (yang oranye di halaman):`, "warn");
    const ul = document.createElement("ul");
    for (const q of result.needsYou.slice(0, 12)) {
      const li = document.createElement("li");
      li.textContent = q;
      ul.append(li);
    }
    box.append(ul);
  }
  if (result.addedToBank) {
    $("bank").href = `${base}/answers`;
    $("bank").hidden = false;
  }
}

async function init() {
  [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  ({ baseUrl: base } = await send({ type: "baseUrl" }));
  const ctx = await send({ type: "context" });
  if (!ctx || ctx.error) {
    setStatus(ctx?.error ?? "TrackJob nggak jawab.", "error");
    const open = document.createElement("a");
    open.href = ctx?.code === "login" ? base : "#";
    open.textContent = ctx?.code === "login" ? "Buka TrackJob dan masuk →" : "Cek alamat TrackJob di Setelan →";
    open.target = "_blank";
    if (ctx?.code !== "login") open.onclick = (e) => (e.preventDefault(), chrome.runtime.openOptionsPage());
    $("status").after(open);
    return;
  }
  jobs = ctx.jobs ?? [];
  setStatus(ctx.applicant?.fullName ? `Diisi sebagai ${ctx.applicant.fullName}` : "Tersambung. Isi dulu Data diri lo di TrackJob.");
  $("main").hidden = false;
  renderJobs(matchJob(jobs, tab?.url, tab?.title));
}

$("job").addEventListener("change", () => updateHints(null));

$("fill").addEventListener("click", async () => {
  const button = $("fill");
  button.disabled = true;
  button.textContent = "Lagi ngisi…";
  const result = await send({ type: "fill", tabId: tab.id, job: selectedJob() }).catch((err) => ({ error: err.message }));
  button.disabled = false;
  button.textContent = "Isi lagi";
  renderResult(result ?? { error: "Nggak ada jawaban." });
  updateHints(null);
});

$("applied").addEventListener("click", async () => {
  const job = selectedJob();
  if (!job) return;
  const res = await send({ type: "applied", jobId: job.id });
  if (res?.error) return setStatus(res.error, "error");
  job.stage = res.stage;
  $("actions").hidden = true;
  setStatus(`"${job.title}" dicatat terkirim di TrackJob.`, "ok");
});

$("settings").addEventListener("click", (e) => {
  e.preventDefault();
  chrome.runtime.openOptionsPage();
});

init();
