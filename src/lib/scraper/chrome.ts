import type { Browser } from "playwright";

/** Playwright's own handlers end the process on Ctrl-C, before the hunt can close its run. The scripts and the worker quit by themselves, and Playwright still ends Chrome then. */
export const OWN_SIGNALS = { handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false } as const;

/** Headless Chrome for reading job sites: the installed one first, else the bundled Chromium. */
export async function openChrome(): Promise<Browser> {
  const { chromium } = await import("playwright");
  return chromium.launch({ headless: true, channel: "chrome", ...OWN_SIGNALS }).catch(() => chromium.launch({ headless: true, ...OWN_SIGNALS }));
}
