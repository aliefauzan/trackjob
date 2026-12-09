import { ExternalLink } from "lucide-react";
import { setChecklist } from "@/app/actions";
import { Checklist } from "@/components/cv-editor";
import { Card } from "@/components/ui";
import type { PrepPack, PrepRow } from "@/lib/types";

const CATEGORY_TONE: Record<string, string> = {
  behavioral: "bg-violet-50 text-violet-700",
  technical: "bg-sky-50 text-sky-700",
  role: "bg-emerald-50 text-emerald-700",
  company: "bg-amber-50 text-amber-700",
  culture: "bg-pink-50 text-pink-700",
  salary: "bg-zinc-100 text-zinc-700",
};

export function PrepView({ row }: { row: PrepRow }) {
  const p = JSON.parse(row.content) as PrepPack;
  const done = JSON.parse(row.checklist_done) as number[];
  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Your prep checklist">
          <Checklist
            items={p.checklist}
            done={done}
            onChange={async (d) => {
              "use server";
              await setChecklist(row.id, d);
            }}
          />
        </Card>
        <Card title="Your 60-second pitch">
          <p className="text-sm leading-relaxed whitespace-pre-line text-zinc-700">{p.pitch}</p>
        </Card>
      </div>

      <Card title="Company research">
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-4 text-sm text-zinc-700">
            <p className="leading-relaxed">{p.company.overview}</p>
            <div>
              <div className="label">Business model</div>
              <p>{p.company.businessModel}</p>
            </div>
            <List label="Products" items={p.company.products} />
            <List label="Culture & values" items={p.company.cultureAndValues} />
          </div>
          <div className="space-y-4 text-sm text-zinc-700">
            {p.company.recentNews.length > 0 && (
              <div>
                <div className="label">Recent news (mention these!)</div>
                <ul className="space-y-2">
                  {p.company.recentNews.map((n, i) => (
                    <li key={i}>
                      <a href={n.url} target="_blank" rel="noreferrer" className="font-medium hover:underline">
                        {n.title}
                      </a>{" "}
                      <span className="text-xs text-zinc-500">{n.date}</span>
                      <div className="text-xs text-zinc-500">{n.why}</div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {p.company.techStack.length > 0 && (
              <div>
                <div className="label">Tech stack</div>
                <div className="flex flex-wrap gap-1">
                  {p.company.techStack.map((t) => (
                    <span key={t} className="badge bg-zinc-100 font-normal text-zinc-700">
                      {t}
                    </span>
                  ))}
                </div>
              </div>
            )}
            <List label="Competitors" items={p.company.competitors} />
            {p.company.sources.length > 0 && (
              <div>
                <div className="label">Sources</div>
                <ul className="space-y-0.5">
                  {p.company.sources.map((s) => (
                    <li key={s} className="truncate text-xs">
                      <a href={s} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-zinc-500 hover:text-zinc-900">
                        <ExternalLink className="size-3" /> {s}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      </Card>

      <Card title="The role">
        <div className="grid gap-6 text-sm text-zinc-700 lg:grid-cols-2">
          <div className="space-y-4">
            <p className="leading-relaxed">{p.role.whatTheyNeed}</p>
            <List label="Key requirements" items={p.role.keyRequirements} />
          </div>
          <div className="space-y-4">
            <List label="Your strengths for this role" items={p.role.yourStrengths} />
            {p.role.gapsAndHowToAddress.length > 0 && (
              <div>
                <div className="label">Gaps & how to address them</div>
                <ul className="space-y-2">
                  {p.role.gapsAndHowToAddress.map((g, i) => (
                    <li key={i}>
                      <span className="font-medium text-zinc-900">{g.gap}</span>
                      <div className="text-zinc-600">{g.approach}</div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      </Card>

      <Card title={`Likely questions (${p.likelyQuestions.length})`}>
        <div className="space-y-2">
          {p.likelyQuestions.map((q, i) => (
            <details key={i} className="group rounded-lg border border-zinc-200 px-4 py-3">
              <summary className="flex cursor-pointer list-none items-start gap-3">
                <span className={`badge mt-0.5 ${CATEGORY_TONE[q.category] ?? ""}`}>{q.category}</span>
                <span className="flex-1 text-sm font-medium">{q.question}</span>
                <span className="text-xs text-zinc-500 group-open:hidden">show answer</span>
              </summary>
              <div className="mt-3 space-y-2 pl-1 text-sm text-zinc-700">
                <div className="text-xs text-zinc-500">Why they ask: {q.whyTheyAsk}</div>
                <p className="leading-relaxed whitespace-pre-line">{q.suggestedAnswer}</p>
              </div>
            </details>
          ))}
        </div>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Questions to ask them">
          <ul className="list-disc space-y-1.5 pl-5 text-sm text-zinc-700">
            {p.questionsToAsk.map((q, i) => (
              <li key={i}>{q}</li>
            ))}
          </ul>
        </Card>
        <Card title="Salary">
          <p className="text-sm leading-relaxed whitespace-pre-line text-zinc-700">{p.salaryNotes}</p>
        </Card>
      </div>
    </div>
  );
}

function List({ label, items }: { label: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <div>
      <div className="label">{label}</div>
      <ul className="list-disc space-y-1 pl-5">
        {items.map((x, i) => (
          <li key={i}>{x}</li>
        ))}
      </ul>
    </div>
  );
}
