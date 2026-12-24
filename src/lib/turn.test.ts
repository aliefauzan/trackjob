import { describe, expect, it } from "vitest";
import { waitingOn, type TurnJob } from "./turn";

const now = new Date("2026-12-24T12:00:00Z");
const job = (p: Partial<TurnJob>): TurnJob => ({ stage: "applied", waiting_on: null, interview_at: null, next_action_at: null, contact_name: null, contact_email: null, ...p });
const past = "2026-12-20T00:00:00Z";
const future = "2027-01-05T00:00:00Z";

describe("waitingOn", () => {
  it("a value set by hand wins over every rule", () => {
    expect(waitingOn(job({ stage: "ready", waiting_on: "them" }), now)).toBe("them");
    expect(waitingOn(job({ waiting_on: "me" }), now)).toBe("me");
  });
  it("a ready application and a coming interview are mine", () => {
    expect(waitingOn(job({ stage: "ready" }), now)).toBe("me");
    expect(waitingOn(job({ stage: "interview_hr", interview_at: future }), now)).toBe("me");
  });
  it("an interview to come is mine, also when it was their turn before the invitation", () => {
    const invited = job({ stage: "assessment", waiting_on: "them", interview_at: future });
    expect(waitingOn(invited, now)).toBe("me");
    // Once it is over, it is their turn again.
    expect(waitingOn({ ...invited, interview_at: past }, now)).toBe("them");
  });
  it("an interview that started a moment ago is still mine", () => {
    const at = (min: number) => new Date(now.getTime() - min * 60_000).toISOString();
    expect(waitingOn(job({ stage: "interview_hr", interview_at: at(10) }), now)).toBe("me");
    expect(waitingOn(job({ stage: "interview_hr", interview_at: at(61) }), now)).toBe("them");
  });
  it("a test or interview past its date is mine; before it, theirs", () => {
    expect(waitingOn(job({ stage: "assessment", next_action_at: past }), now)).toBe("me");
    expect(waitingOn(job({ stage: "assessment", next_action_at: future }), now)).toBe("them");
  });
  it("an overdue follow-up is mine only when there is someone to write to", () => {
    expect(waitingOn(job({ next_action_at: past }), now)).toBe("them");
    expect(waitingOn(job({ next_action_at: past, contact_email: "hr@example.com" }), now)).toBe("me");
  });
  it("closed applications are never mine", () => {
    expect(waitingOn(job({ stage: "rejected", next_action_at: past, contact_name: "x" }), now)).toBe("them");
  });
});
