import { describe, expect, it, vi } from "vitest";
import { answersRequestSchema, extensionRequestError } from "./extension";

vi.mock("./auth", () => ({ getCurrentUser: vi.fn() }));

const req = (headers: Record<string, string>) => new Request("https://tj.example.com/api/extension", { headers });

describe("extensionRequestError", () => {
  it("accepts the extension's own requests", () => {
    expect(extensionRequestError(req({ "x-trackjob-extension": "1" }))).toBeNull();
    expect(extensionRequestError(req({ "x-trackjob-extension": "1", origin: "chrome-extension://abcdefghijklmnop" }))).toBeNull();
  });

  it("rejects requests without the extension header", () => {
    expect(extensionRequestError(req({}))).toMatch(/extension/);
  });

  it("rejects web pages even if they send the header", () => {
    expect(extensionRequestError(req({ "x-trackjob-extension": "1", origin: "https://evil.example" }))).toMatch(/Origin/);
  });
});

describe("answersRequestSchema", () => {
  it("trims questions and drops nothing valid", () => {
    expect(answersRequestSchema.parse({ questions: ["  Email  "] }).questions).toEqual(["Email"]);
  });
  it("caps the batch size", () => {
    expect(answersRequestSchema.safeParse({ questions: Array(201).fill("q") }).success).toBe(false);
  });
});
