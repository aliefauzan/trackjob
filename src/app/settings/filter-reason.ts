/** The filters write their reason in English (`filterReason` in lib/filters.ts). This is the same reason for people. */
const RULES: [RegExp, (m: RegExpExecArray) => string][] = [
  [/^title contains "(.*)"$/, (m) => `judulnya ada "${m[1]}"`],
  [/^excluded company "(.*)"$/, (m) => `perusahaan ${m[1]} lo buang`],
  [/^seniority "(.*)"$/, (m) => `levelnya ${m[1]}`],
  [/^description contains "(.*)"$/, (m) => `isinya ada "${m[1]}"`],
  [/^asks for ([\d.]+)\+ years/, (m) => `minta pengalaman ${m[1]} tahun`],
  [/^none of the required keywords found$/, () => "nggak ada kata yang wajib"],
];

export function reasonText(reason: string): string {
  for (const [re, text] of RULES) {
    const m = re.exec(reason);
    if (m) return text(m);
  }
  return reason;
}

/** "Senior Dev @ Acme: title contains "Senior"" → "Senior Dev, Acme: judulnya ada "Senior"" */
export function exampleText(example: string): string {
  const m = /^(.*) @ (.*?): ((?:title contains|excluded company|seniority|description contains|asks for|none of the required)[\s\S]*)$/.exec(example);
  return m ? `${m[1]}, ${m[2]}: ${reasonText(m[3])}` : example;
}
