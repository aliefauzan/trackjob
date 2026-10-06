import { PageHeader } from "@/components/ui";
import { getConfig } from "@/lib/settings";
import { SettingsForm } from "./settings-form";

export default function SettingsPage() {
  return (
    <>
      <PageHeader title="Settings" subtitle="Your rules. Changes apply to the next pipeline run — no restart needed." />
      <SettingsForm search={getConfig("search")} automation={getConfig("automation")} llm={getConfig("llm")} />
    </>
  );
}
