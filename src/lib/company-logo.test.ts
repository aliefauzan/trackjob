import { describe, expect, it } from "vitest";
import { companyKey, usableLogo } from "./company-logo";

describe("companyKey", () => {
  it("sees the same company behind different spellings", () => {
    for (const same of ["PT. Indocyber Global Teknologi", "Indocyber Global Teknologi, PT", "INDOCYBER GLOBAL TEKNOLOGI"]) expect(companyKey(same)).toBe("indocyberglobalteknologi");
    expect(companyKey("Crédit Agricole CIB")).toBe(companyKey("Credit Agricole CIB"));
    expect(companyKey("TikTok / ByteDance")).toBe(companyKey("TikTok"));
    expect(companyKey("micro1 (via Recruitment Room)")).toBe("micro1");
  });
  it("keeps different companies apart", () => {
    expect(companyKey("Visa")).not.toBe(companyKey("Visa Sponsored Jobs"));
    expect(companyKey("Sea")).not.toBe(companyKey("Seagate"));
  });
  it("gives no key to hidden employers, people and websites", () => {
    for (const n of ["Pengiklan Anonim", "Private Advertiser", "Confidential Company", "Undisclosed / Confidential Company", "Stealth Startup", "@hiresflow", "jobleads.com", "portal.example.com", "", " - "]) expect(companyKey(n)).toBe("");
  });
  it("keeps a name that is only a legal word", () => {
    expect(companyKey("Co")).toBe("co");
  });
});

describe("usableLogo", () => {
  it("accepts a real address only", () => {
    expect(usableLogo("https://media.licdn.com/a.png")).toBe("https://media.licdn.com/a.png");
    for (const bad of [null, "", "images/default-company-logo.webp", "https://glints.com/images/default-company-logo.webp", "https://static.licdn.com/aero-v1/sc/h/6pux", "javascript:alert(1)", "https://logo.freehire.me/Acme%20Group", "https://logo.clearbit.com/acme.com", "https://www.google.com/s2/favicons?domain=acme.com"]) expect(usableLogo(bad)).toBeNull();
  });
});
