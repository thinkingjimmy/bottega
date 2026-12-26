/**
 * [INPUT]: Synthetic connection presentations and host list availability classifications.
 * [OUTPUT]: Unit tests for composer reconnect strip severity and indicator escalation.
 * [POS]: Regression suite for environmentReconnectNotice.tsx.
 * [PROTOCOL]: Update this header when making changes.
 */
import { describe, expect, it } from "vite-plus/test";

import { resolveEnvironmentReconnectNoticeSpec } from "./environmentReconnectNotice";

describe("resolveEnvironmentReconnectNoticeSpec", () => {
  it("keeps active connecting and reconnecting strips calm and neutral without a warning frame", () => {
    expect(
      resolveEnvironmentReconnectNoticeSpec({
        connection: { phase: "connecting", error: null },
        availability: "connecting",
      }),
    ).toEqual({
      variant: "default",
      kind: "reconnecting",
      retryLabelKind: "retry-now",
      calmReconnectingIndicator: true,
    });

    expect(
      resolveEnvironmentReconnectNoticeSpec({
        connection: { phase: "reconnecting", error: "Retrying" },
        availability: "reconnecting",
      }),
    ).toEqual({
      variant: "default",
      kind: "reconnecting",
      retryLabelKind: "retry-now",
      calmReconnectingIndicator: true,
    });
  });

  it("escalates confirmed offline, failed-backoff offline, approval waits, and errors", () => {
    expect(
      resolveEnvironmentReconnectNoticeSpec({
        connection: { phase: "reconnecting", error: "Host tunnel is offline" },
        availability: "offline",
      }),
    ).toEqual({
      variant: "warning",
      kind: "offline",
      retryLabelKind: "reconnect",
      calmReconnectingIndicator: false,
    });

    expect(
      resolveEnvironmentReconnectNoticeSpec({
        connection: { phase: "offline", error: null },
        availability: "offline",
      }),
    ).toEqual({
      variant: "warning",
      kind: "offline",
      retryLabelKind: "reconnect",
      calmReconnectingIndicator: false,
    });

    expect(
      resolveEnvironmentReconnectNoticeSpec({
        connection: { phase: "reconnecting", error: "Approve device", awaitingApproval: true },
        availability: "connecting",
      }),
    ).toEqual({
      variant: "warning",
      kind: "approval",
      retryLabelKind: "retry-now",
      calmReconnectingIndicator: false,
    });

    expect(
      resolveEnvironmentReconnectNoticeSpec({
        connection: { phase: "error", error: "Auth rejected" },
        availability: "offline",
      }),
    ).toEqual({
      variant: "error",
      kind: "offline",
      retryLabelKind: "reconnect",
      calmReconnectingIndicator: false,
    });
  });
});
