/**
 * Injected on demand (popup button or Alt+Shift+F) into every frame of the
 * active tab, after lib/match.js. Finds the empty fields of an application
 * form, asks TrackJob (via the service worker) for answers, fills them,
 * attaches the tailored CV / cover letter PDFs, and highlights what still
 * needs you. It never clicks Submit and never overwrites what you typed.
 */
(() => {
  if (globalThis.__trackjobFill) return;
  const M = globalThis.TrackJobMatch;

  const FILLED = "#16a34a";
  const NEEDS_YOU = "#f59e0b";
  const CONTROL = "input, select, textarea, button, option";

  const send = (message) =>
    new Promise((resolve) => {
      chrome.runtime.sendMessage(message, (response) => {
        resolve(chrome.runtime.lastError ? { error: chrome.runtime.lastError.message } : response);
      });
    });

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // -------------------------------------------------------------------------
  // Reading the form
  // -------------------------------------------------------------------------

  /** Visible text of a node without the option lists / values of controls inside it. */
  function textOf(node) {
    if (!node) return "";
    const clone = node.cloneNode(true);
    clone.querySelectorAll(`${CONTROL}, script, style, [aria-hidden=true]`).forEach((n) => n.remove());
    return M.cleanLabel(clone.textContent);
  }

  function isVisible(el) {
    if (el.disabled || el.readOnly) return false;
    const style = getComputedStyle(el);
    if (style.visibility === "hidden" || style.display === "none") return false;
    return el.getClientRects().length > 0;
  }

  function byIds(ids) {
    return String(ids ?? "")
      .split(/\s+/)
      .map((id) => id && document.getElementById(id))
      .filter(Boolean)
      .map(textOf)
      .filter(Boolean)
      .join(" ");
  }

  /** Nearest ancestor (≤ 5 up) that holds exactly this one question, and its label-ish text. */
  function containerLabel(el, groupName) {
    let node = el.parentElement;
    for (let depth = 0; node && depth < 5; depth++, node = node.parentElement) {
      const controls = [...node.querySelectorAll("input:not([type=hidden]), select, textarea")].filter(
        (c) => !groupName || c.name !== groupName,
      );
      const others = groupName ? controls.length : controls.length - 1;
      if (others > 0) return "";
      const labelish = node.querySelector(
        "label, legend, [class*=label i], [class*=question i], [class*=title i], [id*=label i], h3, h4, p",
      );
      const text = labelish && !labelish.contains(el) ? textOf(labelish) : "";
      if (text) return text;
    }
    return "";
  }

  function questionFor(el) {
    const auto = M.autocompleteLabel(el.getAttribute("autocomplete"));
    const label =
      byIds(el.getAttribute("aria-labelledby")) ||
      [...(el.labels ?? [])].map(textOf).find(Boolean) ||
      M.cleanLabel(el.getAttribute("aria-label")) ||
      containerLabel(el) ||
      M.cleanLabel(el.getAttribute("placeholder")) ||
      M.humanizeName(el.name || el.id);
    // A real label beats autocomplete ("Preferred first name" vs given-name), but autocomplete beats guessing.
    return label && (el.labels?.length || el.getAttribute("aria-labelledby") || el.getAttribute("aria-label")) ? label : auto || label;
  }

  function groupQuestion(radio) {
    const group = radio.closest("fieldset, [role=radiogroup], [role=group]");
    if (group) {
      const text =
        byIds(group.getAttribute("aria-labelledby")) ||
        M.cleanLabel(group.getAttribute("aria-label")) ||
        textOf(group.querySelector("legend"));
      if (text) return text;
    }
    return containerLabel(radio, radio.name);
  }

  function optionLabel(input) {
    return [...(input.labels ?? [])].map(textOf).find(Boolean) || M.cleanLabel(input.getAttribute("aria-label")) || input.value;
  }

  /** Every empty, visible, fillable field in this frame. */
  function scan() {
    const fields = [];
    const seenGroups = new Set();
    for (const el of document.querySelectorAll("input, select, textarea")) {
      const type = (el.getAttribute("type") || "text").toLowerCase();
      if (el.tagName === "INPUT" && type === "file") continue;
      if (el.tagName === "INPUT" && !["text", "email", "tel", "url", "number", "radio"].includes(type)) continue;
      if (el.closest("[data-trackjob-ui]")) continue;

      if (type === "radio" && el.tagName === "INPUT") {
        if (!el.name || seenGroups.has(el.name)) continue;
        seenGroups.add(el.name);
        const radios = [...document.querySelectorAll(`input[type=radio][name="${CSS.escape(el.name)}"]`)];
        if (radios.some((r) => r.checked) || !radios.some(isVisibleRadio)) continue;
        const question = groupQuestion(el);
        if (question) fields.push({ kind: "radio", el, radios, question });
        continue;
      }

      if (!isVisible(el)) continue;
      if (el.tagName === "SELECT") {
        const first = el.options[0]?.text ?? "";
        if (el.selectedIndex > 0 || (el.selectedIndex === 0 && !M.isPlaceholderOption(first))) continue;
      } else if (el.value.trim()) continue;

      const question = questionFor(el);
      if (!question || /captcha|password|search/i.test(question)) continue;
      const kind = el.tagName === "SELECT" ? "select" : el.getAttribute("role") === "combobox" ? "combobox" : "text";
      fields.push({ kind, el, question });
    }
    return fields;
  }

  // Custom radio UIs hide the <input> and style its label instead.
  function isVisibleRadio(radio) {
    if (isVisible(radio)) return true;
    return [...(radio.labels ?? [])].some((l) => l.getClientRects().length > 0);
  }

  // -------------------------------------------------------------------------
  // Writing the form (React/Vue-controlled inputs need the native setter + events)
  // -------------------------------------------------------------------------

  function setValue(el, value) {
    const proto = Object.getPrototypeOf(el);
    const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
    if (setter) setter.call(el, value);
    else el.value = value;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function mark(el, color, title) {
    if (!el) return;
    if (!el.dataset.trackjobOutline) el.dataset.trackjobOutline = el.style.outline || "none";
    el.style.outline = `2px solid ${color}`;
    el.style.outlineOffset = "2px";
    if (title) el.title = title;
    const clear = () => {
      el.style.outline = el.dataset.trackjobOutline === "none" ? "" : el.dataset.trackjobOutline;
      delete el.dataset.trackjobOutline;
    };
    el.addEventListener("input", clear, { once: true });
    el.addEventListener("change", clear, { once: true });
  }

  function fillText(field, answer) {
    const { el } = field;
    const numeric = el.type === "number" || el.inputMode === "numeric";
    const value = numeric ? (String(answer).match(/\d+(\.\d+)?/)?.[0] ?? "") : String(answer);
    if (!value) return false;
    el.focus();
    setValue(el, value);
    el.blur();
    return true;
  }

  function fillSelect(field, answer) {
    const options = [...field.el.options];
    const i = M.pickOption(options.map((o) => o.text), answer);
    if (i < 0) return false;
    setValue(field.el, options[i].value);
    return true;
  }

  function fillRadio(field, answer) {
    const i = M.pickOption(field.radios.map(optionLabel), answer);
    if (i < 0) return false;
    const radio = field.radios[i];
    (radio.labels?.[0] ?? radio).click();
    if (!radio.checked) {
      radio.checked = true;
      radio.dispatchEvent(new Event("change", { bubbles: true }));
    }
    return true;
  }

  /** Typeahead: type the answer, then click the matching suggestion. Cleared again if nothing matches. */
  async function fillCombobox(field, answer) {
    const { el } = field;
    el.focus();
    setValue(el, String(answer));
    el.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    for (let attempt = 0; attempt < 6; attempt++) {
      await sleep(250);
      const listId = el.getAttribute("aria-controls") || el.getAttribute("aria-owns");
      const scope = (listId && document.getElementById(listId)) || document;
      const options = [...scope.querySelectorAll("[role=option]")].filter((o) => o.getClientRects().length);
      if (!options.length) continue;
      const i = M.pickOption(options.map((o) => o.textContent), answer);
      const pick = options[i >= 0 ? i : 0];
      if (i < 0 && options.length > 1) break;
      pick.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
      pick.click();
      return true;
    }
    setValue(el, "");
    el.blur();
    return false;
  }

  // -------------------------------------------------------------------------
  // Files
  // -------------------------------------------------------------------------

  function fileInputs() {
    return [...document.querySelectorAll("input[type=file]")].filter((el) => !el.disabled && !el.files?.length);
  }

  async function attachFiles(job, summary) {
    const inputs = fileInputs();
    if (!inputs.length) return;
    for (const input of inputs) {
      const text = [questionFor(input), input.name, input.id, input.getAttribute("aria-label"), containerLabel(input)].join(" ");
      const kind = M.fileKind(text, inputs.length === 1);
      if (!kind) continue;
      const url = kind === "cv" ? job?.cvPdf : job?.coverLetterPdf;
      const label = kind === "cv" ? "CV" : "Cover letter";
      const visibleTarget = isVisible(input) ? input : input.closest("label, div") ?? input;
      const needsYou = (question) => {
        summary.needsYou.push({ question, el: visibleTarget });
        mark(visibleTarget, NEEDS_YOU, question);
      };
      if (!url) {
        needsYou(`${label} upload (no tailored PDF in TrackJob for this job)`);
        continue;
      }
      const res = await send({ type: "file", url });
      if (!res || res.error) {
        needsYou(`${label} upload failed: ${res?.error ?? "no response"}`);
        continue;
      }
      const bytes = Uint8Array.from(atob(res.base64), (c) => c.charCodeAt(0));
      const transfer = new DataTransfer();
      transfer.items.add(new File([bytes], res.name, { type: "application/pdf" }));
      input.files = transfer.files;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
      summary.files.push(`${label}: ${res.name}`);
      mark(visibleTarget, FILLED, `TrackJob attached ${res.name}`);
    }
  }

  // -------------------------------------------------------------------------
  // On-page summary panel (shadow DOM so the site's CSS can't touch it)
  // -------------------------------------------------------------------------

  // -------------------------------------------------------------------------
  // Learning: what you type into an orange field is saved back to TrackJob
  // -------------------------------------------------------------------------

  let panel = null;
  let currentJob = null;
  const watched = new Set();
  const lastSent = new Map();
  const pending = new Map();
  let flushTimer = null;
  const savedTo = { profile: new Set(), bank: new Set() };

  function readField(field) {
    if (field.kind === "radio") {
      const checked = field.radios.find((r) => r.checked);
      return checked ? optionLabel(checked) : "";
    }
    if (field.kind === "select") {
      const option = field.el.options[field.el.selectedIndex];
      return option && !(field.el.selectedIndex === 0 && M.isPlaceholderOption(option.text)) ? option.text.trim() : "";
    }
    return field.el.value.trim();
  }

  function watch(field) {
    if (watched.has(field.question)) return;
    watched.add(field.question);
    const onChange = () => {
      const value = readField(field);
      if (!value || value === lastSent.get(field.question)) return;
      pending.set(field.question, value);
      clearTimeout(flushTimer);
      flushTimer = setTimeout(flush, 1000);
    };
    const targets = field.kind === "radio" ? field.radios : [field.el];
    for (const t of targets) {
      t.addEventListener("change", onChange);
      t.addEventListener("focusout", onChange);
    }
  }

  async function flush() {
    clearTimeout(flushTimer);
    if (!pending.size) return;
    const items = [...pending].map(([question, answer]) => ({ question, answer, previous: lastSent.get(question) }));
    pending.clear();
    for (const item of items) lastSent.set(item.question, item.answer);
    const res = await send({ type: "learn", items, company: currentJob?.company ?? "" });
    if (!res || res.error) {
      // Put them back so the next change or leaving the page retries.
      for (const item of items) {
        if (item.previous === undefined) lastSent.delete(item.question);
        else lastSent.set(item.question, item.previous);
        if (!pending.has(item.question)) pending.set(item.question, item.answer);
      }
      return showSaved(`Couldn't save your answers to TrackJob: ${res?.error ?? "no response"}`);
    }
    for (const q of res.profile ?? []) savedTo.profile.add(q);
    for (const q of res.bank ?? []) savedTo.bank.add(q);
    const parts = [];
    if (savedTo.profile.size) parts.push(`${savedTo.profile.size} to Profile`);
    if (savedTo.bank.size) parts.push(`${savedTo.bank.size} to Answer Bank`);
    if (parts.length) showSaved(`✓ Saved your answers to TrackJob: ${parts.join(", ")}. Next time they fill themselves.`);
  }

  // Leaving the page or submitting: send whatever is still waiting.
  addEventListener("pagehide", () => flush());
  document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && flush());
  document.addEventListener("submit", () => flush(), true);

  function showPanel(summary) {
    document.querySelector("[data-trackjob-ui]")?.remove();
    const host = document.createElement("div");
    host.setAttribute("data-trackjob-ui", "");
    host.style.cssText = "position:fixed;right:16px;bottom:16px;z-index:2147483647;";
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = `
      <style>
        .card{font:13px/1.45 system-ui,-apple-system,sans-serif;color:#0f172a;background:#fff;border:1px solid #e2e8f0;
          border-radius:12px;box-shadow:0 10px 30px rgba(15,23,42,.18);width:320px;max-height:60vh;overflow:auto;padding:12px 14px}
        .head{display:flex;justify-content:space-between;align-items:center;font-weight:600;margin-bottom:6px}
        button{all:unset;cursor:pointer;color:#64748b;font-size:16px;padding:0 4px}
        .row{margin:2px 0}.ok{color:${FILLED}}.warn{color:#b45309}
        ul{margin:4px 0 8px;padding-left:18px}li{cursor:pointer;margin:2px 0}li:hover{text-decoration:underline}
        .note{color:#475569;font-size:12px;border-top:1px solid #f1f5f9;padding-top:6px;margin-top:6px}
        @media (prefers-color-scheme: dark){.card{background:#0f172a;color:#e2e8f0;border-color:#334155}.note{color:#94a3b8;border-color:#1e293b}}
      </style>
      <div class="card" role="status">
        <div class="head"><span>TrackJob Autofill</span><button title="Close" aria-label="Close">×</button></div>
        <div class="row ok"></div>
        <div class="files"></div>
        <div class="needs"></div>
        <div class="row ok saved" hidden></div>
        <div class="note">Fill the orange fields and TrackJob remembers your answers. Review everything, then click Submit yourself. TrackJob never submits.</div>
      </div>`;
    root.querySelector("button").onclick = () => host.remove();
    root.querySelector(".ok").textContent = `✓ Filled ${summary.filled} field${summary.filled === 1 ? "" : "s"}`;
    const files = root.querySelector(".files");
    for (const f of summary.files) {
      const div = document.createElement("div");
      div.className = "row ok";
      div.textContent = `✓ ${f}`;
      files.append(div);
    }
    if (summary.needsYou.length) {
      const needs = root.querySelector(".needs");
      const title = document.createElement("div");
      title.className = "row warn";
      title.textContent = `● ${summary.needsYou.length} need${summary.needsYou.length === 1 ? "s" : ""} you (orange outline):`;
      const list = document.createElement("ul");
      for (const item of summary.needsYou) {
        const li = document.createElement("li");
        li.textContent = item.question;
        li.onclick = () => {
          item.el?.scrollIntoView({ block: "center", behavior: "smooth" });
          item.el?.focus?.();
        };
        list.append(li);
      }
      needs.append(title, list);
      if (summary.addedToBank) {
        const note = document.createElement("div");
        note.className = "note";
        note.textContent = `${summary.addedToBank} new question${summary.addedToBank === 1 ? "" : "s"} saved to your TrackJob Answer Bank. Answer once, and next time it fills itself.`;
        needs.append(note);
      }
    }
    document.documentElement.append(host);
    panel = root;
  }

  function showSaved(text) {
    const line = panel?.querySelector(".saved");
    if (!line) return;
    line.textContent = text;
    line.hidden = false;
  }

  // -------------------------------------------------------------------------
  // Entry point (called by the service worker through chrome.scripting)
  // -------------------------------------------------------------------------

  globalThis.__trackjobFill = async (job) => {
    currentJob = job;
    const fields = scan();
    const hasFiles = fileInputs().length > 0;
    if (!fields.length && !hasFiles) return { frame: location.href, filled: 0, needsYou: [], files: [], empty: true };

    const summary = { filled: 0, needsYou: [], files: [], addedToBank: 0 };
    if (fields.length) {
      const questions = [...new Set(fields.map((f) => f.question))];
      const res = await send({ type: "answers", questions });
      if (!res || res.error) return { frame: location.href, error: res?.error ?? "No response from TrackJob.", filled: 0, needsYou: [], files: [] };
      summary.addedToBank = res.addedToBank ?? 0;

      for (const field of fields) {
        const answer = res.answers?.[field.question];
        let ok = false;
        if (answer) {
          if (field.kind === "select") ok = fillSelect(field, answer);
          else if (field.kind === "radio") ok = fillRadio(field, answer);
          else if (field.kind === "combobox") ok = await fillCombobox(field, answer);
          else ok = fillText(field, answer);
        }
        const target = field.kind === "radio" ? field.el.closest("fieldset, [role=radiogroup], [role=group]") ?? field.radios[0] : field.el;
        if (ok) {
          summary.filled++;
          mark(target, FILLED, "Filled by TrackJob. Check it.");
        } else {
          summary.needsYou.push({ question: field.question, el: target });
          watch(field);
          mark(target, NEEDS_YOU, answer ? `TrackJob's answer "${answer}" didn't match an option` : "Not in your TrackJob Answer Bank yet");
        }
      }
    }
    await attachFiles(job, summary);
    if (summary.filled || summary.needsYou.length || summary.files.length) showPanel(summary);
    return {
      frame: location.href,
      filled: summary.filled,
      needsYou: summary.needsYou.map((n) => n.question),
      files: summary.files,
      addedToBank: summary.addedToBank,
    };
  };
})();
