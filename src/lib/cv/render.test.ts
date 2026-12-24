import { describe, expect, it } from "vitest";
import { cvSchema } from "../types";
import { renderCvHtml } from "./render";

const cv = cvSchema.parse({
  name: "Jane Doe",
  contact: { email: "jane@example.com", phone: "+62 800", links: [{ label: "GitHub", url: "https://github.com/jane" }] },
  summary: "Backend engineer.",
  experience: [{ company: "Acme", title: "Engineer", location: "Jakarta", start: "Jan 2025", end: "Present", bullets: ["Built <APIs>"], tech: ["Go", "Postgres"] }],
  education: [{ school: "Uni", degree: "BSc Informatics", location: "Bandung", start: "2021", end: "2025", details: ["Thesis: Autoscaling"] }],
  projects: [{ name: "Tool – CLI (2026)", url: "https://github.com/jane/tool", description: "Does things." }],
  skills: [{ category: "Languages", items: ["Go", "Python"] }],
  achievements: ["Top 10 – Hackathon (2025)"],
});

describe("renderCvHtml (Google Docs layout)", () => {
  const html = renderCvHtml(cv);

  it("puts org + grey location and italic role + dates on two-column rows", () => {
    expect(html).toContain('<div class="row org"><span>Acme</span><span>Jakarta</span></div>');
    expect(html).toContain('<div class="row role"><span>Engineer</span><span>Jan 2025 - Present</span></div>');
    expect(html).toContain('<div class="row org"><span>Uni</span><span>Bandung</span></div>');
  });

  it("uses the Docs section names and a Technologies line", () => {
    for (const h of ["Work Experiences", "Education", "Selected Projects", "Technical Skills", "Achievements"]) expect(html).toContain(`<h2>${h}</h2>`);
    expect(html).toContain("<b>Technologies:</b> Go, Postgres");
  });

  it("bolds labels: colon stays bold, dash stays plain", () => {
    expect(html).toContain("<b>Thesis:</b> Autoscaling");
    expect(html).toContain("<b>Top 10</b> – Hackathon (2025)");
  });

  it("links projects with a check mark and keeps the year outside the bold name", () => {
    expect(html).toContain('<b>Tool – CLI</b> <a class="check" href="https://github.com/jane/tool">✔</a> (2026)<br>Does things.');
  });

  it("lists the points of a project one by one, not as one paragraph", () => {
    const html = renderCvHtml({ ...cv, projects: [{ ...cv.projects[0], description: "Lead · 2026", bullets: ["Built <A>", "Cut B by 40%"] }] });
    expect(html).toContain("(2026)<br>Lead · 2026<ul><li>Built &lt;A&gt;</li><li>Cut B by 40%</li></ul></li>");
  });

  it("puts the city first in the contact line", () => {
    expect(renderCvHtml({ ...cv, contact: { ...cv.contact, location: "Denpasar, Bali" } })).toContain('<div class="contact">Denpasar, Bali<span class="sep"> | </span>+62 800');
  });

  it("separates contact items with grey bars and escapes text", () => {
    expect(html).toContain('+62 800<span class="sep"> | </span><a href="mailto:jane@example.com">');
    expect(html).toContain("Built &lt;APIs&gt;");
  });
});
