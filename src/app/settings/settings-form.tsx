"use client";

import { Loader2, Plus, Trash2 } from "lucide-react";
import { useEffect, useState, useTransition, type ReactNode, useId } from "react";
import { AssistantPicker } from "@/components/assistant-picker";
import { useUnsaved } from "@/components/use-unsaved";
import { applyFreeSourcePreset, lookupTelegramChatId, refilterExisting, saveConfig, saveLlmConfig, scraperLogins, startScraperSignIn, testLightweightAi, testTelegram, testWritingAi } from "@/app/actions";
import {
  ATS_KINDS,
  BOARD_LABEL,
  REMOTE_BOARDS,
  SENIORITY_LABEL,
  type AutomationConfig,
  type ConfigKey,
  type LlmConfig,
  type NotifyConfig,
  type SearchConfig,
  type TailoringConfig,
} from "@/lib/config";
import type { QueryStat, SourceStat } from "@/lib/repo";

import { SECTIONS, type SectionKey } from "./sections";

type SkillOptions = { requested: { name: string; count: number }[]; common: string[] };
type Props = {
  search: SearchConfig;
  automation: AutomationConfig;
  llm: LlmConfig;
  llmApiKeyConfigured: boolean;
  tailoring: TailoringConfig;
  notify: NotifyConfig;
  skillOptions: SkillOptions;
  queryStats: QueryStat[];
  sourceStats: SourceStat[];
  initialSection?: SectionKey;
};

/** Same key the scraper writes to jobs.search_query. */
const queryKey = (q: SearchConfig["queries"][number]) => `${q.keywords} @ ${q.location}${q.remoteOnly ? " (remote)" : ""}`;

export function SettingsForm(props: Props) {
  const [search, setSearch] = useState(props.search);
  const [automation, setAutomation] = useState(props.automation);
  const [llm, setLlm] = useState(props.llm);
  const [apiKey, setApiKey] = useState("");
  const [apiKeyConfigured, setApiKeyConfigured] = useState(props.llmApiKeyConfigured);
  const [removeApiKey, setRemoveApiKey] = useState(false);
  const [tailoring, setTailoring] = useState(props.tailoring);
  const [notify, setNotify] = useState(props.notify);
  const stats = new Map(props.queryStats.map((q) => [q.query, q]));

  const saveAi = async () => {
    const result = await saveLlmConfig(llm, apiKey, removeApiKey);
    if (result.ok) {
      setApiKey("");
      setApiKeyConfigured(result.apiKeyConfigured);
      setRemoveApiKey(false);
    }
    return result;
  };

  const [active, setActive] = useState<SectionKey>(props.initialSection ?? "sources");
  const pick = (k: SectionKey) => {
    setActive(k);
    try {
      history.replaceState(null, "", `?section=${k}`);
    } catch {}
  };

  return (
    <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:gap-8">
      <nav aria-label="Settings sections" className="flex flex-wrap gap-1 rounded-xl bg-black/[0.025] p-1 lg:sticky lg:top-24 lg:w-52 lg:shrink-0 lg:flex-col lg:rounded-2xl lg:border lg:border-black/[0.055] lg:bg-white/55 lg:p-2 lg:shadow-[0_8px_28px_rgba(23,32,29,0.025)]">
        {SECTIONS.map(({ key, label, hint }) => (
          <button
            key={key}
            type="button"
            onClick={() => pick(key)}
            aria-current={active === key ? "page" : undefined}
            className={`shrink-0 rounded-xl px-3 py-2.5 text-left text-sm transition ${active === key ? "bg-white font-medium text-emerald-900 shadow-sm ring-1 ring-black/[0.055] lg:bg-emerald-50 lg:shadow-none lg:ring-0" : "text-zinc-600 hover:bg-white/70 hover:text-zinc-950"}`}
          >
            <span className="font-medium">{label}</span>
            <span className={`hidden text-xs lg:block ${active === key ? "text-emerald-800" : "text-zinc-600"}`}>{hint}</span>
          </button>
        ))}
      </nav>
      <div className="min-w-0 flex-1 space-y-6">
      {active === "sources" && (
      <Section title="Job sources" subtitle="Where jobs come from and what to search for. Saved together with Filters." configKey="search" value={search}>
        <SourceOverview stats={props.sourceStats} shortlistMinScore={automation.shortlistMinScore} />
        <div>
          <div className="label">Search queries</div>
          <div className="space-y-2">
            {search.queries.map((q, i) => (
              <div key={i}>
              <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
                <input type="checkbox" aria-label={`Search ${q.keywords || "this query"} @ ${q.location || "any location"}`} checked={q.enabled} onChange={(e) => setSearch({ ...search, queries: search.queries.map((x, j) => (j === i ? { ...x, enabled: e.target.checked } : x)) })} />
                <input className="input" aria-label={`Keywords for query ${i + 1}`} placeholder="Keywords, e.g. Frontend Developer" value={q.keywords} onChange={(e) => setSearch({ ...search, queries: search.queries.map((x, j) => (j === i ? { ...x, keywords: e.target.value } : x)) })} />
                <input className="input w-56" aria-label={`Location for query ${i + 1}`} placeholder="Location" value={q.location} onChange={(e) => setSearch({ ...search, queries: search.queries.map((x, j) => (j === i ? { ...x, location: e.target.value } : x)) })} />
                <label className="flex shrink-0 items-center gap-1 text-xs text-zinc-600" title="Only remote roles for this query">
                  <input type="checkbox" checked={q.remoteOnly} onChange={(e) => setSearch({ ...search, queries: search.queries.map((x, j) => (j === i ? { ...x, remoteOnly: e.target.checked } : x)) })} />
                  Remote only
                </label>
                <button className="btn btn-ghost btn-sm" aria-label={`Remove query ${q.keywords || i + 1}`} title="Remove query" onClick={() => setSearch({ ...search, queries: search.queries.filter((_, j) => j !== i) })}>
                  <Trash2 className="size-3.5" />
                </button>
              </div>
              <QueryStatLine stat={stats.get(queryKey(q))} shortlistMinScore={automation.shortlistMinScore} />
              </div>
            ))}
            <button className="btn btn-sm" onClick={() => setSearch({ ...search, queries: [...search.queries, { keywords: "", location: "Indonesia", enabled: true, remoteOnly: false }] })}>
              <Plus className="size-3" /> Add query
            </button>
          </div>
        </div>
        <p className="-mt-3 text-xs text-zinc-500">
          Jobs abroad: set location to <code>Worldwide</code>, <code>Singapore</code>, <code>Australia</code>, … and tick Remote only for roles you can do from Indonesia.
        </p>

        <div className="rounded-lg border border-zinc-200 p-4">
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={search.remoteBoards.enabled}
              onChange={(e) => setSearch({ ...search, remoteBoards: { ...search.remoteBoards, enabled: e.target.checked } })}
            />
            <span>
              <span className="font-medium">International remote job boards</span>
              <span className="block text-xs text-zinc-500">Public feeds, no login. Same title/company/description filters as above. You apply on the board&apos;s page.</span>
            </span>
          </label>
          {search.remoteBoards.enabled && (
            <div className="mt-4 space-y-4">
              <Checks
                label="Boards"
                options={REMOTE_BOARDS.map((b) => [b, BOARD_LABEL[b]])}
                value={search.remoteBoards.sources}
                onChange={(v) => setSearch({ ...search, remoteBoards: { ...search.remoteBoards, sources: v as SearchConfig["remoteBoards"]["sources"] } })}
              />
              <ListInput
                label="Keywords (empty = the keywords of your search queries)"
                hint="e.g. Flutter, iOS, React, Full Stack"
                value={search.remoteBoards.keywords}
                onChange={(v) => setSearch({ ...search, remoteBoards: { ...search.remoteBoards, keywords: v } })}
              />
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={search.remoteBoards.regionFilter}
                  onChange={(e) => setSearch({ ...search, remoteBoards: { ...search.remoteBoards, regionFilter: e.target.checked } })}
                />
                <span>
                  Skip roles restricted to other regions (e.g. &quot;USA only&quot;)
                  <span className="block text-xs text-zinc-500">Kept when the stated location mentions one of the regions below, or states none.</span>
                </span>
              </label>
              {search.remoteBoards.regionFilter && (
                <ListInput
                  label="Regions you can work from"
                  value={search.remoteBoards.regionKeywords}
                  onChange={(v) => setSearch({ ...search, remoteBoards: { ...search.remoteBoards, regionKeywords: v } })}
                />
              )}
            </div>
          )}
        </div>

        <ExtraSources search={search} setSearch={setSearch} />

        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label className="label">Posted within</label>
            <select aria-label="Posted within" className="input" value={search.postedWithin} onChange={(e) => setSearch({ ...search, postedWithin: e.target.value as SearchConfig["postedWithin"] })}>
              <option value="day">Past 24 hours</option>
              <option value="week">Past week</option>
              <option value="month">Past month</option>
              <option value="any">Any time</option>
            </select>
          </div>
          <div>
            <label className="label">Pages per query (10 jobs each)</label>
            <input aria-label="Pages per query (10 jobs each)" type="number" min={1} max={10} className="input" value={search.maxPagesPerQuery} onChange={(e) => setSearch({ ...search, maxPagesPerQuery: Number(e.target.value) })} />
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

      </Section>
      )}

      {active === "filters" && (
      <Section title="Filters" subtitle="Rules that drop a job before the AI model scores it. Saves quota and keeps Find jobs realistic." configKey="search" value={search}>
        <div className="grid gap-4 sm:grid-cols-2">
          <ListInput label="Skip if title contains" hint="e.g. Senior, Lead, Manager, Intern" value={search.excludeTitleKeywords} onChange={(v) => setSearch({ ...search, excludeTitleKeywords: v })} />
          <ListInput label="Skip these companies" value={search.excludeCompanies} onChange={(v) => setSearch({ ...search, excludeCompanies: v })} />
          <ListInput label="Skip if description contains" hint="e.g. PHP, 10+ years" value={search.excludeDescriptionKeywords} onChange={(v) => setSearch({ ...search, excludeDescriptionKeywords: v })} />
          <ListInput label="Require at least one of" hint="Leave empty to accept all" value={search.requireAnyKeywords} onChange={(v) => setSearch({ ...search, requireAnyKeywords: v })} />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Num label="Only keep jobs posted in the last N days (0 = keep all)" value={search.maxJobAgeDays} onChange={(v) => setSearch({ ...search, maxJobAgeDays: v })} />
            <p className="mt-1 text-xs text-zinc-500">Older New/Shortlisted jobs move to Skipped at the start of every run, so Find jobs only shows fresh postings. Starred jobs are kept.</p>
          </div>
          <div>
            <Num label="Skip if posting asks for more than N years (0 = off)" value={search.maxYearsRequired} onChange={(v) => setSearch({ ...search, maxYearsRequired: v })} />
            <p className="mt-1 text-xs text-zinc-500">Reads phrases like &quot;3+ years of experience&quot; / &quot;minimal 3 tahun pengalaman&quot;. Runs before scoring, so it saves AI quota.</p>
          </div>
          <Checks
            label="Skip these seniority levels"
            options={Object.entries(SENIORITY_LABEL)}
            value={search.excludeSeniority}
            onChange={(v) => setSearch({ ...search, excludeSeniority: v as SearchConfig["excludeSeniority"] })}
            noneHint="none = keep all"
          />
        </div>
        <Refilter />
      </Section>
      )}

      {active === "automation" && (
      <Section title="Automation" subtitle="When the pipeline runs and how far it goes on its own. Submitting is always yours." configKey="automation" value={automation}>
        <div className="flex flex-wrap items-end gap-6">
          <label className="flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" checked={automation.enabled} onChange={(e) => setAutomation({ ...automation, enabled: e.target.checked })} /> Run pipeline on a schedule
          </label>
          <div>
            <label className="label">Schedule (cron)</label>
            <input aria-label="Schedule (cron)" className="input w-48 font-mono" value={automation.cron} onChange={(e) => setAutomation({ ...automation, cron: e.target.value })} />
          </div>
          <div className="text-xs text-zinc-500">
            <code>0 8,13,19 * * *</code> = 08:00, 13:00, 19:00 daily · <code>0 */4 * * *</code> = every 4h
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Num label="Best match when AI score ≥ (instant estimate needs +10)" value={automation.shortlistMinScore} onChange={(v) => setAutomation({ ...automation, shortlistMinScore: v })} />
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
      )}

      {active === "ai" && (
      <Section title="AI models" subtitle="Choose separate models for lightweight tasks and document work. API keys stay server-side." configKey="llm" value={llm} onSave={saveAi}>
        <AssistantPicker value={llm.assistant} onChange={(assistant) => setLlm({ ...llm, assistant })} />
        <div className="space-y-4 rounded-lg border border-zinc-200 p-4">
          <div>
            <h3 className="text-sm font-semibold">Lightweight tasks</h3>
            <p className="text-xs text-zinc-500">Used for job scoring and short recruiter messages. Scraping itself uses no AI.</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="label">Provider</label>
              <select aria-label="Provider" className="input" value={llm.lightweightProvider} onChange={(e) => setLlm({ ...llm, lightweightProvider: e.target.value as LlmConfig["lightweightProvider"] })}>
                <option value="assistant">AI assistant (CLI)</option>
                <option value="openai_compatible">API (OpenAI-compatible)</option>
              </select>
            </div>
            {llm.lightweightProvider === "assistant" ? (
              <div>
                <label className="label">Claude scoring model</label>
                <input aria-label="Claude scoring model" className="input" value={llm.scoringModel} onChange={(e) => setLlm({ ...llm, scoringModel: e.target.value })} />
              </div>
            ) : (
              <>
                <div>
                  <label className="label">API base URL</label>
                  <input aria-label="API base URL" className="input font-mono" value={llm.lightweightApiBaseUrl} onChange={(e) => setLlm({ ...llm, lightweightApiBaseUrl: e.target.value })} />
                </div>
                <div>
                  <label className="label">Model ID</label>
                  <input aria-label="Model ID" className="input font-mono" placeholder="gpt-5-nano" value={llm.lightweightApiModel} onChange={(e) => setLlm({ ...llm, lightweightApiModel: e.target.value })} />
                </div>
              </>
            )}
          </div>
          {llm.lightweightProvider === "openai_compatible" && (
            <div className="max-w-xl">
              <label className="label">Lightweight API key</label>
              <input aria-label="Lightweight API key"
                type="password"
                autoComplete="off"
                className="input font-mono"
                placeholder={apiKeyConfigured && !removeApiKey ? "Saved on server — enter a new key to replace it" : "Paste API key"}
                value={apiKey}
                onChange={(e) => {
                  setApiKey(e.target.value);
                  if (e.target.value) setRemoveApiKey(false);
                }}
              />
              <div className="mt-1 flex items-center gap-3 text-xs">
                <span className={apiKeyConfigured && !removeApiKey ? "text-emerald-700" : "text-zinc-500"}>
                  {apiKeyConfigured && !removeApiKey ? "Key tersimpan di server; nilainya tidak dikirim kembali ke browser." : removeApiKey ? "Key akan dihapus saat Save." : "Belum ada key tersimpan."}
                </span>
                {apiKeyConfigured && (
                  <button type="button" className="text-red-600 underline" onClick={() => setRemoveApiKey((value) => !value)}>
                    {removeApiKey ? "Batal hapus" : "Hapus key"}
                  </button>
                )}
              </div>
            </div>
          )}
          <TestLightweight />
        </div>

        <div className="space-y-4 rounded-lg border border-zinc-200 p-4">
          <div>
            <h3 className="text-sm font-semibold">Writing & research</h3>
            <p className="text-xs text-zinc-500">Used for CV parsing, CV creation/revision, cover letters, and interview research.</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="label">Provider</label>
              <select aria-label="Provider"
                className="input"
                value={llm.writingProvider}
                onChange={(e) => {
                  const writingProvider = e.target.value as LlmConfig["writingProvider"];
                  setLlm({
                    ...llm,
                    writingProvider,
                    ...(writingProvider === "openai_compatible"
                      ? { writingApiBaseUrl: llm.lightweightApiBaseUrl, writingApiModel: llm.lightweightApiModel }
                      : {}),
                  });
                }}
              >
                <option value="assistant">AI assistant (CLI)</option>
                <option value="openai_compatible">API (OpenAI-compatible)</option>
              </select>
            </div>
            {llm.writingProvider === "assistant" ? (
              <div>
                <label className="label">Claude model</label>
                <input aria-label="Claude model" className="input font-mono" value={llm.writingModel} onChange={(e) => setLlm({ ...llm, writingModel: e.target.value })} />
              </div>
            ) : (
              <>
                <div>
                  <label className="label">Writing model ID</label>
                  <input aria-label="Writing model ID" className="input font-mono" placeholder="gpt-5.2" value={llm.writingApiModel} onChange={(e) => setLlm({ ...llm, writingApiModel: e.target.value })} />
                </div>
                <div>
                  <label className="label">API base URL</label>
                  <input aria-label="API base URL" className="input font-mono" value={llm.writingApiBaseUrl} onChange={(e) => setLlm({ ...llm, writingApiBaseUrl: e.target.value })} />
                </div>
              </>
            )}
            <div>
              <label className="label">Document language</label>
              <select aria-label="Document language" className="input" value={llm.documentLanguage} onChange={(e) => setLlm({ ...llm, documentLanguage: e.target.value as LlmConfig["documentLanguage"] })}>
                <option value="auto">Match the job posting</option>
                <option value="en">Always English</option>
                <option value="id">Always Bahasa Indonesia</option>
              </select>
            </div>
          </div>
          {llm.writingProvider === "openai_compatible" && (
            <div className="max-w-xl">
              {llm.lightweightProvider === "openai_compatible" ? (
                <div className={`rounded-xl border px-4 py-3 text-xs ${apiKeyConfigured && !removeApiKey ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-amber-200 bg-amber-50 text-amber-800"}`}>
                  {apiKeyConfigured && !removeApiKey
                    ? "Using the shared API key saved above. The key is never sent back to the browser."
                    : "Enter the shared API key in Lightweight tasks above, then Save."}
                </div>
              ) : (
                <>
                  <label className="label">Shared API key</label>
                  <input aria-label="Shared API key"
                    type="password"
                    autoComplete="off"
                    className="input font-mono"
                    placeholder={apiKeyConfigured && !removeApiKey ? "Saved on server — enter a new key to replace it" : "Paste API key"}
                    value={apiKey}
                    onChange={(e) => {
                      setApiKey(e.target.value);
                      if (e.target.value) setRemoveApiKey(false);
                    }}
                  />
                  <p className={`mt-1 text-xs ${apiKeyConfigured && !removeApiKey ? "text-emerald-700" : "text-zinc-500"}`}>
                    {apiKeyConfigured && !removeApiKey ? "Key tersedia di server; nilainya tidak dikirim kembali ke browser." : "Belum ada key tersimpan."}
                  </p>
                </>
              )}
              <p className="mt-2 text-xs text-zinc-500">Uses the provider&apos;s OpenAI-compatible Responses API. Interview prep enables web search when the endpoint and model support it.</p>
            </div>
          )}
          <div>
            <label className="label">Standing instructions for every CV / letter / prep pack</label>
            <textarea aria-label="Standing instructions for every CV / letter / prep pack"
              className="input"
              rows={3}
              placeholder="e.g. Always mention I'm open to relocating to Singapore. Keep the CV to one page. Tone: confident but humble."
              value={llm.extraInstructions}
              onChange={(e) => setLlm({ ...llm, extraInstructions: e.target.value })}
            />
          </div>
          {llm.writingProvider === "assistant" && (
            <>
              <div className="max-w-xs">
                <label className="label">Claude CLI path</label>
                <input aria-label="Claude CLI path" className="input font-mono" value={llm.cliPath} onChange={(e) => setLlm({ ...llm, cliPath: e.target.value })} />
              </div>
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-0.5" checked={llm.ignoreUserSettings} onChange={(e) => setLlm({ ...llm, ignoreUserSettings: e.target.checked })} />
                <span>
                  Ignore <code>~/.claude/settings.json</code> (recommended)
                  <span className="block text-xs text-zinc-500">Its env block can redirect the CLI to an API gateway/token instead of your subscription login.</span>
                </span>
              </label>
              <p className="text-xs text-zinc-500">Claude aliases: haiku (fast), sonnet (balanced), opus (best writing).</p>
            </>
          )}
          <TestWriting />
        </div>
      </Section>
      )}

      {active === "notify" && (
      <Section
        title="Notifications"
        subtitle="Telegram message after a pipeline run leaves new applications in the Approval Queue."
        configKey="notify"
        value={notify}
      >
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" checked={notify.enabled} onChange={(e) => setNotify({ ...notify, enabled: e.target.checked })} /> Send Telegram notifications
        </label>
        <ol className="list-decimal space-y-1 pl-5 text-xs text-zinc-500">
          <li>Message @BotFather on Telegram → /newbot → copy the token below.</li>
          <li>Open your new bot and send it /start, then press &quot;Find chat id&quot;.</li>
          <li>Save, then &quot;Send test&quot;.</li>
        </ol>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label">Bot token</label>
            <input aria-label="Bot token" type="password" className="input font-mono" value={notify.telegramBotToken} onChange={(e) => setNotify({ ...notify, telegramBotToken: e.target.value })} />
          </div>
          <div>
            <label className="label">Chat id</label>
            <div className="flex gap-2">
              <input aria-label="Chat id" className="input font-mono" value={notify.telegramChatId} onChange={(e) => setNotify({ ...notify, telegramChatId: e.target.value })} />
              <ChatIdButton token={notify.telegramBotToken} onFound={(id) => setNotify({ ...notify, telegramChatId: id })} />
            </div>
          </div>
          <div className="sm:col-span-2">
            <label className="label">Link base URL (where you open TrackJob from your phone)</label>
            <input aria-label="Link base URL (where you open TrackJob from your phone)" className="input font-mono" placeholder="https://tj.example.com" value={notify.publicUrl} onChange={(e) => setNotify({ ...notify, publicUrl: e.target.value })} />
          </div>
        </div>
        <TestTelegram />
      </Section>
      )}

      {active === "tailoring" && (
      <Section
        title="CV tailoring"
        subtitle="Build each CV with your job-apply-cv skill: content library, CV2 layout, requirement coverage check."
        configKey="tailoring"
        value={tailoring}
      >
        <div>
          <label className="label">Portfolio folder (holds .claude/skills/job-apply-cv and src/data)</label>
          <input aria-label="Portfolio folder (holds .claude/skills/job-apply-cv and src/data)"
            className="input font-mono"
            placeholder="/Users/you/Project/PORTO/Portfolio_V3"
            value={tailoring.portfolioDir}
            onChange={(e) => setTailoring({ ...tailoring, portfolioDir: e.target.value })}
          />
          <p className="mt-1 text-xs text-zinc-500">Empty = tailor the master CV from Profile instead (old behaviour, no coverage check).</p>
        </div>
        <SkillPicker options={props.skillOptions} value={tailoring.extraSkills} onChange={(v) => setTailoring({ ...tailoring, extraSkills: v })} />
        <div className="max-w-xs">
          <Num label="Fix-up rounds when coverage < 100%" value={tailoring.maxRevisions} onChange={(v) => setTailoring({ ...tailoring, maxRevisions: v })} />
        </div>
      </Section>
      )}
      </div>
    </div>
  );
}

type SaveResult = { ok: true; apiKeyConfigured?: boolean } | { ok: false; error: string };

function Section({ title, subtitle, configKey, value, onSave, children }: { title: string; subtitle: string; configKey: ConfigKey; value: unknown; onSave?: () => Promise<SaveResult>; children: ReactNode }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const current = JSON.stringify(value);
  const { dirty, markSaved } = useUnsaved(current);
  return (
    <section className="card">
      {/* Sticky so Save stays in reach on long sections. */}
      <div className="sticky top-12 z-10 flex flex-wrap items-center justify-between gap-3 rounded-t-lg border-b border-black/[0.055] bg-card px-5 py-4 sm:px-6">
        <div>
          <h2 className="h-section">{title}</h2>
          <p className="mt-0.5 max-w-2xl text-xs leading-5 text-zinc-500">{subtitle}</p>
        </div>
        <div className="flex items-center gap-3">
          <span role="status" className={`text-xs ${dirty && !pending ? "font-medium text-amber-800" : msg?.ok ? "text-emerald-700" : "text-red-700"}`}>
            {dirty && !pending ? "Unsaved changes" : msg?.text}
          </span>
          <button
            className="btn btn-primary"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const snapshot = current;
                const res = onSave ? await onSave() : await saveConfig(configKey, value);
                if (res.ok) markSaved(snapshot);
                setMsg(res.ok ? { ok: true, text: "Saved" } : { ok: false, text: res.error.slice(0, 200) });
              })
            }
          >
            {pending && <Loader2 className="size-3.5 animate-spin" />} Save
          </button>
        </div>
      </div>
      <div className="space-y-6 p-5 sm:p-6">{children}</div>
    </section>
  );
}

function TestLightweight() {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <div className="flex items-center gap-3">
      <button
        type="button"
        className="btn btn-sm"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const result = await testLightweightAi();
            setMsg(result.ok ? { ok: true, text: result.message } : { ok: false, text: result.error });
          })
        }
      >
        {pending && <Loader2 className="size-3 animate-spin" />} Test saved model
      </button>
      <span className="text-xs text-zinc-500">Save first.</span>
      <span role="status" className={`text-xs ${msg?.ok ? "text-emerald-700" : "text-red-700"}`}>{msg?.text}</span>
    </div>
  );
}

function TestWriting() {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        className="btn btn-sm"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const result = await testWritingAi();
            setMsg(result.ok ? { ok: true, text: result.message } : { ok: false, text: result.error });
          })
        }
      >
        {pending && <Loader2 className="size-3 animate-spin" />} Test writing model
      </button>
      <span className="text-xs text-zinc-500">Save first.</span>
      <span role="status" className={`text-xs ${msg?.ok ? "text-emerald-700" : "text-red-700"}`}>{msg?.text}</span>
    </div>
  );
}

/** Tick the skills you have that the portfolio doesn't show yet; Save stores them in extraSkills. */
function SkillPicker({ options, value, onChange }: { options: SkillOptions; value: string[]; onChange: (v: string[]) => void }) {
  const [custom, setCustom] = useState("");
  const has = (n: string) => value.some((v) => v.toLowerCase() === n.toLowerCase());
  const toggle = (n: string) => onChange(has(n) ? value.filter((v) => v.toLowerCase() !== n.toLowerCase()) : [...value, n]);
  const known = new Set([...options.requested.map((r) => r.name), ...options.common].map((n) => n.toLowerCase()));
  const extra = value.filter((v) => !known.has(v.toLowerCase()));
  const chip = (n: string, suffix?: ReactNode) => (
    <button
      key={n}
      type="button"
      onClick={() => toggle(n)}
      aria-pressed={has(n)}
      className={`rounded-full border px-3 py-1 text-xs max-md:min-h-10 ${has(n) ? "border-zinc-900 bg-zinc-900 text-white" : "border-zinc-200 bg-white text-zinc-600 hover:border-zinc-400"}`}
    >
      {n}
      {suffix}
    </button>
  );
  return (
    <div className="space-y-3">
      <div>
        <div className="label">Skills you have that the portfolio doesn&apos;t show ({value.length} selected)</div>
        <p className="text-xs text-zinc-500">Scoring counts them. Tailored CVs may list them under Technical Skills only, never as made-up bullets. Click to select, then Save.</p>
      </div>
      {options.requested.length > 0 && (
        <div>
          <div className="mb-1 text-xs font-medium text-zinc-500">Asked for by your jobs (× = how many jobs listed it as missing)</div>
          <div className="flex flex-wrap gap-2">{options.requested.map((r) => chip(r.name, <span className="ml-1 opacity-80"><span aria-hidden>×{r.count}</span><span className="sr-only">, asked in {r.count} jobs</span></span>))}</div>
        </div>
      )}
      <div>
        <div className="mb-1 text-xs font-medium text-zinc-500">Common skills</div>
        <div className="flex flex-wrap gap-2">{options.common.map((n) => chip(n))}</div>
      </div>
      {extra.length > 0 && (
        <div>
          <div className="mb-1 text-xs font-medium text-zinc-500">Added by you</div>
          <div className="flex flex-wrap gap-2">{extra.map((n) => chip(n))}</div>
        </div>
      )}
      <div className="flex max-w-sm gap-2">
        <input
          className="input"
          aria-label="Add another skill"
          placeholder="Other skill…"
          value={custom}
          onChange={(e) => setCustom(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && custom.trim()) {
              e.preventDefault();
              if (!has(custom.trim())) onChange([...value, custom.trim()]);
              setCustom("");
            }
          }}
        />
        <button
          type="button"
          className="btn"
          onClick={() => {
            if (custom.trim() && !has(custom.trim())) onChange([...value, custom.trim()]);
            setCustom("");
          }}
        >
          Add
        </button>
      </div>
    </div>
  );
}

function Checks({ label, options, value, onChange, noneHint = "none = all" }: { label: string; options: [string, string][]; value: string[]; onChange: (v: string[]) => void; noneHint?: string }) {
  const id = useId();
  return (
    <div>
      <div id={id} className="label">{label} <span className="font-normal text-zinc-600">({noneHint})</span></div>
      <div role="group" aria-labelledby={id} className="flex flex-wrap gap-2">
        {options.map(([k, l]) => {
          const on = value.includes(k);
          return (
            <button key={k} type="button" aria-pressed={on} onClick={() => onChange(on ? value.filter((x) => x !== k) : [...value, k])} className={`rounded-full border px-3 py-1 text-xs max-md:min-h-10 ${on ? "border-zinc-900 bg-zinc-900 text-white" : "border-zinc-200 bg-white text-zinc-600 hover:border-zinc-400"}`}>
              {on && <span aria-hidden>✓ </span>}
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
      <input aria-label={label}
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
      <input aria-label={label} type="number" className="input" value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </div>
  );
}

function QueryStatLine({ stat, shortlistMinScore }: { stat?: QueryStat; shortlistMinScore: number }) {
  if (!stat) return <p className="mt-1 pl-6 text-xs text-zinc-500">No jobs from this query yet.</p>;
  const weak = stat.scored >= 8 && stat.good === 0 && (stat.avgScore ?? 0) < 35;
  return (
    <p className={`mt-1 pl-6 text-xs ${weak ? "text-amber-700" : "text-zinc-500"}`}>
      {stat.jobs} jobs · {stat.skipped} filtered · {stat.scored} scored
      {stat.scored > 0 && (
        <>
          {" "}· avg {stat.avgScore} · best {stat.maxScore} · <strong>{stat.good}</strong> ≥ {shortlistMinScore}
        </>
      )}
      {weak && " — weak: consider turning it off or rewording it"}
    </p>
  );
}

/** Run the saved filters over jobs that are still "new". */
function Refilter() {
  const [pending, start] = useTransition();
  const [res, setRes] = useState<{ skipped: number; examples: string[]; applied: boolean } | null>(null);
  const run = (dryRun: boolean) => start(async () => setRes({ ...(await refilterExisting(dryRun)), applied: !dryRun }));
  return (
    <div className="rounded-lg border border-zinc-200 p-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">Apply saved filters to jobs already in Find jobs</span>
        <span className="text-xs text-zinc-500">(only jobs still &quot;New&quot;; save first)</span>
        <div className="flex-1" />
        <button type="button" className="btn btn-sm" disabled={pending} onClick={() => run(true)}>
          {pending && <Loader2 className="size-3 animate-spin" />} Preview
        </button>
        {res && !res.applied && res.skipped > 0 && (
          <button type="button" className="btn btn-primary btn-sm" disabled={pending} onClick={() => run(false)}>
            Skip {res.skipped} jobs
          </button>
        )}
      </div>
      {res && (
        <div className="mt-2 text-xs text-zinc-600">
          {res.applied ? `Skipped ${res.skipped} jobs.` : res.skipped ? `${res.skipped} jobs would be skipped, e.g.:` : "Nothing to skip."}
          {!res.applied && res.examples.length > 0 && (
            <ul className="mt-1 list-disc pl-5">
              {res.examples.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function ChatIdButton({ token, onFound }: { token: string; onFound: (id: string) => void }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  return (
    <span className="inline-flex flex-col">
      <button
        type="button"
        className="btn shrink-0"
        disabled={pending || !token.trim()}
        onClick={() =>
          start(async () => {
            const res = await lookupTelegramChatId(token);
            if (res.ok) {
              setErr(null);
              onFound(res.chatId);
            } else setErr(res.error);
          })
        }
      >
        {pending && <Loader2 className="size-3.5 animate-spin" />} Find chat id
      </button>
      {err && <span className="mt-1 max-w-xs text-xs text-red-600">{err}</span>}
    </span>
  );
}

function TestTelegram() {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <div className="flex items-center gap-3">
      <button
        type="button"
        className="btn btn-sm"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const res = await testTelegram();
            setMsg(res.ok ? { ok: true, text: "Sent. Check Telegram." } : { ok: false, text: res.error });
          })
        }
      >
        {pending && <Loader2 className="size-3 animate-spin" />} Send test (uses saved settings)
      </button>
      <span role="status" className={`text-xs ${msg?.ok ? "text-emerald-700" : "text-red-700"}`}>{msg?.text}</span>
    </div>
  );
}

const SOURCE_INFO: Record<string, { label: string; how: string }> = {
  linkedin: {
    label: "LinkedIn",
    how: "Public guest search (the logged-out jobs page): each query × page = 10 cards, then one detail request per card that passes the title filter. No login, random delay between requests.",
  },
  remotive: { label: "Remotive", how: "Public JSON API, whole software-dev category in one request." },
  remoteok: { label: "Remote OK", how: "Public JSON API, one request." },
  himalayas: { label: "Himalayas", how: "Public search API, one request per keyword." },
  weworkremotely: { label: "We Work Remotely", how: "Public RSS feeds (programming categories)." },
  kalibrr: { label: "Kalibrr", how: "Public search API, one request per keyword. Indonesian jobs only; full description included." },
  jobstreet: { label: "JobStreet", how: "SEEK search API, or the search page in headless Chrome when the API refuses (free). New jobs then get the full ad and employer questions from their job page." },
  glints: { label: "Glints", how: "Glints blocks plain requests: its search page is opened in headless Chrome (free) or rendered by Firecrawl (1 credit per keyword). Date = last updated. New jobs then get the full ad from their job page." },
  threads: { label: "Threads", how: "Free web search (Exa) on threads.com, or Firecrawl (2 credits per search) when it is on. Posts often list several roles: open the post." },
  firecrawl: { label: "Web (Firecrawl)", how: "Your own Firecrawl web searches, past week (2 credits per search)." },
  agentreach: { label: "Web (agent-reach)", how: "agent-reach web search (Exa), free and no login. Exa also returns older pages: check the date on the posting." },
  linkedinpost: { label: "LinkedIn post", how: "Hiring posts by founders and recruiters (not LinkedIn Jobs), found by free web search. Do what the post asks: comment or message with the details it lists." },
  reddit: { label: "Reddit", how: "[Hiring] posts found by free web search; no Reddit login." },
  n8n: { label: "n8n community", how: "[HIRING] topics in the n8n forum's job board (public JSON). Freelance automation work." },
  manual: { label: "Manual", how: "Jobs you added yourself in Find jobs → Add a job." },
  web: { label: "Web", how: "Found by an early web search." },
  greenhouse: { label: "Greenhouse", how: "Company job boards on Greenhouse, added by hand." },
  ashby: { label: "Ashby", how: "Company job boards on Ashby, added by hand." },
  tokyodev: { label: "TokyoDev", how: "Added by hand." },
  jobicy: { label: "Jobicy", how: "Added by hand." },
  bytedance: { label: "ByteDance", how: "Added by hand." },
  mycareersfuture: { label: "MyCareersFuture", how: "Added by hand." },
};

/** Per-source numbers so you can see which sources are worth keeping on. */
function SourceOverview({ stats, shortlistMinScore }: { stats: SourceStat[]; shortlistMinScore: number }) {
  return (
    <div className="space-y-3">
      <div className="rounded-lg bg-zinc-50 p-3 text-xs text-zinc-600">
        <span className="font-medium text-zinc-800">How a run works:</span> search every enabled query (and remote board) → drop jobs your Filters reject
        (no AI) → your selected lightweight model scores the rest against your portfolio → AI score ≥ {shortlistMinScore} goes to Best matches (unrated jobs get there with an instant estimate ≥ {shortlistMinScore + 10}) and your writing model builds a tailored CV → Apply.
      </div>
      <div className="overflow-x-auto">
        <table className="stack-table w-full text-left text-sm">
          <caption className="sr-only">Jobs found per source</caption>
          <thead className="text-xs text-zinc-500">
            <tr>
              <th className="py-1.5 pr-3 font-medium">Source</th>
              <th className="py-1.5 pr-3 font-medium">Jobs</th>
              <th className="py-1.5 pr-3 font-medium">Filtered</th>
              <th className="py-1.5 pr-3 font-medium">Scored</th>
              <th className="py-1.5 pr-3 font-medium">Avg / best</th>
              <th className="py-1.5 pr-3 font-medium">≥ {shortlistMinScore}</th>
              <th className="py-1.5 font-medium">Last found</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {stats.length === 0 && (
              <tr>
                <td colSpan={7} className="py-3 text-zinc-500">
                  No jobs yet. Press Search now on Find jobs.
                </td>
              </tr>
            )}
            {stats.map((s) => {
              const info = SOURCE_INFO[s.source];
              return (
                <tr key={s.source} className="align-top">
                  <td className="py-2 pr-3">
                    <div className="font-medium">{info?.label ?? s.source}</div>
                    {info && <div className="max-w-sm min-w-48 text-xs text-zinc-500 max-[1099px]:max-w-none">{info.how}</div>}
                  </td>
                  <td data-label="Jobs" className="py-2 pr-3 tabular-nums">{s.jobs}</td>
                  <td data-label="Filtered" className="py-2 pr-3 tabular-nums">
                    {s.skipped} <span className="text-xs text-zinc-500">({Math.round((s.skipped / s.jobs) * 100)}%)</span>
                  </td>
                  <td data-label="Scored" className="py-2 pr-3 tabular-nums">{s.scored}</td>
                  <td data-label="Avg / best" className="py-2 pr-3 whitespace-nowrap tabular-nums">{s.scored ? `${s.avgScore} / ${s.maxScore}` : "—"}</td>
                  <td data-label={`≥ ${shortlistMinScore}`} className={`py-2 pr-3 tabular-nums ${s.good ? "font-semibold text-emerald-700" : "text-zinc-500"}`}>{s.good}</td>
                  <td data-label="Last found" className="py-2 text-xs whitespace-nowrap text-zinc-500">{s.lastSeen ? new Date(s.lastSeen).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Kalibrr, JobStreet, Glints, Threads and web search. */
function ExtraSources({ search, setSearch }: { search: SearchConfig; setSearch: (s: SearchConfig) => void }) {
  const xs = search.extraSources;
  const set = (patch: Partial<SearchConfig["extraSources"]>) => setSearch({ ...search, extraSources: { ...xs, ...patch } });
  const fc = (patch: Partial<SearchConfig["extraSources"]["firecrawl"]>) => set({ firecrawl: { ...xs.firecrawl, ...patch } });
  const ar = (patch: Partial<SearchConfig["extraSources"]["agentReach"]>) => set({ agentReach: { ...xs.agentReach, ...patch } });
  const box = (checked: boolean, onChange: (v: boolean) => void, title: string, hint: string) => (
    <label className="flex items-start gap-2 text-sm">
      <input type="checkbox" className="mt-0.5" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>
        <span className="font-medium">{title}</span>
        <span className="block text-xs text-zinc-500">{hint}</span>
      </span>
    </label>
  );
  return (
    <div id="sources" className="space-y-4 rounded-lg border border-zinc-200 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="font-medium text-sm">More sources</div>
          <p className="text-xs text-zinc-500">Same title/company/description filters as above. Search now runs every source that is ticked.</p>
        </div>
        <FreePreset />
      </div>
      {box(xs.kalibrr, (v) => set({ kalibrr: v }), "Kalibrr", "Indonesian jobs, public API, free.")}
      {box(xs.jobstreet, (v) => set({ jobstreet: v }), "JobStreet Indonesia", "Public API, free. Short teaser only; open the posting for the full ad.")}
      {box(xs.glintsBrowser, (v) => set({ glintsBrowser: v }), "Glints (browser)", "Free. Opens the Glints search page in headless Chrome on this machine, a few seconds per keyword.")}
      <ListInput
        label="Keywords for these sources (empty = the keywords of your search queries)"
        hint="e.g. Backend Engineer, iOS Developer, DevOps"
        value={xs.keywords}
        onChange={(v) => set({ keywords: v })}
      />
      <div className="space-y-3 border-t border-zinc-200 pt-4">
        <div className="text-xs text-zinc-500">More job boards. Public search APIs, free, no login.</div>
        {box(xs.boards.dealls, (v) => set({ boards: { ...xs.boards, dealls: v } }), "Dealls", "Indonesian jobs with salary ranges. Short teaser only; open the posting for the full ad.")}
        {box(xs.boards.techinasia, (v) => set({ boards: { ...xs.boards, techinasia: v } }), "Tech in Asia Jobs", "Startup and tech jobs in Indonesia, with the full description.")}
        {box(xs.boards.karirhub, (v) => set({ boards: { ...xs.boards, karirhub: v } }), "Karirhub (Kemnaker)", "The Ministry of Manpower's job board. Short teaser only.")}
        {box(xs.boards.mycareersfuture, (v) => set({ boards: { ...xs.boards, mycareersfuture: v } }), "MyCareersFuture (Singapore)", "Onsite jobs in Singapore, about 200 per run. Tick it only if you can work in Singapore.")}
      </div>
      <CareerBoards ats={xs.ats} onChange={(ats) => set({ ats })} box={box} />
      <ScraperAccounts fallback={xs.sessionFallback} onChange={(sessionFallback) => set({ sessionFallback })} box={box} />
      <div className="space-y-3 border-t border-zinc-200 pt-4">
        <div className="text-xs text-zinc-500">
          Firecrawl (paid credits). Needs the <code>firecrawl</code> CLI logged in on this machine: run <code>firecrawl login</code> once.
        </div>
        {box(xs.firecrawl.glints, (v) => fc({ glints: v }), "Glints", "1 credit per keyword. Firecrawl renders the search page, which blocks plain requests.")}
        {box(xs.firecrawl.threads, (v) => fc({ threads: v }), "Threads posts", "2 credits per keyword. Searches threads.com for loker / hiring posts from the past week.")}
        <ListInput
          label="Extra Firecrawl web searches"
          hint={'e.g. site:jobs.lever.co "Indonesia" backend'}
          value={xs.firecrawl.webQueries}
          onChange={(v) => fc({ webQueries: v })}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label">Results per search</label>
            <input aria-label="Results per search" type="number" min={1} max={20} className="input" value={xs.firecrawl.resultsPerSearch} onChange={(e) => fc({ resultsPerSearch: Math.max(1, Math.min(20, Number(e.target.value) || 10)) })} />
          </div>
          <div>
            <label className="label">Max credits per run</label>
            <input aria-label="Max credits per run" type="number" min={0} max={500} className="input" value={xs.firecrawl.maxCreditsPerRun} onChange={(e) => fc({ maxCreditsPerRun: Math.max(0, Math.min(500, Number(e.target.value) || 0)) })} />
          </div>
        </div>
      </div>
      <div className="space-y-3 border-t border-zinc-200 pt-4">
        {box(xs.agentReach.enabled, (v) => ar({ enabled: v }), "Web search (agent-reach)", "Free, no login. Uses the agent-reach CLI's web search (Exa). X and Reddit are not used: they need a burner login first.")}
        {box(xs.gigs, (v) => set({ gigs: v }), "Hiring posts (gigs)", "Free, no login. Founders' \"looking for a developer, comment or message me\" posts on LinkedIn and Reddit, plus the n8n forum's job board.")}
        {xs.agentReach.enabled && (
          <ListInput
            label="Searches (empty = one per keyword)"
            hint="e.g. junior backend engineer remote Indonesia 2026"
            value={xs.agentReach.queries}
            onChange={(v) => ar({ queries: v })}
          />
        )}
      </div>
    </div>
  );
}

type BoxFn = (checked: boolean, onChange: (v: boolean) => void, title: string, hint: string) => ReactNode;

/** One click: every free source on, plus a starter list of company career boards. */
function FreePreset() {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState("");
  return (
    <div className="text-right">
      <button
        type="button"
        className="btn btn-ghost"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const res = await applyFreeSourcePreset();
            if (!res.ok) return setMsg(res.error);
            setMsg(`On: ${res.sources.join(", ") || "nothing new"}. Career boards added: ${res.companiesAdded}. Reloading…`);
            // The form holds the old settings: load the saved ones.
            window.location.reload();
          })
        }
      >
        {pending ? <Loader2 className="size-3.5 animate-spin" /> : null} Use the free preset
      </button>
      <p className="mt-1 max-w-64 text-xs text-zinc-500">{msg || "Switches on every free source and adds 24 company career boards. Saves at once."}</p>
    </div>
  );
}

/** Company career boards on Greenhouse, Lever and Ashby. */
function CareerBoards({ ats, onChange, box }: { ats: SearchConfig["extraSources"]["ats"]; onChange: (v: SearchConfig["extraSources"]["ats"]) => void; box: BoxFn }) {
  const [kind, setKind] = useState<(typeof ATS_KINDS)[number]>("greenhouse");
  const [slug, setSlug] = useState("");
  const [name, setName] = useState("");
  // People paste the careers URL: keep the board name from it.
  const clean = (v: string) => v.trim().replace(/^https?:\/\/[^/]+\//, "").replace(/[/?#].*$/, "");
  const add = () => {
    const s = clean(slug);
    if (!s || ats.companies.some((c) => c.ats === kind && c.slug === s)) return;
    onChange({ ...ats, companies: [...ats.companies, { ats: kind, slug: s, name: name.trim() }] });
    setSlug("");
    setName("");
  };
  return (
    <div className="space-y-3 border-t border-zinc-200 pt-4">
      {box(ats.enabled, (v) => onChange({ ...ats, enabled: v }), "Company career boards", "Free, no login. Reads every open job of the companies below, straight from their Greenhouse, Lever or Ashby board.")}
      {ats.enabled && (
        <>
          <div className="space-y-1">
            {ats.companies.length === 0 && <p className="text-xs text-zinc-500">No companies yet. Add one below, or use the free preset.</p>}
            {ats.companies.map((c) => (
              <div key={`${c.ats}:${c.slug}`} className="flex items-center gap-2 text-sm">
                <span className="badge bg-muted text-foreground">{c.ats}</span>
                <span className="min-w-0 flex-1 truncate">
                  {c.name || c.slug} <span className="text-xs text-zinc-500">{c.name ? c.slug : ""}</span>
                </span>
                <button type="button" aria-label={`Remove ${c.name || c.slug}`} className="text-zinc-400 hover:text-red-600" onClick={() => onChange({ ...ats, companies: ats.companies.filter((x) => x !== c) })}>
                  <Trash2 className="size-3.5" />
                </button>
              </div>
            ))}
          </div>
          <div className="grid gap-2 sm:grid-cols-[8rem_1fr_1fr_auto]">
            <select aria-label="Board type" className="input" value={kind} onChange={(e) => setKind(e.target.value as (typeof ATS_KINDS)[number])}>
              {ATS_KINDS.map((k) => (
                <option key={k} value={k}>{k}</option>
              ))}
            </select>
            <input aria-label="Board name" className="input" placeholder="Board name or careers URL" value={slug} onChange={(e) => setSlug(e.target.value)} />
            <input aria-label="Company name" className="input" placeholder="Company name" value={name} onChange={(e) => setName(e.target.value)} />
            <button type="button" className="btn btn-ghost" onClick={add}>
              <Plus className="size-3.5" /> Add
            </button>
          </div>
          <p className="text-xs text-zinc-500">
            The board name is the last part of the careers URL: <code>job-boards.greenhouse.io/<b>stripe</b></code>, <code>jobs.lever.co/<b>palantir</b></code>, <code>jobs.ashbyhq.com/<b>openai</b></code>.
          </p>
          <ListInput
            label="Keep jobs in these places (empty = keep all)"
            hint="e.g. Indonesia, Singapore, Remote, APAC"
            value={ats.locationKeywords}
            onChange={(v) => onChange({ ...ats, locationKeywords: v })}
          />
        </>
      )}
    </div>
  );
}

const ACCOUNT_SITES = [
  { site: "threads", label: "Threads", when: "when the free Threads search fails or finds nothing" },
  { site: "linkedin", label: "LinkedIn", when: "when LinkedIn rate limits the search (HTTP 429)" },
] as const;

/** Your own login in the scraper's browser, used only when a site blocks the search without one. */
function ScraperAccounts({ fallback, onChange, box }: { fallback: SearchConfig["extraSources"]["sessionFallback"]; onChange: (v: SearchConfig["extraSources"]["sessionFallback"]) => void; box: BoxFn }) {
  const [info, setInfo] = useState<Awaited<ReturnType<typeof scraperLogins>> | null>(null);
  const [msg, setMsg] = useState("");
  const [pending, start] = useTransition();
  const load = () => scraperLogins().then(setInfo).catch(() => setInfo(null));
  useEffect(() => {
    void load();
  }, []);
  return (
    <div id="accounts" className="space-y-3 border-t border-zinc-200 pt-4">
      <div>
        <div className="font-medium text-sm">Accounts for blocked searches</div>
        <p className="text-xs text-zinc-500">
          Some sites stop answering searches without a login. TrackJob can then search again in its own browser, signed in as you. It only reads a few pages per run, and never posts, messages or applies. You type the password yourself in the window; TrackJob never sees it.
        </p>
      </div>
      {ACCOUNT_SITES.map(({ site, label, when }) => {
        const st = info?.status[site];
        const state = st?.signedInAt ? "Signed in" : st?.neededAt ? "Sign-in needed" : "Not signed in";
        return (
          <div key={site} className="space-y-1">
            {box(fallback[site], (v) => onChange({ ...fallback, [site]: v }), `${label} login`, `Used ${when}.`)}
            <div className="ml-6 flex flex-wrap items-center gap-2 text-xs">
              <span className={`badge ${st?.signedInAt ? "bg-emerald-50 text-emerald-700" : st?.neededAt ? "bg-amber-50 text-amber-700" : "bg-muted text-foreground"}`}>{state}</span>
              {st?.signedInAt && <span className="text-zinc-500">since {new Date(st.signedInAt).toLocaleDateString()}</span>}
              {!st?.signedInAt && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={pending || info?.local === false}
                  onClick={() =>
                    start(async () => {
                      const res = await startScraperSignIn(site);
                      setMsg(res.ok ? `A browser window opens on this computer. Sign in to ${label} there, then press "Check again".` : res.error);
                    })
                  }
                >
                  Sign in to {label}
                </button>
              )}
            </div>
          </div>
        );
      })}
      <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-500">
        <button type="button" className="link" onClick={() => void load()}>
          Check again
        </button>
        {info?.local === false && <span>Sign-in windows only open when TrackJob runs on your own computer.</span>}
        {msg && <span>{msg}</span>}
      </div>
      <p className="text-xs text-zinc-500">Searching with your LinkedIn login is against LinkedIn&apos;s rules for automated access and could lead to a limit on your account. TrackJob keeps it to a few pages and only when the normal search is blocked. Untick it to never use it.</p>
    </div>
  );
}
