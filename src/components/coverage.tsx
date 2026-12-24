import { failureText, quantifiedBullets, type Cv2, type Cv2Report } from "@/lib/cv/cv2";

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
    <span className={`badge ${pct >= 70 ? "bg-tone-green text-success" : "bg-tone-amber text-warning"}`} title="Poin pengalaman dan proyek yang ada angkanya">
      Poin yang ada angkanya {q.withNumber}/{q.total} ({pct}%)
    </span>
  );
}

/** Compact coverage pill for lists (approval queue). */
export function CoverageBadge({ report, cv }: { report: Cv2Report; cv?: Cv2 | null }) {
  const c = report.check;
  if (!c) return <span className="badge">Syarat belum dicek</span>;
  const pct = c.supportable ? Math.round((c.covered / c.supportable) * 100) : 100;
  return (
    <span className="inline-flex flex-wrap gap-2">
      <span className={`badge ${c.pass ? "bg-tone-green text-success" : "bg-tone-amber text-warning"}`}>
        Syarat yang kejawab {c.covered}/{c.supportable} ({pct}%){c.gaps ? `, ${c.gaps} belum punya` : ""}
      </span>
      <QuantBadge q={quantOf(report, cv)} />
    </span>
  );
}

const PRIORITY: Record<string, string> = { must: "Wajib", nice: "Nilai plus", resp: "Tugas" };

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
          <span className="badge bg-tone-green text-success">Lolos</span>
        ) : c ? (
          <span className="badge bg-tone-red text-destructive">{c.failures.length} belum beres</span>
        ) : null}
        {c?.pages != null && (
          <span className="badge">
            {c.pages} halaman
            {report.spec.constraints.maxPages ? ` dari maksimal ${report.spec.constraints.maxPages}` : ""}
          </span>
        )}
        <span className="badge">Dasar: {report.base}</span>
        {report.revisions > 0 && <span className="badge">{report.revisions} kali dibenerin</span>}
      </div>

      {c && !c.pass && (
        <div className="rounded-[14px] bg-tone-red p-4 text-[14px]">
          <div className="label text-destructive">Masih kurang. Ubah CV-nya di bawah, atau bikin ulang</div>
          <ul className="list-disc space-y-0.5 pl-5">
            {c.failures.map((f, i) => (
              <li key={i}>{failureText(f)}</li>
            ))}
          </ul>
        </div>
      )}

      {gaps.length > 0 && (
        <div className="rounded-[14px] bg-tone-amber p-4 text-[14px]">
          <div className="label text-warning">Diminta, tapi nggak ada buktinya di portfolio lo, jadi nggak ditulis</div>
          <ul className="list-disc space-y-0.5 pl-5">
            {gaps.map((g) => (
              <li key={g.id}>
                <span className="font-medium">{PRIORITY[g.priority]}:</span> {g.text}
                {g.evidence && <span className="text-warning"> ({g.evidence})</span>}
              </li>
            ))}
          </ul>
        </div>
      )}

      {quant && quant.missing.length > 0 && (
        <details className="rounded-[14px] bg-muted p-4 text-[14px]">
          <summary className="cursor-pointer font-medium text-foreground">{quant.missing.length} poin belum ada angkanya</summary>
          <p className="mt-1 text-xs text-muted-foreground">
            Sumber lo nggak nyebut angkanya, jadi nggak ditambah. Kalau lo tau angka aslinya (jumlah user, persen, waktu yang dihemat), tulis di
            content-library.json portfolio lo, lalu bikin ulang.
          </p>
          <ul className="mt-2 list-disc space-y-0.5 pl-5 text-foreground">
            {quant.missing.map((b, i) => (
              <li key={i}>{b}</li>
            ))}
          </ul>
        </details>
      )}

      {report.changes.length > 0 && (
        <div className="rounded-[14px] bg-muted p-4">
          <div className="label">Yang disesuaikan buat loker ini</div>
          <ul className="list-disc space-y-0.5 pl-5 text-sm text-foreground">
            {report.changes.map((ch, i) => (
              <li key={i}>{ch}</li>
            ))}
          </ul>
        </div>
      )}

      <details>
        <summary className="cursor-pointer text-sm font-medium">Semua syarat ({report.spec.requirements.length})</summary>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-muted-foreground">
              <tr>
                <th className="py-1 pr-2">Status</th>
                <th className="py-1 pr-2">Jenis</th>
                <th className="py-1 pr-2">Syarat</th>
                <th className="py-1 pr-2">Kata kunci</th>
                <th className="py-1">Bukti</th>
              </tr>
            </thead>
            <tbody className="align-top">
              {report.spec.requirements.map((r) => {
                const row = byId.get(r.id);
                const status = r.status === "gap" ? "gap" : (row?.status ?? "?");
                return (
                  <tr key={r.id} className="border-t border-border">
                    <td className="py-1 pr-2">
                      <span
                        className={`badge ${
                          status === "ok" ? "bg-tone-green text-success" : status === "gap" ? "bg-tone-amber text-warning" : "bg-tone-red text-destructive"
                        }`}
                      >
                        {status === "ok" ? "Ada" : status === "gap" ? "Nggak punya" : "Belum ada"}
                      </span>
                    </td>
                    <td className="py-1 pr-2 text-muted-foreground">{PRIORITY[r.priority]}</td>
                    <td className="py-1 pr-2">{r.text}</td>
                    <td className="py-1 pr-2 font-mono">
                      {r.keywords.map((k) => (
                        <span key={k} className={row?.missing.includes(k) ? "text-destructive line-through" : ""}>
                          {k}{" "}
                        </span>
                      ))}
                    </td>
                    <td className="py-1 text-muted-foreground">{r.evidence}</td>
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
