import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { placeOf, takePlace, waitForPlace } from "./only-one";

const place = path.join(os.tmpdir(), `tj-test-${process.pid}.sock`);
afterEach(() => fs.rmSync(place, { force: true }));

describe("one worker per database", () => {
  it("keeps a second worker waiting until the first one stops", async () => {
    const first = await takePlace(place);
    expect(first).not.toBeNull();
    expect(await takePlace(place)).toBeNull();
    const waiting = vi.fn();
    const second = waitForPlace(place, waiting, 10);
    await new Promise((r) => setTimeout(r, 50));
    expect(waiting).toHaveBeenCalledTimes(1);
    first!.close();
    (await second).close();
  });
  it("takes the place that a crashed worker left behind", async () => {
    fs.writeFileSync(place, "");
    const server = await takePlace(place);
    expect(server).not.toBeNull();
    server!.close();
  });
  it("is a place per database", () => {
    expect(placeOf("postgres://a/1")).not.toBe(placeOf("postgres://a/2"));
  });
});
