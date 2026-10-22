import { describe, expect, it } from "vitest";
import {
  appendMessage,
  asRelation,
  asStep,
  cleanProfileUrl,
  nextStep,
  peopleSearchLinks,
  readSuggestions,
  readThread,
  type ThreadMessage,
} from "./outreach";

const at = "2026-10-22T10:00:00.000Z";
const me = (text: string): ThreadMessage => ({ from: "me", text, at });
const them = (text: string): ThreadMessage => ({ from: "them", text, at });

describe("nextStep", () => {
  it("starts with a connection note", () => {
    expect(nextStep([])).toBe("connect");
  });

  it("opens small talk after the only message so far was the note", () => {
    expect(nextStep([me("Hi, loved your talk on mobile CI")])).toBe("opener");
  });

  it("replies whenever they spoke last", () => {
    expect(nextStep([me("note"), them("Thanks for connecting!")])).toBe("reply");
    expect(nextStep([me("note"), me("opener"), them("Sure")])).toBe("reply");
  });

  it("follows up when my messages are unanswered", () => {
    expect(nextStep([me("note"), me("opener")])).toBe("follow_up");
    expect(nextStep([me("note"), them("hey"), me("reply")])).toBe("follow_up");
  });
});

describe("thread storage", () => {
  it("appends trimmed messages and ignores blanks", () => {
    const thread = appendMessage([], "me", "  Hello  ", at);
    expect(thread).toEqual([{ from: "me", text: "Hello", at }]);
    expect(appendMessage(thread, "them", "   ")).toBe(thread);
  });

  it("reads a stored thread and survives bad JSON", () => {
    expect(readThread({ thread_json: JSON.stringify([them("Hi")]) })).toEqual([them("Hi")]);
    expect(readThread({ thread_json: "not json" })).toEqual([]);
    expect(readThread({ thread_json: JSON.stringify([{ from: "bot", text: "x", at }]) })).toEqual([]);
  });

  it("reads stored suggestions only when they match the shape", () => {
    const stored = { step: "opener", at, tip: "Ask about the team", options: [{ text: "Hi", angle: "their post" }] };
    expect(readSuggestions({ suggestions_json: JSON.stringify(stored) })).toEqual(stored);
    expect(readSuggestions({ suggestions_json: JSON.stringify({ ...stored, step: "spam" }) })).toBeNull();
    expect(readSuggestions({ suggestions_json: null })).toBeNull();
  });
});

describe("form parsing", () => {
  it("falls back to HR for unknown relations and null for unknown steps", () => {
    expect(asRelation("leader")).toBe("leader");
    expect(asRelation("ceo")).toBe("hr");
    expect(asStep("reply")).toBe("reply");
    expect(asStep("toString")).toBeNull();
    expect(asStep(null)).toBeNull();
  });

  it("keeps only http(s) profile links", () => {
    expect(cleanProfileUrl("linkedin.com/in/jane")).toBe("https://linkedin.com/in/jane");
    expect(cleanProfileUrl("https://www.linkedin.com/in/jane/")).toBe("https://www.linkedin.com/in/jane/");
    expect(cleanProfileUrl("javascript:alert(1)")).toBeNull();
    expect(cleanProfileUrl("  ")).toBeNull();
  });
});

describe("peopleSearchLinks", () => {
  it("builds encoded LinkedIn people searches for the company", () => {
    const links = peopleSearchLinks("PT Maju & Jaya");
    expect(links.map((l) => l.label)).toEqual(["HR & recruiters", "Hiring managers", "Leadership"]);
    for (const l of links) {
      expect(l.url.startsWith("https://www.linkedin.com/search/results/people/?keywords=PT%20Maju%20%26%20Jaya%20")).toBe(true);
    }
  });
});
