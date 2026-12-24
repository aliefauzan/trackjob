import { expect, it } from "vitest";
import { setupCopy } from "./setup-copy";

it("knows the setup steps and lets a new one through", () => {
  expect(setupCopy({ label: "Connect an AI assistant" }).title).toBe("Pilih asisten AI");
  expect(setupCopy({ label: "Upload your master CV" }).button).toBe("Masukin CV");
  expect(setupCopy({ label: "Answer the common form questions (3 answered)" }).title).toBe("Jawab pertanyaan yang sering muncul");
  expect(setupCopy({ label: "Something new" })).toEqual({ title: "Something new", sub: "", button: "Buka" });
});
