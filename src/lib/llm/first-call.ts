import fs from "node:fs";
import path from "node:path";
import type { AssistantId } from "../config";
import { DATA_DIR } from "../db";
import { AssistantError } from "./cli";

/**
 * An assistant CLI renews an expired login during a call. When several processes (the web app, the
 * worker, `pnpm hunt`) renew the same login at the same moment, the provider can take that for a
 * stolen login and revoke it. So the first call after a pause goes alone: the others wait until it
 * has an answer, or until its renewal must be over.
 *
 * Files, not the database: `pnpm check` must work without a database, and all processes of one
 * install share the data folder. It cannot see CLIs that you run yourself outside TrackJob.
 */

/** A good answer this recent means that the login needs no renewal now. */
const IDLE_MS = 30 * 60_000;
/** A login is renewed at the start of a call. A CV can take 15 minutes, and nobody needs to wait for that. */
const ALONE_MS = 60_000;
/** Longer than any turn: whoever took this turn is gone. */
const STALE_MS = ALONE_MS + 30_000;

const file = (id: AssistantId, what: "ok" | "lock") => path.join(DATA_DIR, `assistant-${id}.${what}`);

/** Milliseconds since the file was written. Absolute: a corrected clock must not give a file from the future. */
function age(name: string): number {
  try {
    return Math.abs(Date.now() - fs.statSync(name).mtimeMs);
  } catch {
    return Infinity;
  }
}

const remove = (name: string) => {
  try {
    fs.rmSync(name, { force: true });
  } catch {}
};

function holderIsGone(lock: string): boolean {
  try {
    if (age(lock) > STALE_MS) return true;
    const pid = Number(fs.readFileSync(lock, "utf8"));
    if (!pid) return false; // Just made, the number is not in it yet.
    process.kill(pid, 0);
    return false;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "ESRCH";
  }
}

/** True when this call may go. A data folder that cannot be written must not stop the AI work. */
function takeTurn(lock: string): boolean {
  try {
    fs.writeFileSync(lock, String(process.pid), { flag: "wx" });
    return true;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") return true;
    if (holderIsGone(lock)) remove(lock);
    return false;
  }
}

export async function firstCallAlone<T>(id: AssistantId, work: () => Promise<T>, aloneMs = ALONE_MS): Promise<T> {
  const ok = file(id, "ok");
  const lock = file(id, "lock");
  const noteOk = () => {
    try {
      if (age(ok) > 60_000) fs.writeFileSync(ok, "");
    } catch {}
  };
  let alone = false;
  if (age(ok) > IDLE_MS) {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    } catch {}
    while (age(ok) > IDLE_MS && !(alone = takeTurn(lock))) await new Promise((r) => setTimeout(r, 200 + Math.random() * 200));
  }
  const endTurn = () => {
    if (alone) remove(lock);
    alone = false;
  };
  const timer = alone ? setTimeout(() => { noteOk(); endTurn(); }, aloneMs).unref() : undefined;
  try {
    const answer = await work();
    noteOk();
    return answer;
  } catch (e) {
    // After a new login the next call is a first call again.
    if (e instanceof AssistantError && e.kind === "login") remove(ok);
    throw e;
  } finally {
    clearTimeout(timer);
    endTurn();
  }
}
