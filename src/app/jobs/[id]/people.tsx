import { Check, ExternalLink, Loader2, Plus, Search, Undo2, X } from "lucide-react";
import { addContact, logContactMessage, removeContact, runTask, undoContactMessage, updateContactDetails } from "@/app/actions";
import { ActionButton, TaskForm } from "@/components/client";
import { CopyButton } from "@/components/cv-editor";
import { CompanyLogo, SectionHead, Steps, timeAgo } from "@/components/ui";
import { asRelation, asStep, CONNECT_NOTE_MAX, nextStep, OUTREACH_STEPS, peopleSearchLinks, readSuggestions, readThread, RELATIONS, type OutreachStep, type Relation } from "@/lib/outreach";
import type { ContactRow, JobRow } from "@/lib/types";
import { DialogButton } from "./dialogs";

const RELATION: Record<Relation, { short: string; long: string }> = {
  hr: { short: "HR atau recruiter", long: "HR atau recruiter" },
  leader: { short: "Calon atasan", long: "Calon atasan atau pimpinan" },
  peer: { short: "Rekan satu tim", long: "Orang di tim atau posisi yang mirip" },
};
const STEP: Record<OutreachStep, string> = { connect: "Ajak connect", opener: "Sapa", reply: "Balas", follow_up: "Ingetin" };
const STEP_KEYS = Object.keys(OUTREACH_STEPS) as OutreachStep[];
/** Same order as peopleSearchLinks. */
const SEARCH_LABEL = ["HR dan recruiter", "Calon atasan", "Pimpinan"];

export function People({ job, contacts, drafting }: { job: JobRow; contacts: ContactRow[]; drafting: number[] }) {
  return (
    <div className="min-w-0 space-y-3.5">
      <section className="card card-pad">
        <SectionHead title={`Cari orang di ${job.company}`} sub="Buka pencarian LinkedIn, pilih orangnya, lalu tambahkan di sini." />
        <div className="mt-4 flex flex-wrap gap-2">
          {peopleSearchLinks(job.company).map((l, i) => (
            <a key={l.url} href={l.url} target="_blank" rel="noreferrer" className="btn"><Search aria-hidden className="size-3.5" /> {SEARCH_LABEL[i] ?? l.label}</a>
          ))}
          <DialogButton className="btn btn-primary" button={<><Plus aria-hidden className="size-3.5" /> Tambah orang</>} title="Tambah orang" sub={`Orang di ${job.company} yang mau lo sapa`}>
            <form
              action={async (fd: FormData) => {
                "use server";
                await addContact(job.id, fd);
              }}
            >
              <ContactFields id="new" />
              <div className="mt-5 flex justify-end"><button className="btn btn-primary btn-lg">Simpan</button></div>
            </form>
          </DialogButton>
        </div>
      </section>
      {contacts.length === 0 && <p className="px-1 text-[14px] text-muted-foreground">{job.contact_name || job.contact_email ? `Kontak di Info: ${[job.contact_name, job.contact_email].filter(Boolean).join(", ")}. Tambahin orangnya di sini kalau mau dibikinin sapaan.` : "Belum ada orangnya. Mulai dari HR atau calon atasan lo. AI bikin saran sapaannya, lo sendiri yang ngirim di LinkedIn."}</p>}
      {contacts.map((c) => <ContactCard key={c.id} job={job} contact={c} drafting={drafting.includes(c.id)} />)}
    </div>
  );
}

function ContactFields({ contact, id }: { contact?: ContactRow; id: string }) {
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2 sm:gap-x-3.5">
        <div><label className="label" htmlFor={`${id}-name`}>Nama (wajib)</label><input id={`${id}-name`} name="name" defaultValue={contact?.name} required className="input" /></div>
        <div><label className="label" htmlFor={`${id}-title`}>Jabatan</label><input id={`${id}-title`} name="title" defaultValue={contact?.title ?? ""} placeholder="Misalnya Head of Engineering" className="input" /></div>
        <div>
          <label className="label" htmlFor={`${id}-relation`}>Siapa dia</label>
          <select id={`${id}-relation`} name="relation" defaultValue={contact ? asRelation(contact.relation) : "hr"} className="input">
            {(Object.keys(RELATIONS) as Relation[]).map((k) => <option key={k} value={k}>{RELATION[k].long}</option>)}
          </select>
        </div>
        <div><label className="label" htmlFor={`${id}-url`}>Link LinkedIn</label><input id={`${id}-url`} name="linkedin_url" defaultValue={contact?.linkedin_url ?? ""} className="input" /></div>
      </div>
      <div>
        <label className="label" htmlFor={`${id}-profile`}>Isi profilnya</label>
        <textarea id={`${id}-profile`} name="profile_text" defaultValue={contact?.profile_text ?? ""} rows={5} className="input" placeholder="Salin headline, About, pengalaman, dan 1 atau 2 postingan terbarunya. Makin lengkap, makin nyambung sapaannya." />
      </div>
    </div>
  );
}

function ContactCard({ job, contact, drafting }: { job: JobRow; contact: ContactRow; drafting: boolean }) {
  const thread = readThread(contact);
  const suggestions = readSuggestions(contact);
  const suggested = nextStep(thread);
  const id = `contact-${contact.id}`;
  const ask = async (fd: FormData) => {
    "use server";
    return runTask("outreach", { jobId: job.id, contactId: contact.id, step: asStep(fd.get("step")), context: String(fd.get("context") ?? "") });
  };

  return (
    <section className="card card-pad" aria-labelledby={id}>
      <div className="flex flex-wrap items-center gap-3">
        <CompanyLogo src={null} name={contact.name} size={42} />
        <div className="min-w-[min(100%,10rem)] flex-1">
          <h2 id={id} className="text-[16px] leading-[22px] font-semibold [overflow-wrap:anywhere]">{contact.name}</h2>
          <p className="text-[14px] leading-5 text-muted-foreground">{contact.title || RELATION[asRelation(contact.relation)].short} di {job.company}</p>
        </div>
        {contact.linkedin_url && <a href={contact.linkedin_url} target="_blank" rel="noreferrer" className="btn"><ExternalLink aria-hidden className="size-3.5" /> Buka LinkedIn</a>}
        <DialogButton button="Ubah" label={`Ubah ${contact.name}`} title={`Ubah ${contact.name}`}>
          <form
            action={async (fd: FormData) => {
              "use server";
              await updateContactDetails(contact.id, fd);
            }}
          >
            <ContactFields contact={contact} id={`edit-${contact.id}`} />
            <div className="mt-5 flex justify-end"><button className="btn btn-primary btn-lg">Simpan</button></div>
          </form>
          <ActionButton action={removeContact.bind(null, contact.id)} confirm={`Hapus ${contact.name} dan semua percakapannya?`} className="mt-2 inline-flex min-h-10 items-center gap-1.5 text-[14px] font-medium text-destructive hover:underline">
            <X aria-hidden className="size-3.5" /> Hapus orang ini
          </ActionButton>
        </DialogButton>
      </div>

      <div className="mt-4"><Steps label={`Sampai mana sama ${contact.name}`} steps={STEP_KEYS.map((k) => STEP[k])} at={STEP_KEYS.indexOf(suggested)} /></div>

      {thread.length > 0 && (
        <ol className="mt-4 space-y-3" aria-label="Percakapan">
          {thread.map((m, i) => (
            <li key={i} className={`flex ${m.from === "me" ? "justify-end" : ""}`}>
              <div className={`max-w-[85%] rounded-[16px] px-4 py-3 text-[14px] leading-5 whitespace-pre-line [overflow-wrap:anywhere] md:max-w-[60%] ${m.from === "me" ? "bg-foreground text-white" : "bg-muted"}`}>
                {m.text}
                <span className={`mt-1 block text-[12px] leading-4 ${m.from === "me" ? "text-white/70" : "text-muted-foreground"}`}>{m.from === "me" ? "Lo" : contact.name}, {timeAgo(m.at)}</span>
              </div>
            </li>
          ))}
          <li className="text-right"><ActionButton action={undoContactMessage.bind(null, contact.id)} className="btn btn-ghost"><Undo2 aria-hidden className="size-3.5" /> Hapus yang terakhir</ActionButton></li>
        </ol>
      )}

      {drafting ? (
        <p role="status" className="mt-4 flex items-center gap-2 rounded-[14px] bg-muted p-4 text-[14px]"><Loader2 aria-hidden className="size-4 animate-spin" /> Lagi nyiapin saran</p>
      ) : (
        suggestions?.options.map((o, i) => {
          const tooLong = suggestions.step === "connect" && o.text.length > CONNECT_NOTE_MAX;
          return (
            <div key={i} className="mt-4 rounded-[14px] border border-dashed border-border-strong p-4">
              <h3 className="text-[14px] leading-5 font-semibold">Saran: {STEP[suggestions.step].toLowerCase()} <span className="font-normal text-muted-foreground">{o.angle}</span></h3>
              <p className="mt-2 text-[14px] leading-[22px] whitespace-pre-line [overflow-wrap:anywhere]">{o.text}</p>
              {suggestions.step === "connect" && <p className={`mt-1 text-[13px] ${tooLong ? "text-destructive" : "text-muted-foreground"}`}>{o.text.length} dari {CONNECT_NOTE_MAX} huruf{tooLong ? ", kepanjangan buat LinkedIn" : ""}</p>}
              <div className="mt-3 flex flex-wrap gap-2">
                <CopyButton text={o.text} className="btn btn-primary" />
                <ActionButton action={logContactMessage.bind(null, contact.id, "me", o.text)}><Check aria-hidden className="size-3.5" /> Sudah gw kirim</ActionButton>
              </div>
            </div>
          );
        })
      )}
      {!drafting && suggestions?.tip && <p className="mt-2 text-[13px] text-muted-foreground">Berikutnya: {suggestions.tip}</p>}

      <TaskForm action={ask} className="mt-5 flex flex-wrap items-end gap-2 border-t border-border pt-4">
        <div className="max-md:w-full">
          <label className="label" htmlFor={`${id}-step`}>Saran buat</label>
          <select key={suggested} id={`${id}-step`} name="step" defaultValue={suggested} className="input md:w-44">
            {STEP_KEYS.map((k) => <option key={k} value={k}>{STEP[k]}{k === suggested ? " (berikutnya)" : ""}</option>)}
          </select>
        </div>
        <div className="min-w-48 flex-1">
          <label className="label" htmlFor={`${id}-context`}>Tambahan, boleh kosong</label>
          <input id={`${id}-context`} name="context" placeholder="Yang mau disebut atau dihindari" className="input" />
        </div>
        <button className="btn btn-lg" disabled={drafting}>{suggestions ? "Buat saran lain" : "Buat saran"}</button>
      </TaskForm>

      <form className="mt-4">
        <label className="label" htmlFor={`${id}-text`}>Catat pesan</label>
        <textarea id={`${id}-text`} name="text" rows={2} className="input" placeholder="Tempel balasan dia, atau pesan yang lo tulis sendiri" />
        <div className="mt-2 flex flex-wrap gap-2">
          <button
            className="btn"
            formAction={async (fd: FormData) => {
              "use server";
              await logContactMessage(contact.id, "them", String(fd.get("text") ?? ""));
            }}
          >
            Ini balasan dia
          </button>
          <button
            className="btn"
            formAction={async (fd: FormData) => {
              "use server";
              await logContactMessage(contact.id, "me", String(fd.get("text") ?? ""));
            }}
          >
            Ini pesan gw
          </button>
        </div>
      </form>
    </section>
  );
}
