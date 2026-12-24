import { expect, it, vi } from "vitest";
import { laterRefresh } from "./later-refresh";

it("waits for the dialog to close, then refreshes once", () => {
  const refresh = vi.fn();
  let open = true;
  const later = laterRefresh(refresh, () => !open);
  later.want();
  later.want();
  later.flush();
  expect(refresh).not.toHaveBeenCalled();
  open = false;
  later.flush();
  later.flush();
  expect(refresh).toHaveBeenCalledTimes(1);
});

it("refreshes at once when nothing is in the way, and not without a reason", () => {
  const refresh = vi.fn();
  const later = laterRefresh(refresh, () => true);
  later.flush();
  expect(refresh).not.toHaveBeenCalled();
  later.want();
  expect(refresh).toHaveBeenCalledTimes(1);
});
