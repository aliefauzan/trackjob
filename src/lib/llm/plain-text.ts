/**
 * AI answers often carry `**bold**` or a `command` in backticks although nobody asked for Markdown. These texts
 * are shown, copied and printed as they are, so a recruiter would read the marks. Takes the marks off every text in the answer.
 */
export function plainText<T>(value: T): T {
  if (typeof value === "string") return value.replace(/\*\*(?=\S)([^\n]*?\S)\*\*/g, "$1").replace(/(?<!`)`([^`\n]+)`(?!`)/g, "$1") as T;
  if (Array.isArray(value)) return value.map(plainText) as T;
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, plainText(v)])) as T;
  return value;
}
