/**
 * Turn a free-text salary ("IDR 12–15 jt/mo", "USD 50-100/hr", "EUR 3K/month",
 * "Asked: JPY 5.04M/year") into one comparable number: the top of the range,
 * per month, in US dollars. Used only for sorting, so the exchange rates are
 * rough fixed values, not live ones.
 */

const USD_PER: Record<string, number> = {
  USD: 1,
  IDR: 1 / 16_300,
  EUR: 1.08,
  GBP: 1.27,
  JPY: 1 / 150,
  SGD: 0.75,
  AUD: 0.66,
  CAD: 0.73,
  MYR: 0.22,
  CHF: 1.12,
  CNY: 0.14,
  HKD: 0.128,
  INR: 1 / 84,
  MXN: 1 / 18,
  NZD: 0.6,
};

/** Currencies named by code or a prefixed sign. A plain "$" alone means USD (see SYMBOL). */
const CURRENCY: [RegExp, string][] = [
  [/\b(idr|rp)\b|rp\s?\d/, "IDR"],
  [/\b(sgd|s\$)/, "SGD"],
  [/\b(aud|a\$)/, "AUD"],
  [/\b(cad|c\$)/, "CAD"],
  [/\b(usd|us\$)\b/, "USD"],
  [/\b(eur)\b|€/, "EUR"],
  [/\b(gbp)\b|£/, "GBP"],
  [/\b(jpy|yen)\b|¥/, "JPY"],
  [/\b(myr|rm)\b/, "MYR"],
  [/\bchf\b/, "CHF"],
  [/\b(cny|rmb)\b|cn¥/, "CNY"],
  [/\bhkd\b|hk\$/, "HKD"],
  [/\binr\b|₹/, "INR"],
  [/\bmxn\b/, "MXN"],
  [/\bnzd\b|nz\$/, "NZD"],
];
const SYMBOL: [RegExp, string][] = [[/\$/, "USD"]];

/**
 * The currency of a pay line: the first one it names ("$170k USD / $145k CAD" is USD,
 * "$213,000—$266,000 AUD" is AUD); a bare "$" only when no currency is named.
 */
function currencyOf(text: string): string | undefined {
  let best: { at: number; cur: string } | undefined;
  for (const [re, cur] of CURRENCY) {
    const m = re.exec(text);
    if (m && (!best || m.index < best.at)) best = { at: m.index, cur };
  }
  return best?.cur ?? SYMBOL.find(([re]) => re.test(text))?.[1];
}

const UNIT: Record<string, number> = { k: 1e3, rb: 1e3, ribu: 1e3, m: 1e6, mn: 1e6, mio: 1e6, million: 1e6, jt: 1e6, juta: 1e6 };

/** Monthly multiplier for the pay period named in the text (default: per month). */
function perMonth(text: string): number {
  if (/\/\s*(hr|hour|h)\b|per\s+hour|\bhourly\b|\/\s*jam/.test(text)) return 160;
  if (/\/\s*(day|hari)\b|per\s+day|\bdaily\b/.test(text)) return 21;
  if (/\/\s*(wk|week|minggu)\b|per\s+week|\bweekly\b/.test(text)) return 4.33;
  if (/\/\s*(yr|year|tahun|annum)\b|per\s+(year|annum)|\byearly\b|\bannual|\bp\.?a\.?\b/.test(text)) return 1 / 12;
  return 1;
}

const PERIOD = /\/\s*[a-z]|\bper\s|\bhourly\b|\bdaily\b|\bweekly\b|\bmonthly\b|\byearly\b|\bannual|\bp\.?a\.?\b|\bbulan\b/;

export function salaryPerMonthUsd(raw: string | null | undefined): number | null {
  if (!raw) return null;
  // Asides like "(site says yearly)" or "(US applicants)" are notes, not the figure.
  const text = raw.toLowerCase().replace(/\([^)]*\)/g, " ");
  let currency = currencyOf(text);
  if (!currency) return null;

  const tokens = [...text.matchAll(/(\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{2}(?!\d))?(?![.,]?\d)|\d+(?:[.,]\d+)?)\s*(k|million|mio|mn|m|jt|juta|rb|ribu)?\b/g)].map((m) => ({
    // "8.000.000" / "200,000" are thousands separators; "3.5" / "5,04" are decimals.
    value: /^\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{2})?$/.test(m[1]) ? Number(m[1].replace(/[.,]\d{2}$/, "").replace(/[.,]/g, "")) : Number(m[1].replace(",", ".")),
    unit: m[2] as string | undefined,
  }));
  if (!tokens.length) return null;
  // "12-15 jt": a bare number takes the unit of the next number in the range.
  for (let i = tokens.length - 2; i >= 0; i--) if (!tokens[i].unit) tokens[i].unit = tokens[i + 1].unit;
  const top = Math.max(...tokens.map((t) => t.value * (t.unit ? UNIT[t.unit] : 1)));
  if (!Number.isFinite(top) || top <= 0) return null;
  // Rupiah typed into a USD field ("USD 114,000,000"): no job pays USD 3M+.
  if (currency === "USD" && top >= 3_000_000) currency = "IDR";

  let usd = top * perMonth(text) * USD_PER[currency];
  // "Rp 5.800.000 per hour" is a monthly wage with the wrong period picked: nobody pays USD 350+ an hour here.
  if (perMonth(text) === 160 && top * USD_PER[currency] > 350) usd = top * USD_PER[currency];
  // No period given and over USD 30k "a month": it is a yearly figure ("£65,000 - £80,000").
  if (!PERIOD.test(text) && usd > 30_000) usd /= 12;
  return Math.round(usd);
}

const MONEY = String.raw`(?:\b(?:idr|rp|usd|sgd|aud|eur|gbp|myr|jpy)\.?\s?\d|[$€£¥]\s?\d|\d[\d.,]*\s?(?:k|jt|juta|million|mio)\b)`;
const PAY_WORD = /\b(salary|salaries|gaji|upah|compensation|kompensasi|pay range|base pay|pay rate|hourly rate|remuneration|ctc|take home pay|thp)\b/i;

/**
 * Find the pay line in a job description when the board gives no salary field:
 * "Salary: 12 to 40 million IDR per month", "Compensation: $50 - $100/hour",
 * "Gaji Rp 8.000.000 - Rp 10.000.000". Returns that line (trimmed), or null.
 */
export function extractSalary(description: string | null | undefined): string | null {
  if (!description) return null;
  const money = new RegExp(MONEY, "i");
  const lines = description.split(/\n+/).map((l) => l.replace(/^[\s•*\-–]+/, "").trim()).filter(Boolean);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!PAY_WORD.test(line)) continue;
    // "Compensation" on its own line, the figure on the next one.
    const candidate = money.test(line) ? line : lines[i + 1] && money.test(lines[i + 1]) && line.length < 40 ? `${line.replace(/:$/, "")}: ${lines[i + 1]}` : null;
    if (!candidate || salaryPerMonthUsd(candidate) === null) continue;
    return payClause(candidate, money);
  }
  return null;
}

/** The sentence that holds the figure, starting at the pay word, at most ~100 chars. */
function payClause(line: string, money: RegExp): string {
  const sentences = line.split(/(?<=[.!?])\s+(?=[A-Z])/);
  let clause = sentences.find((x) => PAY_WORD.test(x) && money.test(x)) ?? sentences.find((x) => money.test(x)) ?? line;
  const start = clause.search(PAY_WORD);
  const figure = clause.search(money);
  // A long lead-in ("…the base compensation range for this role is") would be cut in the middle of the figure: "USD 214,…".
  if (figure - Math.max(0, start) > 60) clause = clause.slice(figure);
  else if (start > 0 && start < figure) clause = clause.slice(start);
  clause = clause.charAt(0).toUpperCase() + clause.slice(1);
  return clause.length > 100 ? `${clause.slice(0, 99).trimEnd()}…` : clause;
}
