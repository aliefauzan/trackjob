import { ExternalLink, Loader2, Search, Trash2, Undo2 } from "lucide-react";
import { addContact, logContactMessage, removeContact, runTask, undoContactMessage, updateContactDetails } from "@/app/actions";
import { ActionButton } from "@/components/client";
import { CopyButton } from "@/components/cv-editor";
import { Card, Empty, timeAgo } from "@/components/ui";
import {
  asRelation,
  asStep,
  CONNECT_NOTE_MAX,
  nextStep,
  OUTREACH_STEPS,
  peopleSearchLinks,
  readSuggestions,
  readThread,
  RELATIONS,
} from "@/lib/outreach";
import type { ContactRow, JobRow } from "@/lib/types";

const RELATION_LABEL = { hr: "HR", leader: "Leader", peer: "Peer" } as const;

export function People({ job, contacts, drafting }: { job: JobRow; contacts: ContactRow[]; drafting: number[] }) {
  return (
    <>
      <Card title={`Find people at ${job.company}`}>
        <p className="text-sm text-zinc-600">
          Reach the HR team and the leaders above this role with small talk first, not a job ask. Open a search, pick a person, then copy their
          headline, About, experience and a recent post into the form below. TrackJob drafts the messages; you send each one yourself on LinkedIn.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {peopleSearchLinks(job.company).map((l) => (
            <a key={l.label} href={l.url} target="_blank" rel="noreferrer" className="btn btn-sm">
              <Search className="size-3" /> {l.label}
            </a>
          ))}
        </div>
      </Card>

      <Card title="Add a person">
        <form
          action={async (fd: FormData) => {
            "use server";
            await addContact(job.id, fd);
          }}
        >
          <ContactFields />
          <button className="btn btn-primary mt-3">Add person</button>
        </form>
      </Card>

      {contacts.length === 0 ? (
        <Empty>No people yet. Add HR or a team leader to start a conversation.</Empty>
      ) : (
        contacts.map((c) => <ContactCard key={c.id} job={job} contact={c} drafting={drafting.includes(c.id)} />)
      )}
    </>
  );
}

function ContactFields({ contact }: { contact?: ContactRow }) {
  return (
    <div className="space-y-2">
      <div className="grid gap-2 sm:grid-cols-2">
        <input name="name" aria-label="Name" defaultValue={contact?.name} placeholder="Name" className="input" required />
        <input name="title" aria-label="Job title" defaultValue={contact?.title ?? ""} placeholder="Title, e.g. Head of Engineering" className="input" />
        <select name="relation" aria-label="Relation to this job" defaultValue={contact ? asRelation(contact.relation) : "hr"} className="input">
          {Object.entries(RELATIONS).map(([k, desc]) => (
            <option key={k} value={k}>
              {desc}
            </option>
          ))}
        </select>
        <input name="linkedin_url" aria-label="LinkedIn profile URL" defaultValue={contact?.linkedin_url ?? ""} placeholder="LinkedIn profile URL" className="input" />
      </div>
      <textarea aria-label="About this person"
        name="profile_text"
        defaultValue={contact?.profile_text ?? ""}
        rows={5}
        className="input"
        placeholder="Paste their headline, About, experience and a recent post or two. Small talk is only as good as what's here."
      />
    </div>
  );
}

function ContactCard({ job, contact, drafting }: { job: JobRow; contact: ContactRow; drafting: boolean }) {
  const thread = readThread(contact);
  const suggestions = readSuggestions(contact);
  const suggested = nextStep(thread);
  const relation = asRelation(contact.relation);

  return (
    <Card
      title={
        <span className="flex flex-wrap items-center gap-2">
          {contact.name}
          <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[11px] font-medium text-zinc-600">{RELATION_LABEL[relation]}</span>
          {contact.title && <span className="text-xs font-normal text-zinc-500">{contact.title}</span>}
        </span>
      }
      action={
        <div className="flex items-center gap-1">
          {contact.linkedin_url && (
            <a href={contact.linkedin_url} target="_blank" rel="noreferrer" className="btn btn-sm btn-ghost">
              <ExternalLink className="size-3" /> Profile
            </a>
          )}
          <ActionButton action={removeContact.bind(null, contact.id)} className="btn btn-sm btn-ghost" confirm={`Remove ${contact.name} and the conversation?`}>
            <Trash2 className="size-3" />
          </ActionButton>
        </div>
      }
    >
      {/* Conversation so far */}
      {thread.length > 0 && (
        <div className="mb-4 space-y-2">
          {thread.map((m, i) => (
            <div key={i} className={`flex ${m.from === "me" ? "justify-end" : "justify-start"}`}>
              <div
                className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm whitespace-pre-line ${
                  m.from === "me" ? "bg-emerald-50 text-emerald-950" : "bg-zinc-100 text-zinc-800"
                }`}
              >
                {m.text}
                <div className="mt-1 text-[10px] text-zinc-500">
                  {m.from === "me" ? "You" : contact.name} · {timeAgo(m.at)}
                </div>
              </div>
            </div>
          ))}
          <div className="text-right">
            <ActionButton action={undoContactMessage.bind(null, contact.id)} className="btn btn-sm btn-ghost">
              <Undo2 className="size-3" /> Undo last
            </ActionButton>
          </div>
        </div>
      )}

      {/* Drafts */}
      {drafting ? (
        <div className="mb-4 flex items-center gap-2 rounded-lg bg-zinc-50 p-3 text-sm text-zinc-600">
          <Loader2 className="size-4 animate-spin" /> Drafting small talk…
        </div>
      ) : (
        suggestions && (
          <div className="mb-4 space-y-2 rounded-lg border border-emerald-100 bg-emerald-50/40 p-3">
            <div className="text-xs font-medium tracking-wide text-emerald-800 uppercase">Suggested {OUTREACH_STEPS[suggestions.step]}</div>
            {suggestions.options.map((o, i) => {
              const tooLong = suggestions.step === "connect" && o.text.length > CONNECT_NOTE_MAX;
              return (
                <div key={i} className="rounded-lg border border-zinc-200 bg-white p-3">
                  <p className="text-sm leading-relaxed whitespace-pre-line text-zinc-800">{o.text}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <span className="text-xs text-zinc-500">{o.angle}</span>
                    {suggestions.step === "connect" && (
                      <span className={`text-xs ${tooLong ? "text-red-600" : "text-zinc-500"}`}>
                        {o.text.length}/{CONNECT_NOTE_MAX}
                      </span>
                    )}
                    <span className="ml-auto flex gap-2">
                      <CopyButton text={o.text} />
                      <ActionButton action={logContactMessage.bind(null, contact.id, "me", o.text)} className="btn btn-primary">
                        I sent this
                      </ActionButton>
                    </span>
                  </div>
                </div>
              );
            })}
            {suggestions.tip && <p className="text-xs text-emerald-900">Next: {suggestions.tip}</p>}
          </div>
        )
      )}

      {/* Ask for drafts */}
      <form
        action={async (fd: FormData) => {
          "use server";
          await runTask("outreach", {
            jobId: job.id,
            contactId: contact.id,
            step: asStep(fd.get("step")),
            context: String(fd.get("context") ?? ""),
          });
        }}
        className="flex flex-wrap items-center gap-2"
      >
        <select name="step" defaultValue={suggested} className="input w-auto">
          {Object.entries(OUTREACH_STEPS).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
              {k === suggested ? " (next)" : ""}
            </option>
          ))}
        </select>
        <input name="context" placeholder="Optional: anything to mention or avoid" className="input min-w-48 flex-1" />
        <button className="btn" disabled={drafting}>
          Suggest messages
        </button>
      </form>

      {/* Log what happened on LinkedIn */}
      <form className="mt-3 space-y-2">
        <textarea name="text" rows={2} className="input" placeholder="Paste their reply, or a message you wrote yourself" />
        <div className="flex gap-2">
          <button
            className="btn btn-sm"
            formAction={async (fd: FormData) => {
              "use server";
              await logContactMessage(contact.id, "them", String(fd.get("text") ?? ""));
            }}
          >
            They replied
          </button>
          <button
            className="btn btn-sm btn-ghost"
            formAction={async (fd: FormData) => {
              "use server";
              await logContactMessage(contact.id, "me", String(fd.get("text") ?? ""));
            }}
          >
            I sent this
          </button>
        </div>
      </form>

      <details className="mt-4">
        <summary className="cursor-pointer text-xs text-zinc-500">Edit details and profile text</summary>
        <form
          action={async (fd: FormData) => {
            "use server";
            await updateContactDetails(contact.id, fd);
          }}
          className="mt-3"
        >
          <ContactFields contact={contact} />
          <button className="btn btn-sm mt-3">Save</button>
        </form>
      </details>
    </Card>
  );
}
