import { describe, expect, it } from "vitest";
import { gigQueries, isN8nHiringTopic, mapGigResult } from "./gigs";

const r = (url: string, title: string, text = "", published: string | null = "2026-11-20T00:00:00.000Z") => ({ url, title, text, published });

describe("mapGigResult", () => {
  it("maps a LinkedIn hiring post with its author", () => {
    const j = mapGigResult(
      r("https://www.linkedin.com/posts/shweta-mahtani_looking-for-an-ai-automation-specialist-activity-7519256723000000000-AbCd?utm_source=x", "Looking for an AI Automation Specialist! | Shweta Mahtani", "Comment or message me with your n8n experience and rate. Remote, freelance."),
      "q",
    );
    expect(j).toMatchObject({
      source: "linkedinpost",
      external_id: "7519256723000000000",
      company: "Shweta Mahtani",
      title: "Looking for an AI Automation Specialist!",
      url: "https://www.linkedin.com/posts/shweta-mahtani_looking-for-an-ai-automation-specialist-activity-7519256723000000000-AbCd",
      location: "Remote (see post)",
      employment_type: "Freelance / contract",
      posted_at: "2026-11-20T00:00:00.000Z",
    });
  });

  it("takes the author from the last title part", () => {
    const j = mapGigResult(r("https://www.linkedin.com/posts/usama_hiring-activity-7528872699515969538-GIyw", "We’re Hiring: Backend Python Engineer | Remote | Paid in USD | Usama Aslam", "Backend Python"), "q");
    expect(j).toMatchObject({ company: "Usama Aslam", title: "We’re Hiring: Backend Python Engineer | Remote | Paid in USD" });
  });

  it("maps a Reddit [Hiring] post", () => {
    const j = mapGigResult(r("https://www.reddit.com/r/forhire/comments/1xjln57/hiring_backend_devops_engineer/", "[Hiring] Backend + DevOps Engineer | Fully Remote : r/forhire", "Python, AWS"), "q");
    expect(j).toMatchObject({ source: "reddit", external_id: "1xjln57", company: "r/forhire", title: "[Hiring] Backend + DevOps Engineer | Fully Remote" });
  });

  it("drops people offering themselves, other sites and non-tech posts", () => {
    expect(mapGigResult(r("https://www.reddit.com/r/forhire/comments/abc/x/", "[For Hire] n8n developer available"), "q")).toBeNull();
    expect(mapGigResult(r("https://laborx.com/gigs/i-will-build-an-n8n-workflow", "I will build an n8n workflow"), "q")).toBeNull();
    expect(mapGigResult(r("https://www.linkedin.com/posts/a_b-activity-1", "We're hiring a barista | Cafe", "Join our cafe"), "q")).toBeNull();
    expect(mapGigResult(r("https://www.linkedin.com/jobs/view/123", "Hiring backend developer"), "q")).toBeNull();
  });
});

describe("isN8nHiringTopic", () => {
  it("keeps [HIRING] topics only", () => {
    expect(isN8nHiringTopic("[HIRING] AI Automation Engineer (n8n + AI agents)")).toBe(true);
    expect(isN8nHiringTopic("[For Hire] n8n + AI automations")).toBe(false);
    expect(isN8nHiringTopic("[Available] n8n engineer")).toBe(false);
    expect(isN8nHiringTopic("Free workflow: lead enrichment")).toBe(false);
  });
});

describe("gigQueries", () => {
  it("searches LinkedIn posts, open calls and Reddit per keyword", () => {
    expect(gigQueries(["n8n developer"], new Date("2026-11-23T00:00:00Z"))).toEqual([
      "site:linkedin.com/posts hiring n8n developer freelance contract November 2026",
      "looking for n8n developer comment or message me November 2026",
      "site:reddit.com [Hiring] n8n developer remote November 2026",
      "site:linkedin.com/posts lowongan n8n developer Indonesia November 2026",
    ]);
  });
});
