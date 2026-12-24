// [INPUT]: Preview viewer events and a controlled clock.
// [OUTPUT]: Verifies that a cold browser can start and a stream with no picture offers recovery.
// [POS]: Regression tests for the mobile streamed preview startup deadline.
// [PROTOCOL]: Update this header when making changes.

import { afterEach, expect, it, vi } from "vite-plus/test";
import { watchPreviewStreamStartup } from "./previewStreamStartup";

afterEach(() => {
  vi.useRealTimers();
});

it("lets the host install its browser once the viewer has started", () => {
  vi.useFakeTimers();
  const fail = vi.fn();
  const startup = watchPreviewStreamStartup(fail);
  startup.onMessage({ type: "status", status: "connecting" });
  vi.advanceTimersByTime(45_000);
  expect(fail).not.toHaveBeenCalled();
  startup.onMessage({ type: "status", status: "streaming" });
  vi.runAllTimers();
  expect(fail).not.toHaveBeenCalled();
});

it("does not let repeated viewport updates hide a missing first frame", () => {
  vi.useFakeTimers();
  const fail = vi.fn();
  const startup = watchPreviewStreamStartup(fail);
  startup.onMessage({ type: "status", status: "connecting" });
  startup.onMessage({ type: "viewport", width: 420, height: 750 });
  vi.advanceTimersByTime(40_000);
  expect(fail).not.toHaveBeenCalled();
  startup.onMessage({ type: "viewport", width: 420, height: 800 });
  vi.advanceTimersByTime(20_000);
  expect(fail).toHaveBeenCalledOnce();
});

it("keeps the short deadline for a silent WebView and cancels it on close", () => {
  vi.useFakeTimers();
  const fail = vi.fn();
  const closed = watchPreviewStreamStartup(fail);
  closed.stop();
  watchPreviewStreamStartup(fail);
  vi.advanceTimersByTime(15_000);
  expect(fail).toHaveBeenCalledOnce();
});
