import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ job: {} as Record<string, unknown>, updateJob: vi.fn(async () => {}), addContact: vi.fn(async () => 3) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/db", () => ({ getDb: vi.fn(), UPLOAD_DIR: "/tmp", CV_DIR: "/tmp", DATA_DIR: "/tmp", BROWSER_PROFILE_DIR: "/tmp" }));
vi.mock("@/lib/repo", () => ({ getJob: async () => m.job, updateJob: m.updateJob, addContact: m.addContact, getContact: async () => ({ id: 3, job_id: 7, name: "Rina" }), deleteContact: async () => {} }));

const { addContact, removeContact } = await import("./actions");
const rina = () => {
  const f = new FormData();
  f.set("name", "Rina");
  return f;
};
beforeEach(() => {
  vi.clearAllMocks();
  m.job = { id: 7, contact_name: null, contact_email: null };
});

it("a person added in Kontak makes the follow-up possible", async () => {
  await addContact(7, rina());
  expect(m.updateJob).toHaveBeenCalledWith(7, { contact_name: "Rina" });
});

it("keeps a contact that is there, and takes off only its own", async () => {
  m.job = { id: 7, contact_name: "Budi", contact_email: null };
  await addContact(7, rina());
  await removeContact(3);
  expect(m.updateJob).not.toHaveBeenCalled();
  m.job.contact_name = "Rina";
  await removeContact(3);
  expect(m.updateJob).toHaveBeenCalledWith(7, { contact_name: null });
});

it("says that a LinkedIn link is wrong instead of leaving it out", async () => {
  const f = rina();
  f.set("linkedin_url", "bukan link");
  expect(await addContact(7, f)).toEqual({ ok: false, error: expect.stringContaining("Link LinkedIn") });
  expect(m.addContact).not.toHaveBeenCalled();
  f.set("linkedin_url", "linkedin.com/in/rina-contoh");
  expect(await addContact(7, f)).toBeUndefined();
  expect(m.addContact).toHaveBeenCalledWith(expect.objectContaining({ linkedin_url: "https://linkedin.com/in/rina-contoh" }));
});
