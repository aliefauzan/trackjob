"use client";

import { Loader2, Plus, Trash2 } from "lucide-react";
import { useState, useTransition, type ReactNode } from "react";
import { saveConfig } from "@/app/actions";
import type { AutomationConfig, ConfigKey, LlmConfig, SearchConfig } from "@/lib/config";

type Props = { search: SearchConfig; automation: AutomationConfig; llm: LlmConfig };

export function SettingsForm(props: Props) {
  const [search, setSearch] = useState(props.search);
  const [automation, setAutomation] = useState(props.automation);
  const [llm, setLlm] = useState(props.llm);

  return (
    <div className="space-y-6">
      <Section title="Job search" subtitle="What to scrape from LinkedIn." configKey="search" value={search}>
        <div>
          <div className="label">Search queries</div>
          <div className="space-y-2">
            {search.queries.map((q, i) => (
              <div key={i} className="flex items-center gap-2">
                <input type="checkbox" checked={q.enabled} onChange={(e) => setSearch({ ...search, queries: search.queries.map((x, j) => (j === i ? { ...x, enabled: e.target.checked } : x)) })} />
                <input className="input" placeholder="Keywords, e.g. Frontend Developer" value={q.keywords} onChange={(e) => setSearch({ ...search, queries: search.queries.map((x, j) => (j === i ? { ...x, keywords: e.target.value } : x)) })} />
                <input className="input w-56" placeholder="Location" value={q.location} onChange={(e) => setSearch({ ...search, queries: search.queries.map((x, j) => (j === i ? { ...x, location: e.target.value } : x)) })} />
                <button className="btn btn-ghost btn-sm" onClick={() => setSearch({ ...search, queries: search.queries.filter((_, j) => j !== i) })}>
                  <Trash2 className="size-3.5" />
                </button>
              </div>
            ))}
            <button className="btn btn-sm" onClick={() => setSearch({ ...search, queries: [...search.queries, { keywords: "", location: "Indonesia", enabled: true }] })}>
              <Plus className="size-3" /> Add query
            </button>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label className="label">Posted within</label>
            <select className="input" value={search.postedWithin} onChange={(e) => setSearch({ ...search, postedWithin: e.target.value as SearchConfig["postedWithin"] })}>
              <option value="day">Past 24 hours</option>
              <option value="week">Past week</option>
              <option value="month">Past month</option>
              <option value="any">Any time</option>
            </select>
          </div>
          <div>
            <label className="label">Pages per query (10 jobs each)</label>
            <input type="number" min={1} max={10} className="input" value={search.maxPagesPerQuery} onChange={(e) => setSearch({ ...search, maxPagesPerQuery: Number(e.target.value) })} />
          </div>
          <label className="mt-5 flex items-center gap-2 text-sm">
            <input type="checkbox" checked={search.easyApplyOnly} onChange={(e) => setSearch({ ...search, easyApplyOnly: e.target.checked })} /> Easy Apply only
          </label>
        </div>

        <Checks
          label="Workplace"
          options={[["onsite", "On-site"], ["remote", "Remote"], ["hybrid", "Hybrid"]]}
          value={search.workplace}
          onChange={(v) => setSearch({ ...search, workplace: v as SearchConfig["workplace"] })}
        />
        <Checks
          label="Experience level"
          options={[["internship", "Internship"], ["entry", "Entry"], ["associate", "Associate"], ["mid_senior", "Mid-Senior"], ["director", "Director"], ["executive", "Executive"]]}
          value={search.experienceLevels}
          onChange={(v) => setSearch({ ...search, experienceLevels: v as SearchConfig["experienceLevels"] })}
        />
        <Checks
          label="Job type"
          options={[["full_time", "Full-time"], ["part_time", "Part-time"], ["contract", "Contract"], ["temporary", "Temporary"], ["internship", "Internship"]]}
          value={search.jobTypes}
          onChange={(v) => setSearch({ ...search, jobTypes: v as SearchConfig["jobTypes"] })}
        />

        <div className="grid gap-4 sm:grid-cols-2">
          <ListInput label="Skip if title contains" hint="e.g. Senior, Lead, Manager, Intern" value={search.excludeTitleKeywords} onChange={(v) => setSearch({ ...search, excludeTitleKeywords: v })} />
          <ListInput label="Skip these companies" value={search.excludeCompanies} onChange={(v) => setSearch({ ...search, excludeCompanies: v })} />
          <ListInput label="Skip if description contains" hint="e.g. PHP, 10+ years" value={search.excludeDescriptionKeywords} onChange={(v) => setSearch({ ...search, excludeDescriptionKeywords: v })} />
          <ListInput label="Require at least one of" hint="Leave empty to accept all" value={search.requireAnyKeywords} onChange={(v) => setSearch({ ...search, requireAnyKeywords: v })} />
        </div>
      </Section>

      <div id="automation" />
      <Section title="Automation" subtitle="When the pipeline runs and how far it goes on its own. Submitting is always yours." configKey="automation" value={automation}>
        <div className="flex flex-wrap items-end gap-6">
          <label className="flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" checked={automation.enabled} onChange={(e) => setAutomation({ ...automation, enabled: e.target.checked })} /> Run pipeline on a schedule
          </label>
          <div>
            <label className="label">Schedule (cron)</label>
            <input className="input w-48 font-mono" value={automation.cron} onChange={(e) => setAutomation({ ...automation, cron: e.target.value })} />
          </div>
          <div className="text-xs text-zinc-500">
            <code>0 8,13,19 * * *</code> = 08:00, 13:00, 19:00 daily · <code>0 */4 * * *</code> = every 4h
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Num label="Shortlist when score ≥" value={automation.shortlistMinScore} onChange={(v) => setAutomation({ ...automation, shortlistMinScore: v })} />
          <Num label="Auto-tailor when score ≥" value={automation.autoTailorMinScore} onChange={(v) => setAutomation({ ...automation, autoTailorMinScore: v })} />
          <Num label="Max auto-tailors per run" value={automation.maxTailorPerRun} onChange={(v) => setAutomation({ ...automation, maxTailorPerRun: v })} />
          <Num label="Daily assisted-apply limit" value={automation.dailyApplyLimit} onChange={(v) => setAutomation({ ...automation, dailyApplyLimit: v })} />
          <Num label="Follow-up reminder after (days)" value={automation.followUpAfterDays} onChange={(v) => setAutomation({ ...automation, followUpAfterDays: v })} />
          <Num label="Delay between LinkedIn requests (ms)" value={automation.requestDelayMs} onChange={(v) => setAutomation({ ...automation, requestDelayMs: v })} />
        </div>
        <div className="flex flex-wrap gap-6 text-sm">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={automation.autoScore} onChange={(e) => setAutomation({ ...automation, autoScore: e.target.checked })} /> Score new jobs automatically
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={automation.autoPrepOnInterview} onChange={(e) => setAutomation({ ...automation, autoPrepOnInterview: e.target.checked })} /> Build interview prep when a job reaches an interview stage
          </label>
        </div>
      </Section>

      <Section title="AI (Claude)" subtitle="Runs through your local Claude Code CLI, so it uses your Claude subscription." configKey="llm" value={llm}>
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label className="label">Scoring model (many calls)</label>
            <input className="input" value={llm.scoringModel} onChange={(e) => setLlm({ ...llm, scoringModel: e.target.value })} />
          </div>
          <div>
            <label className="label">Writing & research model</label>
            <input className="input" value={llm.writingModel} onChange={(e) => setLlm({ ...llm, writingModel: e.target.value })} />
          </div>
          <div>
            <label className="label">Document language</label>
            <select className="input" value={llm.documentLanguage} onChange={(e) => setLlm({ ...llm, documentLanguage: e.target.value as LlmConfig["documentLanguage"] })}>
              <option value="auto">Match the job posting</option>
              <option value="en">Always English</option>
              <option value="id">Always Bahasa Indonesia</option>
            </select>
          </div>
        </div>
        <div>
          <label className="label">Standing instructions for every CV / letter / prep pack</label>
          <textarea
            className="input"
            rows={3}
            placeholder="e.g. Always mention I'm open to relocating to Singapore. Keep the CV to one page. Tone: confident but humble."
            value={llm.extraInstructions}
            onChange={(e) => setLlm({ ...llm, extraInstructions: e.target.value })}
          />
        </div>
        <div className="max-w-xs">
          <label className="label">Claude CLI path</label>
          <input className="input font-mono" value={llm.cliPath} onChange={(e) => setLlm({ ...llm, cliPath: e.target.value })} />
        </div>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-0.5" checked={llm.ignoreUserSettings} onChange={(e) => setLlm({ ...llm, ignoreUserSettings: e.target.checked })} />
          <span>
            Ignore <code>~/.claude/settings.json</code> (recommended)
            <span className="block text-xs text-zinc-500">Its env block can redirect the CLI to an API gateway/token instead of your subscription login.</span>
          </span>
        </label>
        <p className="text-xs text-zinc-500">Model aliases: haiku (fast, cheap), sonnet (balanced), opus (best writing).</p>
      </Section>
    </div>
  );
}

function Section({ title, subtitle, configKey, value, children }: { title: string; subtitle: string; configKey: ConfigKey; value: unknown; children: ReactNode }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <section className="card">
      <div className="flex items-center justify-between gap-3 border-b border-zinc-100 px-5 py-3">
        <div>
          <h2 className="h-section">{title}</h2>
          <p className="text-xs text-zinc-500">{subtitle}</p>
        </div>
        <div className="flex items-center gap-3">
          {msg && <span className={`text-xs ${msg.ok ? "text-emerald-700" : "text-red-600"}`}>{msg.text}</span>}
          <button
            className="btn btn-primary"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const res = await saveConfig(configKey, value);
                setMsg(res.ok ? { ok: true, text: "Saved" } : { ok: false, text: res.error.slice(0, 200) });
              })
            }
          >
            {pending && <Loader2 className="size-3.5 animate-spin" />} Save
          </button>
        </div>
      </div>
      <div className="space-y-5 p-5">{children}</div>
    </section>
  );
}

function Checks({ label, options, value, onChange }: { label: string; options: [string, string][]; value: string[]; onChange: (v: string[]) => void }) {
  return (
    <div>
      <div className="label">{label} <span className="font-normal text-zinc-400">(none = all)</span></div>
      <div className="flex flex-wrap gap-2">
        {options.map(([k, l]) => {
          const on = value.includes(k);
          return (
            <button key={k} type="button" onClick={() => onChange(on ? value.filter((x) => x !== k) : [...value, k])} className={`rounded-full border px-3 py-1 text-xs ${on ? "border-zinc-900 bg-zinc-900 text-white" : "border-zinc-200 bg-white text-zinc-600 hover:border-zinc-400"}`}>
              {l}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function ListInput({ label, hint, value, onChange }: { label: string; hint?: string; value: string[]; onChange: (v: string[]) => void }) {
  const [text, setText] = useState(value.join(", "));
  return (
    <div>
      <label className="label">{label}</label>
      <input
        className="input"
        placeholder={hint ?? "comma-separated"}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          onChange(e.target.value.split(",").map((s) => s.trim()).filter(Boolean));
        }}
      />
    </div>
  );
}

function Num({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <div>
      <label className="label">{label}</label>
      <input type="number" className="input" value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </div>
  );
}
