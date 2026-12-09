import { PageHeader } from "@/components/ui";
import * as repo from "@/lib/repo";
import { getConfig, hasLlmApiKey } from "@/lib/settings";
import { COMMON_SKILLS, requestedSkills } from "@/lib/skill-suggestions";
import { SECTIONS, type SectionKey } from "./sections";
import { SettingsForm } from "./settings-form";

export const metadata = { title: "Settings" };

export default async function SettingsPage({ searchParams }: PageProps<"/settings">) {
  const { section } = await searchParams;
  const initialSection = SECTIONS.find((s) => s.key === section)?.key as SectionKey | undefined;
  const [search, automation, llm, llmApiKeyConfigured, tailoring, notify, skills] = await Promise.all([
    getConfig("search"), getConfig("automation"), getConfig("llm"), hasLlmApiKey(),
    getConfig("tailoring"), getConfig("notify"), requestedSkills(),
  ]);
  const [queryStats, sourceStats] = await Promise.all([
    repo.queryStats(automation.shortlistMinScore), repo.sourceStats(automation.shortlistMinScore),
  ]);
  return (
    <>
      <PageHeader title="Settings" subtitle="Your rules. Changes apply to the next pipeline run — no restart needed." />
      <SettingsForm search={search} automation={automation} llm={llm} llmApiKeyConfigured={llmApiKeyConfigured} tailoring={tailoring} notify={notify} queryStats={queryStats} sourceStats={sourceStats} initialSection={initialSection} skillOptions={{ requested: skills, common: COMMON_SKILLS }} />
    </>
  );
}
