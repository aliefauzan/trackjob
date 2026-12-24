import { describe, expect, it } from "vitest";
import { extractSalary, salaryPerMonthUsd } from "./salary";

describe("salaryPerMonthUsd", () => {
  it.each([
    ["IDR 12–15 jt/mo", Math.round(15e6 / 16_300)],
    ["Asked: IDR 12-15 jt/month", Math.round(15e6 / 16_300)],
    ["IDR 6 jt–7.8 jt/mo", Math.round(7.8e6 / 16_300)],
    ["Asked: IDR 180 jt/year", Math.round(180e6 / 12 / 16_300)],
    ["IDR 9 jt–12 jt/mo (site says yearly)", Math.round(12e6 / 16_300)],
    ["USD 50-100/hr", 16_000],
    ["USD 34–42/hr (US applicants; others not stated)", 6_720],
    ["USD 140k–180k/yr", 15_000],
    ["USD 3.5-5k/month", 5_000],
    ["Asked: USD 1000/month", 1_000],
    ["EUR 3K/month", 3_240],
    // A monthly wage posted with "per hour" picked by mistake.
    ["Rp 5.800.000 – Rp 6.160.000 per hour", 378],
    ["Rp 30.000 – Rp 40.000 per hour", 393],
    ["Asked: JPY 5.04M/year", 2_800],
  ])("%s → %d", (text, usd) => {
    expect(salaryPerMonthUsd(text)).toBe(usd);
  });

  it.each(["Competitive + stock options", "paid internship", "", null])("returns null for %s", (text) => {
    expect(salaryPerMonthUsd(text)).toBeNull();
  });
});

describe("salaryPerMonthUsd: written-out amounts", () => {
  it.each([
    ["Salary: 12 to 40 million IDR per month", Math.round(40e6 / 16_300)],
    ["Gaji Rp 8.000.000 - Rp 10.000.000 per bulan", Math.round(10e6 / 16_300)],
    ["Salary £65,000 - £80,000 depending on experience", Math.round((80_000 * 1.27) / 12)],
    ["Pay Range: $87,100.00 - $157,450.00", Math.round(157_450 / 12)],
    ["Compensation: Up to $200,000 SGD Base + Industry Leading Bonus!", Math.round((200_000 * 0.75) / 12)],
    // Was read as US dollars, and as yen.
    ["Pay range: MXN $660,000 – $755,200 annually", Math.round(755_200 / 18 / 12)],
    ["CN¥8,000.00/mo - CN¥15,000.00/mo", 2_100],
  ])("%s → %d", (text, usd) => {
    expect(salaryPerMonthUsd(text)).toBe(usd);
  });
});

describe("extractSalary", () => {
  it.each([
    ["About us\nSalary: 12 to 40 million IDR per month\nBenefits", "Salary: 12 to 40 million IDR per month"],
    ["• Compensation: $50 - $100/hour", "Compensation: $50 - $100/hour"],
    ["Compensation\nIDR 15jt - 20jt / month", "Compensation: IDR 15jt - 20jt / month"],
    ["Kami menawarkan gaji Rp 8.000.000 - Rp 10.000.000", "Gaji Rp 8.000.000 - Rp 10.000.000"],
    [
      "On-site at our office in Kedungu, every day, with a small team. You're based in Bali or ready to be. Salary starts at 7 to 8 million IDR per month and grows with results.",
      "Salary starts at 7 to 8 million IDR per month and grows with results.",
    ],
    ["Estimated annual salary range: $150,000 - $189,000 plus equity.", "Salary range: $150,000 - $189,000 plus equity."],
    [
      "Compensation & Rewards: In the United States, the Base compensation range for this role is USD 214,000 - USD 250,000. Actual pay may vary.",
      "USD 214,000 - USD 250,000.",
    ],
  ])("finds the pay line", (text, line) => {
    expect(extractSalary(text)).toBe(line);
  });

  it.each([
    "Competitive salary and comprehensive private health insurance",
    "We serve 300 enterprises with $5M revenue",
    "",
    null,
  ])("returns null when no figure is given: %s", (text) => {
    expect(extractSalary(text)).toBeNull();
  });
});

describe("salary currencies", () => {
  it("uses the first currency named, and CAD/AUD over a bare $", async () => {
    const { salaryPerMonthUsd } = await import("./salary");
    expect(salaryPerMonthUsd("Compensation: $213,000—$266,000 AUD")).toBe(Math.round((266_000 / 12) * 0.66));
    expect(salaryPerMonthUsd("Base pay for this role is $67,000 CAD.")).toBe(Math.round((67_000 / 12) * 0.73));
    expect(salaryPerMonthUsd("Salary Range: $170,000 - $190,000 USD / $145,000 - $165,000 CAD")).toBe(Math.round(190_000 / 12));
  });

  it("reads rupiah typed into a USD field as IDR", async () => {
    const { salaryPerMonthUsd } = await import("./salary");
    // Remote OK's yearly fields: IDR 140M a year is about USD 716 a month.
    expect(salaryPerMonthUsd("USD 114,000,000–140,000,000 /year")).toBe(Math.round(140_000_000 / 12 / 16_300));
  });
});
