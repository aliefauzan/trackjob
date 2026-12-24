import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ others: [] as { name: string }[], job: {} as Record<string, unknown>, updateJob: vi.fn(async () => {}), updateContact: vi.fn(async () => {}), addContact: vi.fn(async () => 3) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/db", () => ({ getDb: vi.fn(), UPLOAD_DIR: "/tmp", CV_DIR: "/tmp", DATA_DIR: "/tmp", BROWSER_PROFILE_DIR: "/tmp" }));
vi.mock("@/lib/repo", () => ({ getJob: async () => m.job, updateJob: m.updateJob, addContact: m.addContact, getContact: async () => ({ id: 3, job_id: 7, name: "Rina" }), deleteContact: async () => {}, updateContact: m.updateContact, listContacts: async () => m.others }));

const { addContact, removeContact, updateContactDetails } = await import("./actions");
const rina = () => {
  const f = new FormData();
  f.set("name", "Rina");
  return f;
};
beforeEach(() => {
  vi.clearAllMocks();
  m.others = [];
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

it("a corrected name also changes in Info, unless Info names someone else", async () => {
  const f = new FormData();
  f.set("name", "Rina Contoh");
  m.job.contact_name = "Budi";
  await updateContactDetails(3, f);
  expect(m.updateJob).not.toHaveBeenCalled();
  m.job.contact_name = "Rina";
  await updateContactDetails(3, f);
  expect(m.updateJob).toHaveBeenCalledWith(7, { contact_name: "Rina Contoh" });
});

it("drafts for the old name go with it, and stay after any other change", async () => {
  await updateContactDetails(3, rina());
  expect(m.updateContact).toHaveBeenLastCalledWith(3, expect.not.objectContaining({ suggestions_json: null }));
  const f = rina();
  f.set("name", "Rini");
  await updateContactDetails(3, f);
  expect(m.updateContact).toHaveBeenLastCalledWith(3, expect.objectContaining({ name: "Rini", suggestions_json: null }));
});

it("with someone else still in Kontak, the follow-up goes to them", async () => {
  m.job.contact_name = "Rina";
  m.others = [{ name: "Citra" }];
  await removeContact(3);
  expect(m.updateJob).toHaveBeenCalledWith(7, { contact_name: "Citra" });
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
