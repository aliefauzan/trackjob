import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";

vi.mock("@/app/actions", () => ({}));

import { NewJobForm } from "@/app/jobs/new/form";
import { CvUpload } from "@/app/profile/forms";
import { isTyping, Modal } from "./modal";

const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el);

it("the CV form keeps all three ways on the page, also while the AI reads", () => {
  for (const parsing of [false, true]) {
    const page = html(h(CvUpload, { parsing }));
    for (const field of ["file", "link", "text"]) expect(page).toContain(`name="${field}"`);
  }
});

it("the CV form says why the last CV was not read, and where to fix it", () => {
  const page = html(h(CvUpload, { parsing: false, failed: { text: "Codex belum login.", fix: { href: "/settings?tab=ai", label: "Buka Pengaturan" } } }));
  expect(page).toContain("Codex belum login.");
  expect(page).toContain('href="/settings?tab=ai"');
});

it("a new job does not promise an AI rating without a CV", () => {
  expect(html(h(NewJobForm, { hasCv: true }))).toContain("Hasilnya muncul sekitar 1 menit");
  const page = html(h(NewJobForm, { hasCv: false }));
  expect(page).not.toContain("Hasilnya muncul sekitar 1 menit");
  expect(page).toContain('aria-checked="false"');
  expect(page).toContain('href="/profile"');
});

it("a dialog does not take over centered text from the page around it", () => {
  expect(html(h(Modal, { open: true, onClose: () => {}, title: "x", children: null }))).toMatch(/<dialog[^>]*class="[^"]*\btext-left\b/);
});

it("only written text keeps a dialog open on a tap next to it", () => {
  const el = (tagName: string, type = "") => ({ tagName, type }) as unknown as HTMLElement;
  expect([el("TEXTAREA"), el("INPUT", "text")].map(isTyping)).toEqual([true, true]);
  expect([el("INPUT", "radio"), el("INPUT", "checkbox"), el("SELECT")].map(isTyping)).toEqual([false, false, false]);
});
