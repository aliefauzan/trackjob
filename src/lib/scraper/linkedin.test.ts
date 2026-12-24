import { afterEach, describe, expect, it, vi } from "vitest";
import { searchConfigSchema, type SearchConfig } from "../config";
import { agoToDate, agoToTimestamp, buildSearchUrl, fetchDetail, htmlToText, RateLimitedError, searchPage } from "./linkedin";

const cfg = (over: Partial<SearchConfig> = {}): SearchConfig => searchConfigSchema.parse(over);

const SEARCH_HTML = `
<ul>
  <li>
    <div class="base-card" data-entity-urn="urn:li:jobPosting:4312345678">
      <a class="base-card__full-link" href="https://www.linkedin.com/jobs/view/ios-developer-at-acme-4312345678?refId=abc&trackingId=xyz">iOS Developer</a>
      <div class="base-search-card__info">
        <h3 class="base-search-card__title"> iOS   Developer </h3>
        <h4 class="base-search-card__subtitle"><a href="https://www.linkedin.com/company/acme?trk=public_jobs">Acme Corp</a></h4>
        <span class="job-search-card__location">Bali, Indonesia</span>
        <time class="job-search-card__listdate" datetime="2026-10-10">2 days ago</time>
      </div>
      <img data-delayed-url="https://media.licdn.com/acme.png">
    </div>
  </li>
  <li>
    <div class="base-card" data-entity-urn="urn:li:jobPosting:999">
      <h3 class="base-search-card__title">Flutter Engineer &amp;#8211; Remote</h3>
      <h4 class="base-search-card__subtitle">Beta</h4>
      <span class="job-search-card__salary-info">IDR 10,000,000 - 15,000,000</span>
    </div>
  </li>
</ul>`;

const detailHtml = (applyMarker: string) => `
<div class="top-card-layout__entity-info">
  <h1 class="top-card-layout__title">iOS Developer</h1>
  <a class="topcard__org-name-link" href="https://www.linkedin.com/company/acme?trk=x">Acme Corp</a>
  <span class="topcard__flavor--bullet">Bali, Indonesia</span>
  <span class="num-applicants__caption">Over 200 applicants</span>
</div>
<div class="${applyMarker}"></div>
<div class="show-more-less-html__markup"><p>Build iOS apps.</p><ul><li>Swift</li><li>SwiftUI</li></ul></div>
<ul class="description__job-criteria-list">
  <li class="description__job-criteria-item"><h3 class="description__job-criteria-subheader">Seniority level</h3><span class="description__job-criteria-text">Entry level</span></li>
  <li class="description__job-criteria-item"><h3 class="description__job-criteria-subheader">Employment type</h3><span class="description__job-criteria-text">Full-time</span></li>
  <li class="description__job-criteria-item"><h3 class="description__job-criteria-subheader">Job function</h3><span class="description__job-criteria-text">Engineering</span></li>
  <li class="description__job-criteria-item"><h3 class="description__job-criteria-subheader">Industries</h3><span class="description__job-criteria-text">Software Development</span></li>
</ul>`;

function mockFetch(responses: Array<{ status: number; body?: string }>) {
  const fetchMock = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(async () => {
    const next = responses.length > 1 ? responses.shift()! : responses[0];
    return new Response(next.body ?? "", { status: next.status });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("buildSearchUrl", () => {
  const params = (url: string) => new URL(url).searchParams;

  it("maps the config onto LinkedIn's guest search parameters", () => {
    const p = params(buildSearchUrl("iOS Developer", "Indonesia", cfg({
      postedWithin: "week", workplace: ["onsite", "hybrid"], experienceLevels: ["entry", "associate"], jobTypes: ["full_time"], easyApplyOnly: true,
    }), 20));
    expect(p.get("keywords")).toBe("iOS Developer");
    expect(p.get("location")).toBe("Indonesia");
    expect(p.get("start")).toBe("20");
    expect(p.get("f_TPR")).toBe("r604800");
    expect(p.get("f_WT")).toBe("1,3");
    expect(p.get("f_E")).toBe("2,3");
    expect(p.get("f_JT")).toBe("F");
    expect(p.get("f_AL")).toBe("true");
  });

  it("omits empty filters", () => {
    const p = params(buildSearchUrl("x", "y", cfg({ postedWithin: "any" }), 0));
    expect(p.has("f_TPR")).toBe(false);
    expect(p.has("f_WT")).toBe(false);
    expect(p.has("f_E")).toBe(false);
    expect(p.has("f_AL")).toBe(false);
  });

  it("uses an hour window when postedWithinHours is set", () => {
    expect(params(buildSearchUrl("x", "y", cfg({ postedWithin: "week", postedWithinHours: 6 }), 0)).get("f_TPR")).toBe("r21600");
  });

  it("lets remoteOnly override the workplace filter", () => {
    const p = params(buildSearchUrl("x", "Worldwide", cfg({ workplace: ["onsite"] }), 0, true));
    expect(p.get("f_WT")).toBe("2");
  });
});

describe("htmlToText", () => {
  it("keeps block structure as line breaks and bullets", () => {
    expect(htmlToText("<p>Hello<br>World</p><ul><li>One</li><li>Two</li></ul>")).toBe("Hello\nWorld\n• One\n• Two");
  });

  it("collapses runs of blank lines", () => {
    expect(htmlToText("<p>A</p><p></p><p></p><p>B</p>")).toBe("A\n\nB");
  });

  it("reads text inside nested divs once", () => {
    expect(htmlToText("<div><div><p>Python</p></div><div>Go</div></div>")).toBe("Python\n\nGo");
  });
});

describe("searchPage", () => {
  it("parses job cards from the guest HTML", async () => {
    mockFetch([{ status: 200, body: SEARCH_HTML }]);
    const cards = await searchPage("iOS Developer", "Indonesia", cfg(), 0);
    expect(cards).toHaveLength(2);
    expect(cards[0]).toEqual({
      externalId: "4312345678",
      url: "https://www.linkedin.com/jobs/view/ios-developer-at-acme-4312345678",
      title: "iOS Developer",
      company: "Acme Corp",
      companyUrl: "https://www.linkedin.com/company/acme",
      companyLogo: "https://media.licdn.com/acme.png",
      location: "Bali, Indonesia",
      postedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/),
      postedAgo: "2 days ago",
      salary: null,
    });
    expect(cards[1]).toMatchObject({
      externalId: "999",
      title: "Flutter Engineer – Remote",
      url: "https://www.linkedin.com/jobs/view/999",
      companyUrl: null,
      location: null,
      salary: "IDR 10,000,000 - 15,000,000",
    });
  });

  it("returns no cards when LinkedIn answers 404 (end of results)", async () => {
    mockFetch([{ status: 404 }]);
    expect(await searchPage("x", "y", cfg(), 5)).toEqual([]);
  });

  it("retries on 429 and then gives up with RateLimitedError", async () => {
    vi.useFakeTimers();
    const fetchMock = mockFetch([{ status: 429 }]);
    const result = expect(searchPage("x", "y", cfg(), 0)).rejects.toBeInstanceOf(RateLimitedError);
    await vi.advanceTimersByTimeAsync(60_000);
    await result;
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("throws on other HTTP errors", async () => {
    mockFetch([{ status: 500 }]);
    await expect(searchPage("x", "y", cfg(), 0)).rejects.toThrow("LinkedIn HTTP 500");
  });

  it("sends a browser-like User-Agent", async () => {
    const fetchMock = mockFetch([{ status: 200, body: "" }]);
    await searchPage("x", "y", cfg(), 0);
    const init = fetchMock.mock.calls[0]?.[1];
    expect((init?.headers as Record<string, string>)["User-Agent"]).toMatch(/Mozilla/);
  });
});

describe("fetchDetail", () => {
  it("extracts criteria, description text and Easy Apply", async () => {
    mockFetch([{ status: 200, body: detailHtml("apply-link-onsite") }]);
    const d = await fetchDetail("4312345678");
    expect(d).toMatchObject({
      title: "iOS Developer",
      company: "Acme Corp",
      companyUrl: "https://www.linkedin.com/company/acme",
      location: "Bali, Indonesia",
      seniority: "Entry level",
      employmentType: "Full-time",
      jobFunction: "Engineering",
      industries: "Software Development",
      applicants: "Over 200 applicants",
      applyType: "easy_apply",
    });
    expect(d?.descriptionText).toBe("Build iOS apps.\n• Swift\n• SwiftUI");
    expect(d?.descriptionHtml).toContain("<li>Swift</li>");
  });

  it("recognises external and unknown apply flows", async () => {
    mockFetch([{ status: 200, body: detailHtml("apply-link-offsite") }]);
    expect((await fetchDetail("1"))?.applyType).toBe("external");
    mockFetch([{ status: 200, body: detailHtml("something-else") }]);
    expect((await fetchDetail("1"))?.applyType).toBe("unknown");
  });

  it("reads the posting age and closed state", async () => {
    const html = `${detailHtml("apply-link-onsite")}<span class="posted-time-ago__text">Reposted 2 weeks ago</span><figcaption>No longer accepting applications</figcaption>`;
    mockFetch([{ status: 200, body: html }]);
    const d = await fetchDetail("1");
    expect(d?.postedAgo).toBe("Reposted 2 weeks ago");
    expect(d?.closed).toBe(true);
    expect(d?.postedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
  });

  it("returns null for a posting that no longer exists", async () => {
    mockFetch([{ status: 404 }]);
    expect(await fetchDetail("gone")).toBeNull();
  });
});

describe("agoToDate", () => {
  const now = new Date("2026-11-20T00:00:00Z");
  it.each([
    ["3 days ago", "2026-11-17"],
    ["Reposted 2 weeks ago", "2026-11-06"],
    ["1 month ago", "2026-10-21"],
    ["30+ days ago", "2026-10-21"],
    ["an hour ago", "2026-11-20"],
  ])("%s → %s", (text, date) => {
    expect(agoToDate(text, now)).toBe(date);
  });
  it("returns null for text without an age", () => {
    expect(agoToDate("Be an early applicant", now)).toBeNull();
  });
});

describe("agoToTimestamp", () => {
  const now = new Date("2026-11-20T10:00:00Z");
  it.each([
    ["17 seconds ago", "2026-11-20T09:59:43.000Z"],
    ["5 minutes ago", "2026-11-20T09:55:00.000Z"],
    ["an hour ago", "2026-11-20T09:00:00.000Z"],
    ["Reposted 2 hours ago", "2026-11-20T08:00:00.000Z"],
    ["3 days ago", "2026-11-17T10:00:00.000Z"],
    ["2 jam yang lalu", "2026-11-20T08:00:00.000Z"],
    ["Updated sejam yang lalu", "2026-11-20T09:00:00.000Z"],
    ["Just now", "2026-11-20T10:00:00.000Z"],
  ])("%s → %s", (text, iso) => {
    expect(agoToTimestamp(text, now)).toBe(iso);
  });
  it("returns null for text without an age", () => {
    expect(agoToTimestamp("Be an early applicant", now)).toBeNull();
    expect(agoToTimestamp("in-house days ago", now)).toBeNull();
  });
});
