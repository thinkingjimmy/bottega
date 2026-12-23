/**
 * [INPUT]: requestConnectPlanOpen / takeConnectPlanOpenRequest with a controlled clock.
 * [OUTPUT]: The one-shot hand-off delivers once, and drops a request older than ten seconds.
 * [POS]: Regression suite of connectPlanOpenRequest.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import { afterEach, expect, it, vi } from "vite-plus/test";

import {
  CONNECT_PLAN_OPEN_REQUEST_TTL_MS,
  requestConnectPlanOpen,
  takeConnectPlanOpenRequest,
} from "./connectPlanOpenRequest";

afterEach(() => {
  vi.useRealTimers();
  // A request left over must not leak into the next case.
  takeConnectPlanOpenRequest();
});

it("delivers the request once, and drops one older than ten seconds", () => {
  vi.useFakeTimers();
  vi.setSystemTime(1_000_000);
  requestConnectPlanOpen("renew");
  vi.setSystemTime(1_000_000 + CONNECT_PLAN_OPEN_REQUEST_TTL_MS - 1);
  expect(takeConnectPlanOpenRequest()).toBe("renew");
  expect(takeConnectPlanOpenRequest()).toBeNull();

  vi.setSystemTime(2_000_000);
  requestConnectPlanOpen("view-plans");
  vi.setSystemTime(2_000_000 + CONNECT_PLAN_OPEN_REQUEST_TTL_MS + 1);
  expect(takeConnectPlanOpenRequest()).toBeNull();
});
