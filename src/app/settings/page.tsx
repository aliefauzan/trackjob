import type { ReactNode } from "react";
import { scraperLogins } from "@/app/actions";
import { PageHead } from "@/components/ui";
import * as repo from "@/lib/repo";
import { getConfig, hasLlmApiKey } from "@/lib/settings";
import { COMMON_SKILLS, requestedSkills } from "@/lib/skill-suggestions";
import { countStaleJobs, STALE_DAYS } from "@/lib/stale-jobs";
import { AiSection } from "./ai-section";
import { AutomationSection } from "./automation-section";
import { FiltersSection } from "./filters-section";
import { KeywordsSection } from "./keywords-section";
import { NotificationsSection } from "./notifications-section";
import { OldHashLinks, SectionList } from "./section-list";
import { SECTIONS, sectionOf, type SectionKey } from "./sections";
import { SourcesSection } from "./sources-section";

const tabOf = (p: Record<string, string | string[] | undefined>) => sectionOf(p.tab) ?? sectionOf(p.section);

export async function generateMetadata({ searchParams }: PageProps<"/settings">) {
  const tab = tabOf(await searchParams);
  return { title: tab ? `${SECTIONS.find((s) => s.key === tab)!.label}, Pengaturan` : "Pengaturan" };
}

/** Each section loads only what it shows. `key` gives every section its own state. */
const LOAD: Record<SectionKey, () => Promise<ReactNode>> = {
  async sources() {
    const [search, automation, logins] = await Promise.all([getConfig("search"), getConfig("automation"), scraperLogins()]);
    return <SourcesSection initial={search} stats={await repo.sourceStats(automation.shortlistMinScore)} minScore={automation.shortlistMinScore} logins={logins} />;
  },
  async keywords() {
    const [search, automation] = await Promise.all([getConfig("search"), getConfig("automation")]);
    return <KeywordsSection initial={search} stats={await repo.queryStats(automation.shortlistMinScore)} />;
  },
  async filters() {
    const [search, stale] = await Promise.all([getConfig("search"), countStaleJobs()]);
    return <FiltersSection initial={search} staleCount={stale} staleDays={STALE_DAYS} />;
  },
  async automation() {
    return <AutomationSection initial={await getConfig("automation")} />;
  },
  async ai() {
    const [llm, tailoring, keySaved, requested] = await Promise.all([getConfig("llm"), getConfig("tailoring"), hasLlmApiKey(), requestedSkills()]);
    return <AiSection initialLlm={llm} initialTailoring={tailoring} keySaved={keySaved} skills={{ requested, common: COMMON_SKILLS }} />;
  },
  async notifications() {
    return <NotificationsSection initial={await getConfig("notify")} />;
  },
};

export default async function SettingsPage({ searchParams }: PageProps<"/settings">) {
  const tab = tabOf(await searchParams);
  if (tab) return <div key={tab}>{await LOAD[tab]()}</div>;

  const [search, automation, notify, section] = await Promise.all([getConfig("search"), getConfig("automation"), getConfig("notify"), LOAD.sources()]);
  const hints: Record<SectionKey, string> = {
    sources: "Mau cari di mana",
    keywords: `${search.queries.filter((q) => q.enabled).length} nyala`,
    filters: "Loker yang dibuang",
    automation: automation.enabled ? "Pencarian terjadwal nyala" : "Pencarian terjadwal mati",
    ai: "Asisten, model, dan CV",
    notifications: !notify.telegramBotToken || !notify.telegramChatId ? "Telegram belum disambungkan" : notify.enabled ? "Telegram nyala" : "Telegram mati",
  };
  return (
    <>
      <OldHashLinks />
      <div className="lg:hidden">
        <PageHead title="Pengaturan" back={{ href: "/menu", label: "Lainnya" }} />
        <SectionList hints={hints} />
      </div>
      <div key="start" className="hidden lg:block">{section}</div>
    </>
  );
}
