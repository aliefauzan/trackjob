import { describe, expect, it } from "vitest";
import { dropGroup, groupReasons } from "./reasons";

describe("dropGroup", () => {
  it.each([
    ["no keyword in title", "title"],
    ['title contains "Sales"', "title"],
    ["none of the required keywords found", "title"],
    ["outside posted window", "old"],
    ["too old", "old"],
    ["posted over 30 days ago", "old"],
    ["posted more than 7 days ago", "old"],
    ['title contains "Senior"', "senior"],
    ['title contains "Sr"', "senior"],
    ['title contains "Manager"', "senior"],
    ['seniority "Mid-Senior level"', "senior"],
    ['remote region "US Only" excludes you', "country"],
    ['remote region "Canada" excludes you', "country"],
    ['asks for 5+ years ("…Minimum 5 years of experience…")', "years"],
    ["asks for 5+ years", "years"],
    ["not remote (LinkedIn ignored the remote filter)", "onsite"],
    ["no longer accepting applications", "closed"],
    ["posting removed", "closed"],
    ['excluded company "Acme"', "other"],
    ["Threads: not a hiring post", "other"],
  ])("%s", (reason, group) => {
    expect(dropGroup(reason)).toBe(group);
  });

  it("reads the matched word only, not the rest of the sentence", () => {
    expect(dropGroup('description contains "senior"')).toBe("other");
  });
});

describe("groupReasons", () => {
  it("adds sources and the re-check up, most first, other last", () => {
    const out = groupReasons(
      { "no keyword in title": 10, 'title contains "Senior"': 2, 'excluded company "Acme"': 50 },
      { "too old": 4, 'seniority "Director"': 1, "posted over 30 days ago": 1 },
    );
    expect(out).toEqual([
      { group: "title", label: "Judul nggak cocok", count: 10 },
      { group: "old", label: "Sudah kelamaan", count: 5 },
      { group: "senior", label: "Level senior atau manajer", count: 3 },
      { group: "other", label: "Alasan lain", count: 50 },
    ]);
  });
  it("is empty without reasons", () => {
    expect(groupReasons({}, {})).toEqual([]);
  });
});
