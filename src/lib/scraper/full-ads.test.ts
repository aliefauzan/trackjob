import { describe, expect, it } from "vitest";
import { closedReason } from "./full-ads";

describe("closedReason", () => {
  it("treats a missing page as removed", () => {
    expect(closedReason(404, "404 Page Not Found | Jobstreet", "We couldn’t find that page")).toBe("posting removed");
    expect(closedReason(410, "", "")).toBe("posting removed");
  });

  it("reads Glints' closed title", () => {
    expect(closedReason(200, "iOS Developer Jobs at Asian Technology Solutions, (Closed) | Glints", "")).toBe("no longer accepting applications");
  });

  it("reads closed wording in English and Indonesian", () => {
    expect(closedReason(200, "", "Backend Golang\nThis job was closed\nNot Disclosed")).toBe("no longer accepting applications");
    expect(closedReason(200, "", "Junior Software Engineer\nLowongan ini telah ditutup")).toBe("no longer accepting applications");
    expect(closedReason(200, "", "Lowongan sudah ditutup")).toBe("no longer accepting applications");
    expect(closedReason(200, "Data Analyst Intern Job - Jobstreet", "This job is no longer advertised")).toBe("no longer accepting applications");
  });

  it("leaves an open posting alone", () => {
    expect(closedReason(200, "Backend Developer Jobs at Acme | Glints", "We work closely with the product team.")).toBeNull();
  });
});
