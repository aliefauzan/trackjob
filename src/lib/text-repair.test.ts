import { describe, expect, it } from "vitest";
import { fixDoubleEntities, fixMojibake } from "./text-repair";

const broken = (s: string) => Buffer.from(s, "utf8").toString("latin1");

describe("fixMojibake", () => {
  it("restores UTF-8 text decoded as Latin-1", () => {
    expect(fixMojibake(broken("the company that’s building — 70–80% 🚀"))).toBe("the company that’s building — 70–80% 🚀");
  });

  it("leaves real accented text and clean text alone", () => {
    expect(fixMojibake("São Paulo, Zürich, café")).toBe("São Paulo, Zürich, café");
    expect(fixMojibake("plain")).toBe("plain");
    expect(fixMojibake(null)).toBeNull();
  });
});

it("undoes character codes that were escaped twice", () => {
  expect(fixDoubleEntities("<p>A &amp;#8211; B&amp;#xa;C &amp; D</p>")).toBe("<p>A &#8211; B&#xa;C &amp; D</p>");
});
