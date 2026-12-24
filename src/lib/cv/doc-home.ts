import { fullLink } from "./safe-href";

/** The Google Doc that holds the CVs, and the tab with the full CV ("" when the link names no tab). */
export interface DocHome {
  url: string;
  tab: string;
}

/** Read a pasted Google Docs link. Null when it is not a Google Doc. */
export function parseDocHome(link: string): DocHome | null {
  let u: URL;
  try {
    u = new URL(fullLink(link));
  } catch {
    return null;
  }
  const id = u.protocol === "https:" && u.hostname === "docs.google.com" ? u.pathname.match(/^\/document\/(?:u\/\d+\/)?d\/([\w-]{20,})/)?.[1] : undefined;
  if (!id) return null;
  const tab = u.searchParams.get("tab") ?? "";
  return { url: `https://docs.google.com/document/d/${id}/edit`, tab: /^t\.[\w-]+$/.test(tab) ? tab : "" };
}

/** What was saved in the app wins. CV_DOC_URL and CV_DOC_MASTER_TAB in .env.local are the older way. */
export function docHome(saved: string, env: { CV_DOC_URL?: string; CV_DOC_MASTER_TAB?: string } = process.env as Record<string, string>): DocHome | null {
  const own = parseDocHome(saved);
  if (own) return own;
  const old = parseDocHome(env.CV_DOC_URL ?? "");
  return old && { url: old.url, tab: env.CV_DOC_MASTER_TAB?.trim() || old.tab };
}

export function docLink(home: DocHome | null, tab = home?.tab ?? ""): string {
  if (!home) return "";
  return tab ? `${home.url}?tab=${tab}` : home.url;
}
