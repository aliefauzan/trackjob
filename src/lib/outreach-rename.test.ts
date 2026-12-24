import { expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ contact: { id: 1, job_id: 1, name: "Sari", relation: "hr", thread_json: "[]" } as Record<string, unknown> }));
vi.mock("./repo", () => ({ getContact: async () => ({ ...m.contact }), getJob: async () => ({ id: 1 }), getMatch: () => null, updateContact: async (_id: number, patch: object) => void Object.assign(m.contact, patch) }));
vi.mock("./settings", () => ({ getConfig: async () => ({}), getProfile: async () => ({ cv: { name: "Budi" } }), setProfile: vi.fn(), safeJson: JSON.parse }));
vi.mock("./llm/prompts", () => ({
  writeOutreach: async ({ contact }: { contact: { name: string } }) => {
    m.contact.name = "Rina";
    return { options: [{ text: `Halo ${contact.name}`, angle: "" }], tip: "" };
  },
}));

import { outreach } from "./pipeline";

it("drafts for a person who was renamed while they were written greet the new name", async () => {
  await outreach(1, "opener", "");
  expect(m.contact.suggestions_json).toContain("Halo Rina");
});
