import { HuntGraph } from "@/components/hunt/hunt-graph";
import { RUN_KINDS } from "@/components/hunt/view";
import { PageHeader } from "@/components/ui";
import { graphNodes, type NodeDef } from "@/lib/hunt/catalog";
import { activeRun, listRuns } from "@/lib/hunt/store";
import type { RunKind } from "@/lib/hunt/types";
import { getConfig } from "@/lib/settings";

export const metadata = { title: "Hunt" };
export const dynamic = "force-dynamic";

export default async function HuntPage() {
  const [active, runs, cfg] = await Promise.all([activeRun(), listRuns(20), getConfig("search")]);
  const nodesByKind = Object.fromEntries(RUN_KINDS.map((k) => [k, graphNodes(cfg, k)])) as Record<RunKind, NodeDef[]>;
  return (
    <>
      <PageHeader
        title="Hunt"
        subtitle="Watch a hunt source by source, and start or stop one. Terminal and scheduled hunts show here too. Click a node's arrow for its numbers and jobs."
      />
      <HuntGraph initialRuns={runs} initialActive={active} nodesByKind={nodesByKind} />
    </>
  );
}
