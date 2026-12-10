/**
 * [INPUT]: Synthetic supervisor connection phases and deadline states.
 * [OUTPUT]: Unit tests for manual-only retry button tracking.
 * [POS]: Regression suite ensuring background reconnect probes never flicker RetryConnectionButton.
 * [PROTOCOL]: Update this header when making changes.
 */
import { describe, expect, it } from "vite-plus/test";

import {
  beginManualRetry,
  finishManualRetrySubmission,
  IDLE_RETRY_BUTTON_STATE,
  isManualRetryActive,
  MANUAL_RETRY_CONNECT_WAIT_MS,
  reconcileManualRetryState,
} from "./retryConnectionButton.logic";

describe("retryConnectionButton.logic", () => {
  it("stays idle across background backoff and connecting probes when the user did not click", () => {
    const afterBackoff = reconcileManualRetryState(IDLE_RETRY_BUTTON_STATE, {
      supervisorPhase: "backoff",
      awaitingApproval: false,
      deadlinePassed: false,
    });
    const afterProbe = reconcileManualRetryState(afterBackoff, {
      supervisorPhase: "connecting",
      awaitingApproval: false,
      deadlinePassed: false,
    });

    expect(afterProbe).toEqual(IDLE_RETRY_BUTTON_STATE);
    expect(isManualRetryActive(afterProbe)).toBe(false);
  });

  it("tracks a user-initiated retry from click through supervisor connecting until settlement", () => {
    const submitting = beginManualRetry();
    expect(isManualRetryActive(submitting)).toBe(true);

    // Supervisor has not yet entered connecting when retryNow() resolves.
    const awaiting = finishManualRetrySubmission("backoff", 1_000);
    expect(awaiting).toEqual({
      phase: "awaiting-connect",
      deadlineMs: 1_000 + MANUAL_RETRY_CONNECT_WAIT_MS,
    });
    expect(isManualRetryActive(awaiting)).toBe(true);

    // Supervisor starts the attempt.
    const inFlight = reconcileManualRetryState(awaiting, {
      supervisorPhase: "connecting",
      awaitingApproval: false,
      deadlinePassed: false,
    });
    expect(inFlight).toEqual({ phase: "in-flight" });
    expect(isManualRetryActive(inFlight)).toBe(true);

    // Attempt fails back to backoff: spinner clears immediately and does not re-arm on later probes.
    const settled = reconcileManualRetryState(inFlight, {
      supervisorPhase: "backoff",
      awaitingApproval: false,
      deadlinePassed: false,
    });
    expect(settled).toEqual(IDLE_RETRY_BUTTON_STATE);

    const laterBackgroundProbe = reconcileManualRetryState(settled, {
      supervisorPhase: "connecting",
      awaitingApproval: false,
      deadlinePassed: false,
    });
    expect(laterBackgroundProbe).toEqual(IDLE_RETRY_BUTTON_STATE);
  });

  it("clears when a manual retry connects directly, awaits approval, or expires without starting", () => {
    expect(finishManualRetrySubmission("connected", 1_000)).toEqual(IDLE_RETRY_BUTTON_STATE);
    expect(finishManualRetrySubmission("connecting", 1_000, true)).toEqual(IDLE_RETRY_BUTTON_STATE);

    const directInFlight = finishManualRetrySubmission("connecting", 1_000);
    expect(directInFlight).toEqual({ phase: "in-flight" });
    expect(
      reconcileManualRetryState(directInFlight, {
        supervisorPhase: "connecting",
        awaitingApproval: true,
        deadlinePassed: false,
      }),
    ).toEqual(IDLE_RETRY_BUTTON_STATE);

    const awaiting = finishManualRetrySubmission("backoff", 1_000);
    expect(
      reconcileManualRetryState(awaiting, {
        supervisorPhase: "backoff",
        awaitingApproval: false,
        deadlinePassed: true,
      }),
    ).toEqual(IDLE_RETRY_BUTTON_STATE);
  });
});
