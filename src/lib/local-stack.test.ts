import { describe, expect, it } from "vitest";
import { choosePort, type PortOwner } from "./local-stack";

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
