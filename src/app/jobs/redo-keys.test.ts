import { isValidElement, type ReactElement, type ReactNode } from "react";
import { expect, it, vi } from "vitest";
import type { ContactRow, DocumentRow, JobRow, PrepRow } from "@/lib/types";

/**
 * Editors, tick boxes and selects keep their state in the browser. When the AI makes a new version while the
 * page is open, they must start from that version.
 */
const m = vi.hoisted(() => ({ docs: [] as unknown[] }));
const act = async () => {};
vi.mock("@/app/actions", () => ({ addContact: act, logContactMessage: act, removeContact: act, runTask: act, saveDocument: act, setChecklist: act, undoContactMessage: act, updateContactDetails: act }));
vi.mock("@/lib/repo", () => ({ listDocuments: async () => m.docs, getMatch: () => ({ language: "id" }) }));
vi.mock("@/lib/settings", async () => {
  const { readConfig } = await vi.importActual<typeof import("@/lib/config")>("@/lib/config");
  return { getConfig: async (key: "llm") => readConfig(key, {}), safeJson: (s: string) => JSON.parse(s) };
});

const { Documents } = await import("./[id]/documents");
const { People } = await import("./[id]/people");
const { PrepView } = await import("@/components/prep-view");
const { Checklist, CvEditor } = await import("@/components/cv-editor");

type El = ReactElement<Record<string, unknown> & { children?: ReactNode }>;
/** The first element that fits, also inside the page's own (server) components. */
function find(node: unknown, fits: (e: El) => boolean): El | undefined {
  if (Array.isArray(node)) return node.map((n) => find(n, fits)).find(Boolean);
  if (!isValidElement(node)) return undefined;
  const el = node as El;
  if (fits(el)) return el;
  const own = typeof el.type === "function" && ["MadeCv", "ContactCard", "Preview"].includes(el.type.name);
  return find(own ? (el.type as (p: unknown) => unknown)(el.props) : Object.values(el.props), fits);
}

it("a new CV starts a new editor, and the preview has the headings of the PDF", async () => {
  const page = async (id: number, older: Partial<DocumentRow>[] = []) => {
    m.docs = [{ id, kind: "cv", content: JSON.stringify({ name: "Budi", skills: [{ category: "A", items: ["Go"] }] }), changes_json: "[]", pdf_path: null }, ...older] as DocumentRow[];
    return Documents({ job: { id: 1 } as JobRow, cvHome: "pdf", tailoring: false });
  };
  // Not by a key: that would take away what you were typing. The editor compares the versions (new-version.ts).
  const editor = async (id: number, created_at: string) => {
    m.docs = [{ ...m.docs[0] as object, id, created_at }];
    return find(await Documents({ job: { id: 1 } as JobRow, cvHome: "pdf", tailoring: false }), (e) => e.type === CvEditor);
  };
  await page(1);
  expect((await editor(1, "2026-12-01T00:00:00Z"))?.props.version).not.toBe((await editor(2, "2026-12-02T00:00:00Z"))?.props.version);
  expect((await editor(2, "2026-12-02T00:00:00Z"))?.key).toBeNull();
  expect(find(await page(1), (e) => e.type === "iframe")?.props.srcDoc).toContain("Keahlian Teknis");
  // "Versi yang udah lo ubah tetap kesimpan": so it must be there to open.
  const old = find(await page(2, [{ id: 1, kind: "cv", created_at: "2026-12-01T00:00:00Z", pdf_path: "/x/doc-1/a.pdf" }]), (e) => typeof e.type === "function" && e.type.name === "OldVersions");
  expect((old?.props.docs as DocumentRow[]).map((d) => d.id)).toEqual([1]);
});

it("ticks of the old interview pack do not move to the new one", () => {
  const key = (id: number) => find(PrepView({ row: { id, content: JSON.stringify({ checklist: ["Cek kamera"] }), checklist_done: "[]" } as PrepRow }), (e) => e.type === Checklist)?.key;
  expect(key(1)).not.toBe(key(2));
});

it("\"Saran buat\" moves on to the next step when a message is logged", () => {
  const key = (thread: object[]) => {
    const contact = { id: 1, name: "Rina", relation: "hr", thread_json: JSON.stringify(thread) } as ContactRow;
    return find(People({ job: { id: 1, company: "Acme" } as JobRow, contacts: [contact], drafting: [] }), (e) => e.type === "select" && e.props.name === "step")?.key;
  };
  expect(key([])).not.toBe(key([{ from: "them", text: "Halo", at: "2026-12-01T00:00:00Z" }]));
});

it("every form in Kontak keeps what was typed when it cannot be saved", () => {
  const contact = { id: 1, name: "Rina", relation: "hr", thread_json: "[]" } as ContactRow;
  const page = People({ job: { id: 1, company: "Acme" } as JobRow, contacts: [contact], drafting: [] });
  // A bare form with a server action is cleared when it is refused, and a lost connection takes the whole page with it.
  expect(find(page, (e) => e.type === "form" || "formAction" in e.props)).toBeUndefined();
});
