/**
 * Fetches the page's data again, but not behind an open dialog: new data can take away the row or the
 * button that the dialog belongs to, and the dialog with everything typed in it. `want` remembers that
 * a refresh is due; `flush` does it once nothing is in the way.
 */
export function laterRefresh(refresh: () => void, free: () => boolean = pageFree) {
  let due = false;
  const flush = () => {
    if (!due || !free()) return;
    due = false;
    refresh();
  };
  return {
    want: () => {
      due = true;
      flush();
    },
    flush,
  };
}

/** The tab is in front and no dialog is open. */
export const pageFree = () => document.visibilityState === "visible" && !document.querySelector("dialog[open]");
