import net from "node:net";
import { describe, expect, it } from "vitest";
import { choosePort, databaseOpenToNetwork, type PortOwner } from "./local-stack";

const owners = (map: Record<number, PortOwner>) => (port: number) => map[port] ?? "free";

describe("choosePort", () => {
  it("uses the wanted port when nobody listens", () => {
    expect(choosePort(3000, owners({}))).toEqual({ port: 3000, running: false });
  });
  it("finds the app that already runs", () => {
    expect(choosePort(3000, owners({ 3000: "this-app" }))).toEqual({ port: 3000, running: true });
  });
  it("does not take another project on 3000 for TrackJob", () => {
    expect(choosePort(3000, owners({ 3000: "other" }))).toEqual({ port: 3001, running: false });
  });
  it("finds the app again on the port it moved to", () => {
    expect(choosePort(3000, owners({ 3000: "other", 3001: "this-app" }))).toEqual({ port: 3001, running: true });
  });
  it("gives up when every port is taken", () => {
    expect(choosePort(3000, () => "other")).toBeNull();
  });
});

describe("databaseOpenToNetwork", () => {
  it("notices a local database that also answers on a network address", async () => {
    const server = net.createServer().listen(0, "127.0.0.1");
    await new Promise((r) => server.once("listening", r));
    const { port } = server.address() as net.AddressInfo;
    const url = `postgresql://u:p@127.0.0.1:${port}/db`;
    expect(await databaseOpenToNetwork(url, ["127.0.0.1"])).toBe(true);
    expect(await databaseOpenToNetwork(url, [])).toBe(false);
    // A hosted database is somebody else's to protect.
    expect(await databaseOpenToNetwork(`postgresql://u:p@db.example.com:${port}/db`, ["127.0.0.1"])).toBe(false);
    await new Promise((r) => server.close(r));
    expect(await databaseOpenToNetwork(url, ["127.0.0.1"])).toBe(false);
  });
});
