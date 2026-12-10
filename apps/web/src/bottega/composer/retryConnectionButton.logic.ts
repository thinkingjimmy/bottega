/**
 * [INPUT]: Supervisor connection phase, approval-pending flag, submission timestamps, and deadline state.
 * [OUTPUT]: Pure manual-retry state machine so RetryConnectionButton spins only for user-initiated attempts.
 * [POS]: Prevents background reconnect probes from flickering the retry button across composer and settings surfaces.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { SupervisorConnectionState } from "@t3tools/client-runtime/connection";

export const MANUAL_RETRY_CONNECT_WAIT_MS = 1_500;

export type RetryButtonTrackingState =
  | { readonly phase: "idle" }
  | { readonly phase: "submitting" }
  | { readonly phase: "awaiting-connect"; readonly deadlineMs: number }
  | { readonly phase: "in-flight" };

export const IDLE_RETRY_BUTTON_STATE: RetryButtonTrackingState = { phase: "idle" };

export function beginManualRetry(): RetryButtonTrackingState {
  return { phase: "submitting" };
}

export function finishManualRetrySubmission(
  supervisorPhase: SupervisorConnectionState["phase"],
  nowMs: number,
  awaitingApproval = false,
): RetryButtonTrackingState {
  if (awaitingApproval || supervisorPhase === "connected") {
    return IDLE_RETRY_BUTTON_STATE;
  }
  if (supervisorPhase === "connecting") {
    return { phase: "in-flight" };
  }
  return { phase: "awaiting-connect", deadlineMs: nowMs + MANUAL_RETRY_CONNECT_WAIT_MS };
}

export function reconcileManualRetryState(
  current: RetryButtonTrackingState,
  input: {
    readonly supervisorPhase: SupervisorConnectionState["phase"];
    readonly awaitingApproval: boolean;
    readonly deadlinePassed: boolean;
  },
): RetryButtonTrackingState {
  if (current.phase === "idle" || current.phase === "submitting") {
    return current;
  }
  if (input.awaitingApproval || input.supervisorPhase === "connected") {
    return IDLE_RETRY_BUTTON_STATE;
  }
  if (current.phase === "awaiting-connect") {
    if (input.supervisorPhase === "connecting") {
      return { phase: "in-flight" };
    }
    return input.deadlinePassed ? IDLE_RETRY_BUTTON_STATE : current;
  }
  return input.supervisorPhase === "connecting" ? current : IDLE_RETRY_BUTTON_STATE;
}

export function isManualRetryActive(state: RetryButtonTrackingState): boolean {
  return state.phase !== "idle";
}
