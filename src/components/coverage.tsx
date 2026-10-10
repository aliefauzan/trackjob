import { quantifiedBullets, type Cv2, type Cv2Report } from "@/lib/cv/cv2";

type Quant = NonNullable<NonNullable<Cv2Report["check"]>["quantified"]>;

/** From the stored check, else computed from the CV itself (reports made before this stat existed). */
function quantOf(report: Cv2Report, cv?: Cv2 | null): Quant | null {
  return report.check?.quantified ?? (cv ? quantifiedBullets(cv) : null);
}

/** "Bullets with numbers 9/14" pill. Green ≥ 70%, amber below. */
export function QuantBadge({ q }: { q: Quant | null }) {
  if (!q || !q.total) return null;
  const pct = Math.round((q.withNumber / q.total) * 100);
  return (
    <span className={`badge ${pct >= 70 ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800"}`} title="Experience/project bullets that contain a number">
      Bullets with numbers {q.withNumber}/{q.total} ({pct}%)
    </span>
  );
}

/** Compact coverage pill for lists (approval queue). */
export function CoverageBadge({ report, cv }: { report: Cv2Report; cv?: Cv2 | null }) {
  const c = report.check;
  if (!c) return <span className="badge bg-zinc-100 text-zinc-600">Coverage not checked</span>;
  const pct = c.supportable ? Math.round((c.covered / c.supportable) * 100) : 100;
  return (
    <span className="inline-flex flex-wrap gap-2">
      <span className={`badge ${c.pass ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800"}`}>
        Coverage {c.covered}/{c.supportable} ({pct}%){c.gaps ? ` · ${c.gaps} gap${c.gaps > 1 ? "s" : ""}` : ""}
      </span>
      <QuantBadge q={quantOf(report, cv)} />
    </span>
  );
}

const PRIORITY: Record<string, string> = { must: "Must", nice: "Nice", resp: "Resp" };

/** Requirement → coverage table from the job-apply-cv checker, plus gaps and the tailoring moves. */
export function CoverageReport({ report, cv }: { report: Cv2Report; cv?: Cv2 | null }) {
  const c = report.check;
  const quant = quantOf(report, cv);
  const gaps = report.spec.requirements.filter((r) => r.status === "gap");
  const byId = new Map(c?.rows.map((r) => [r.id, r]) ?? []);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <CoverageBadge report={report} cv={cv} />
        {c?.pass ? (
          <span className="badge bg-emerald-50 text-emerald-700">PASS</span>
        ) : c ? (
          <span className="badge bg-red-50 text-red-700">{c.failures.length} unresolved</span>
        ) : null}
        {c?.pages != null && (
          <span className="badge bg-zinc-100 text-zinc-600">
            {c.pages} page{c.pages > 1 ? "s" : ""}
            {report.spec.constraints.maxPages ? ` / max ${report.spec.constraints.maxPages}` : ""}
          </span>
        )}
        <span className="badge bg-zinc-100 text-zinc-600">Base: {report.base}</span>
        {report.revisions > 0 && <span className="badge bg-zinc-100 text-zinc-600">{report.revisions} fix round(s)</span>}
      </div>

      {c && !c.pass && (
        <div className="rounded-lg bg-red-50 p-3 text-sm text-red-800">
          <div className="label text-red-800">Still failing. Edit the CV below or regenerate</div>
          <ul className="list-disc space-y-0.5 pl-5">
            {c.failures.map((f, i) => (
              <li key={i}>{f}</li>
            ))}
          </ul>
        </div>
      )}

      {gaps.length > 0 && (
        <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          <div className="label text-amber-900">Gaps: asked for, no evidence in your portfolio, left out</div>
          <ul className="list-disc space-y-0.5 pl-5">
            {gaps.map((g) => (
              <li key={g.id}>
                <span className="font-medium">{PRIORITY[g.priority]}:</span> {g.text}
                {g.evidence && <span className="text-amber-700"> ({g.evidence})</span>}
              </li>
            ))}
          </ul>
        </div>
      )}

      {quant && quant.missing.length > 0 && (
        <details className="rounded-lg bg-zinc-50 p-3 text-sm">
          <summary className="cursor-pointer font-medium text-zinc-700">{quant.missing.length} bullets without a number</summary>
          <p className="mt-1 text-xs text-zinc-500">
            Your sources had no figure for these, so none was added. Know the real number (users, %, time saved, team size)? Put it in the bullet in your
            portfolio&apos;s content-library.json and regenerate.
          </p>
          <ul className="mt-2 list-disc space-y-0.5 pl-5 text-zinc-700">
            {quant.missing.map((b, i) => (
              <li key={i}>{b}</li>
            ))}
          </ul>
        </details>
      )}

      {report.changes.length > 0 && (
        <div className="rounded-lg bg-zinc-50 p-3">
          <div className="label">Tailoring moves</div>
          <ul className="list-disc space-y-0.5 pl-5 text-sm text-zinc-700">
            {report.changes.map((ch, i) => (
              <li key={i}>{ch}</li>
            ))}
          </ul>
        </div>
      )}

      <details>
        <summary className="cursor-pointer text-sm font-medium">Requirement map ({report.spec.requirements.length})</summary>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-zinc-500">
              <tr>
                <th className="py-1 pr-2">Status</th>
                <th className="py-1 pr-2">Type</th>
                <th className="py-1 pr-2">Requirement</th>
                <th className="py-1 pr-2">Keywords</th>
                <th className="py-1">Evidence</th>
              </tr>
            </thead>
            <tbody className="align-top">
              {report.spec.requirements.map((r) => {
                const row = byId.get(r.id);
                const status = r.status === "gap" ? "gap" : (row?.status ?? "?");
                return (
                  <tr key={r.id} className="border-t border-zinc-100">
                    <td className="py-1 pr-2">
                      <span
                        className={`badge ${
                          status === "ok" ? "bg-emerald-50 text-emerald-700" : status === "gap" ? "bg-amber-50 text-amber-800" : "bg-red-50 text-red-700"
                        }`}
                      >
                        {status.toUpperCase()}
                      </span>
                    </td>
                    <td className="py-1 pr-2 text-zinc-500">{PRIORITY[r.priority]}</td>
                    <td className="py-1 pr-2">{r.text}</td>
                    <td className="py-1 pr-2 font-mono">
                      {r.keywords.map((k) => (
                        <span key={k} className={row?.missing.includes(k) ? "text-red-600 line-through" : ""}>
                          {k}{" "}
                        </span>
                      ))}
                    </td>
                    <td className="py-1 text-zinc-500">{r.evidence}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
