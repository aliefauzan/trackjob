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
  select.replaceChildren(new Option("No job: don't attach PDFs", ""));
  for (const job of jobs) {
    const pdf = job.cvPdf ? " · CV ready" : "";
    select.append(new Option(`${job.company} · ${job.title}${pdf}`, String(job.id)));
  }
  select.value = matched ? String(matched.id) : "";
  updateHints(matched);
}

function updateHints(matchedJob) {
  const job = selectedJob();
  const hint = !job
    ? "No TrackJob job picked. Fields still fill from your profile and Answer Bank."
    : job.cvPdf
      ? `${job === matchedJob ? "Matched this page. " : ""}Tailored CV${job.coverLetterPdf ? " and cover letter" : ""} will be attached.`
      : "This job has no tailored CV yet. Generate one in TrackJob or upload yours manually.";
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
  if (result.noForm) return line("No form fields found on this page. Open the application form first (click Apply), then try again.", "muted");
  line(`✓ Filled ${result.filled} field${result.filled === 1 ? "" : "s"}`, "ok");
  for (const f of result.files) line(`✓ ${f}`, "ok");
  if (result.needsYou.length) {
    line(`● ${result.needsYou.length} need${result.needsYou.length === 1 ? "s" : ""} you (orange on the page):`, "warn");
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
    setStatus(ctx?.error ?? "TrackJob didn't answer.", "error");
    const open = document.createElement("a");
    open.href = ctx?.code === "login" ? base : "#";
    open.textContent = ctx?.code === "login" ? "Open TrackJob and log in →" : "Check the TrackJob URL in Settings →";
    open.target = "_blank";
    if (ctx?.code !== "login") open.onclick = (e) => (e.preventDefault(), chrome.runtime.openOptionsPage());
    $("status").after(open);
    return;
  }
  jobs = ctx.jobs ?? [];
  setStatus(ctx.applicant?.fullName ? `Filling as ${ctx.applicant.fullName}` : "Connected. Add your details in TrackJob → Profile.");
  $("main").hidden = false;
  renderJobs(matchJob(jobs, tab?.url, tab?.title));
}

$("job").addEventListener("change", () => updateHints(null));

$("fill").addEventListener("click", async () => {
  const button = $("fill");
  button.disabled = true;
  button.textContent = "Filling…";
  const result = await send({ type: "fill", tabId: tab.id, job: selectedJob() }).catch((err) => ({ error: err.message }));
  button.disabled = false;
  button.textContent = "Fill again";
  renderResult(result ?? { error: "No response." });
  updateHints(null);
});

$("applied").addEventListener("click", async () => {
  const job = selectedJob();
  if (!job) return;
  const res = await send({ type: "applied", jobId: job.id });
  if (res?.error) return setStatus(res.error, "error");
  job.stage = res.stage;
  $("actions").hidden = true;
  setStatus(`Marked "${job.title}" as Applied in TrackJob.`, "ok");
});

$("settings").addEventListener("click", (e) => {
  e.preventDefault();
  chrome.runtime.openOptionsPage();
});

init();
