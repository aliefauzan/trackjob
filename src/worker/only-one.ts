import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

/**
 * One worker per database on this computer. A second one (`pnpm worker` next to `pnpm launch`) used to put the running
 * tasks of the first back in the queue and close its hunt. A socket holds the place: the system frees it when the
 * worker ends, also after a crash, which a file with a process number does not do.
 */
export function placeOf(databaseUrl: string): string {
  return path.join(os.tmpdir(), `trackjob-worker-${crypto.createHash("sha1").update(databaseUrl).digest("hex").slice(0, 12)}.sock`);
}

const listen = (place: string) =>
  new Promise<net.Server | null>((resolve, reject) => {
    const server = net.createServer((c) => c.end());
    server.once("error", (e: NodeJS.ErrnoException) => (e.code === "EADDRINUSE" ? resolve(null) : reject(e)));
    server.listen(place, () => {
      server.unref();
      resolve(server);
    });
  });

const answers = (place: string) =>
  new Promise<boolean>((resolve) => {
    const c = net.connect(place, () => {
      c.destroy();
      resolve(true);
    });
    c.once("error", () => resolve(false));
  });

/** Takes the place, or returns null when a live worker has it. */
export async function takePlace(place: string): Promise<net.Server | null> {
  const server = await listen(place);
  if (server || (await answers(place))) return server;
  // Left behind by a worker that crashed.
  fs.rmSync(place, { force: true });
  return listen(place);
}

/** Waits for the place, so this worker goes on when the other one stops. `waiting` is called once. */
export async function waitForPlace(place: string, waiting: () => void, everyMs = 2000): Promise<net.Server> {
  for (let first = true; ; first = false) {
    const server = await takePlace(place);
    if (server) return server;
    if (first) waiting();
    await new Promise((r) => setTimeout(r, everyMs));
  }
}
