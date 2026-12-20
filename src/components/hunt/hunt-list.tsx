"use client";

import { NodeCard, type HuntNodeData } from "./hunt-node";

const STAGE = ["Start", "Sources", "Re-check", "Fill descriptions", "Rate", "Shortlist"];

/** Narrow screens: the same nodes as a vertical list, stage by stage, with the same numbers and buttons. */
export function HuntList({ nodes }: { nodes: HuntNodeData[] }) {
  const stages = STAGE.map((title, col) => ({ title, nodes: nodes.filter((n) => n.def.column === col) })).filter((s) => s.nodes.length);
  return (
    <div className="space-y-4">
      {stages.map((s, i) => (
        <section key={s.title} aria-labelledby={`hunt-stage-${i}`}>
          <h2 id={`hunt-stage-${i}`} className="mb-1.5 text-[12px] font-medium text-muted-foreground">
            {i + 1}. {s.title}
          </h2>
          <div className="space-y-2">
            {s.nodes.map((d) => (
              <NodeCard key={d.def.id} d={d} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
