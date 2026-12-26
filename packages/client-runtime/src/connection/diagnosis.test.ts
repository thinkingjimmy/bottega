import { EnvironmentScopeRequiredError } from "@t3tools/contracts/environmentConnectHttp";
import {
  EnvironmentAuthInvalidError,
  EnvironmentInternalError,
} from "@t3tools/contracts/environmentHttp";
import {
  RelayEnvironmentEndpointUnavailableError,
  type RelayProtectedError,
} from "@t3tools/contracts/relay";
import { describe, expect, it } from "@effect/vitest";

import { presentConnectionDiagnosis } from "./diagnosis.ts";
import {
  mapManagedRelayError,
  mapRemoteDpopEnvironmentError,
  mapRemoteEnvironmentError,
} from "./errors.ts";
import { presentConnectionState } from "./presentation.ts";
import {
  AVAILABLE_CONNECTION_STATE,
  ConnectionBlockedError,
  type ConnectionAttemptError,
  type SupervisorConnectionState,
} from "./model.ts";
import { ManagedRelayRequestFailedError } from "../relay/managedRelay.ts";

const backoff = (lastFailure: ConnectionAttemptError): SupervisorConnectionState => ({
  ...AVAILABLE_CONNECTION_STATE,
  desired: true,
  network: "online",
  phase: "backoff",
  attempt: 3,
  lastFailure,
  retryAt: Date.UTC(2026, 9, 19, 12, 0, 30),
});

const fromRelay = (relayError: RelayProtectedError) =>
  mapManagedRelayError(
    new ManagedRelayRequestFailedError({
      action: "connect relay environment",
      cause: relayError,
      relayError,
    }),
  );

const unavailable = (endpointFailure: "tunnel_down" | "origin_unreachable") =>
  fromRelay(
    new RelayEnvironmentEndpointUnavailableError({
      code: "environment_endpoint_unavailable",
      reason: "endpoint_request_failed",
      endpointFailure,
      endpointStatus: endpointFailure === "tunnel_down" ? 530 : 502,
      traceId: "trace-1",
    }),
  );

const diagnose = (state: SupervisorConnectionState, via: "relay" | "direct" = "relay") =>
  presentConnectionDiagnosis({ hostLabel: "Mac mini", state, via });

const results = (state: SupervisorConnectionState, via?: "relay" | "direct") =>
  diagnose(state, via)?.hops.map((hop) => `${hop.hop}:${hop.result}`);

describe("presentConnectionDiagnosis", () => {
  // bottega: Route summaries carry no addresses or low-level response bodies.
  it("keeps independent and managed failures separate without exposing request details", () => {
    const diagnosis = diagnose({
      ...backoff(
        new ConnectionBlockedError({
          reason: "permission",
          detail: "private-body at https://example.test",
        }),
      ),
      recovery: {
        issue: "unreachable",
        startedAt: 0,
        silentRounds: 2,
        retryAt: 35000,
        results: [
          {
            kind: "ssh",
            managed: false,
            stage: "probe",
            target: "unknown",
            outcome: "silent",
            checkedAt: 100,
          },
          {
            kind: "relay",
            managed: true,
            stage: "authorization",
            target: "unknown",
            outcome: "blocked",
            cause: "remote_control_paused",
            checkedAt: 120,
          },
        ],
      },
    });
    expect(diagnosis?.facts).toContainEqual(["SSH", "probe · silent · 1970-01-01T00:00:00.100Z"]);
    expect(diagnosis?.facts).toContainEqual([
      "Bottega Connect",
      "authorization · remote_control_paused · 1970-01-01T00:00:00.120Z",
    ]);
    expect(JSON.stringify(diagnosis?.facts)).not.toMatch(/private-body|example.test/);
  });
  // bottega: Clients colour a failure Bottega still retries apart from one that needs the user.
  it("says whether Bottega is still retrying", () => {
    expect(diagnose(backoff(unavailable("tunnel_down")))?.retrying).toBe(true);
    const blocked: SupervisorConnectionState = {
      ...backoff(
        new ConnectionBlockedError({
          reason: "permission",
          detail: "Bottega Connect is not enabled on this machine.",
          hop: "tunnel",
          failureCause: "tunnel_not_enabled",
        }),
      ),
      phase: "blocked",
      retryAt: null,
    };
    expect(diagnose(blocked)?.retrying).toBe(false);
  });

  it("tells a working tunnel apart from Bottega not answering", () => {
    expect(diagnose(backoff(unavailable("origin_unreachable")))?.headline).toBe(
      "Tunnel works, but Bottega on Mac mini did not answer",
    );
    expect(results(backoff(unavailable("origin_unreachable")), "direct")).toEqual([
      "device:ok",
      "relay:ok",
      "tunnel:ok",
      "server:failed",
    ]);
  });

  it("says the host returned an error when it answered with an internal error", () => {
    const failure = mapRemoteDpopEnvironmentError(
      new EnvironmentInternalError({
        code: "internal_error",
        reason: "internal_error",
        traceId: "trace-500",
      }),
      "direct",
    );
    const diagnosis = diagnose(backoff(failure), "direct");
    expect(diagnosis?.headline).toBe("Bottega on Mac mini returned an error");
    expect(diagnosis?.facts).toContainEqual(["HTTP status", "500"]);
  });

  it("stops at Bottega Connect when this device cannot reach the relay", () => {
    const failure = mapManagedRelayError(
      new ManagedRelayRequestFailedError({
        action: "connect relay environment",
        transportFailed: true,
        cause: new TypeError("Failed to fetch"),
      }),
    );
    const state = backoff(failure);
    expect(diagnose(state)?.headline).toBe("This device can't reach Bottega Connect");
    expect(diagnose(state)?.retryAttempt).toBe(3);
    expect(
      diagnose({ ...state, phase: "connecting", attempt: 4, retryAt: null })?.retryAttempt,
    ).toBe(4);
    expect(diagnose({ ...state, phase: "offline", retryAt: null })?.retryAttempt).toBeNull();
    expect(results(state)).toEqual([
      "device:ok",
      "relay:failed",
      "tunnel:unchecked",
      "server:unchecked",
    ]);
  });

  it("uses the relay health check before any connect attempt fails", () => {
    const diagnosis = presentConnectionDiagnosis({
      hostLabel: "Mac mini",
      state: AVAILABLE_CONNECTION_STATE,
      via: "relay",
      relayStatus: { status: "offline", endpointFailure: "tunnel_down", endpointStatus: 530 },
    });
    expect(diagnosis?.headline).toBe("Mac mini's tunnel is offline");
    const origin = presentConnectionDiagnosis({
      hostLabel: "Mac mini",
      state: AVAILABLE_CONNECTION_STATE,
      via: "direct",
      relayStatus: { status: "offline", endpointFailure: "origin_unreachable" },
    });
    expect(origin?.hops.map((hop) => hop.hop)).toEqual(["device", "relay", "tunnel", "server"]);
  });

  it("prefers the live relay-discovered host version over a stale cached version", () => {
    const failure = mapRemoteEnvironmentError(
      new EnvironmentAuthInvalidError({
        code: "auth_invalid",
        reason: "invalid_credential",
        traceId: "trace-version",
      }),
      "relay",
    );
    const diagnosis = presentConnectionDiagnosis({
      hostLabel: "MacBook Pro",
      state: backoff(failure),
      via: "relay",
      serverVersion: "0.1.4",
      relayStatus: {
        status: "online",
        descriptor: {
          environmentId: "env-1",
          label: "MacBook Pro",
          platform: { os: "darwin", arch: "arm64", machine: "laptop" },
          serverVersion: "0.1.7",
          orchestrationProtocolVersion: 2,
          capabilities: { repositoryIdentity: true },
        } as never,
      },
    });
    expect(diagnosis?.facts).toContainEqual(["Host version", "0.1.7"]);
    expect(diagnosis?.steps.join(" ")).not.toContain("pairing link");
  });

  it("explains host-enforced Connect sign-out and disconnect refusals without a clock-skew hint", () => {
    const signedOutFailure = mapRemoteDpopEnvironmentError(
      new EnvironmentAuthInvalidError({
        code: "auth_invalid",
        reason: "invalid_credential",
        connectRefusalReason: "signed_out",
        traceId: "trace-signed-out",
      }),
      "relay",
    );
    expect(signedOutFailure.detail.toLowerCase()).not.toContain("clock skew");
    const signedOutState: SupervisorConnectionState = {
      ...backoff(signedOutFailure),
      phase: "blocked",
    };
    expect(presentConnectionState(signedOutState).connectRefusal).toBe("signed_out");
    const signedOutDiagnosis = diagnose(signedOutState, "relay");
    expect(signedOutDiagnosis?.headline).toBe("This device was signed out on Mac mini");
    expect(signedOutDiagnosis?.steps.join(" ")).toContain("Sign out of your account");

    const disconnectedFailure = mapRemoteDpopEnvironmentError(
      new EnvironmentAuthInvalidError({
        code: "auth_invalid",
        reason: "invalid_credential",
        connectRefusalReason: "disconnected",
        traceId: "trace-disconnected",
      }),
      "relay",
    );
    expect(disconnectedFailure.detail.toLowerCase()).not.toContain("clock skew");
    const disconnectedState: SupervisorConnectionState = {
      ...backoff(disconnectedFailure),
      phase: "blocked",
    };
    expect(presentConnectionState(disconnectedState).connectRefusal).toBe("disconnected");
    const disconnectedDiagnosis = diagnose(disconnectedState, "relay");
    expect(disconnectedDiagnosis?.headline).toBe("Mac mini disconnected this device");
    expect(disconnectedDiagnosis?.steps.join(" ")).toContain("Settings > Connect");
  });

  it("explains expired, revoked, missing, proof-rejected, and forbidden access instead of generic refusal", () => {
    const expired = diagnose(
      {
        ...AVAILABLE_CONNECTION_STATE,
        desired: true,
        network: "online",
        phase: "blocked",
        attempt: 1,
        lastFailure: mapRemoteEnvironmentError(
          new EnvironmentAuthInvalidError({
            code: "auth_invalid",
            reason: "invalid_credential",
            credentialFailureReason: "session_expired",
            traceId: "trace-expired",
          }),
          "direct",
        ),
      },
      "direct",
    );
    expect(expired?.headline).toBe("This device's session on Mac mini expired");
    expect(expired?.retryAttempt).toBeNull();
    expect(expired?.facts).toContainEqual(["Attempts", "1"]);
    expect(expired?.steps.join(" ")).toContain("session on Mac mini expired");
    expect(expired?.facts).toContainEqual(["Cause", "session_expired"]);

    const revoked = diagnose(
      backoff(
        mapRemoteEnvironmentError(
          new EnvironmentAuthInvalidError({
            code: "auth_invalid",
            reason: "invalid_credential",
            credentialFailureReason: "session_revoked",
            traceId: "trace-revoked",
          }),
          "direct",
        ),
      ),
      "direct",
    );
    expect(revoked?.headline).toBe("This device's access to Mac mini was revoked");
    expect(revoked?.steps.join(" ")).toContain("access to Mac mini was revoked");
    expect(revoked?.facts).toContainEqual(["Cause", "session_revoked"]);

    const missing = diagnose(
      backoff(
        mapRemoteEnvironmentError(
          new EnvironmentAuthInvalidError({
            code: "auth_invalid",
            reason: "missing_credential",
            traceId: "trace-missing",
          }),
          "direct",
        ),
      ),
      "direct",
    );
    expect(missing?.headline).toBe("Bottega on Mac mini did not receive this device's sign-in");
    expect(missing?.steps.join(" ")).toContain("Authorization header");
    expect(missing?.steps.join(" ")).toContain("pair this device again");

    const missingViaRelay = diagnose(
      backoff(
        mapRemoteEnvironmentError(
          new EnvironmentAuthInvalidError({
            code: "auth_invalid",
            reason: "missing_credential",
            traceId: "trace-missing-relay",
          }),
          "relay",
        ),
      ),
      "relay",
    );
    expect(missingViaRelay?.headline).toBe(
      "Bottega on Mac mini did not receive this device's sign-in",
    );
    expect(missingViaRelay?.steps.join(" ")).toContain(
      "sign out of Bottega Connect and sign in again",
    );
    expect(missingViaRelay?.steps.join(" ")).not.toContain("pair");

    const proofRejected = diagnose(
      backoff(
        mapRemoteDpopEnvironmentError(
          new EnvironmentAuthInvalidError({
            code: "auth_invalid",
            reason: "invalid_credential",
            dpopFailureReason: "request_mismatch",
            traceId: "trace-proof",
          }),
          "direct",
        ),
      ),
      "direct",
    );
    expect(proofRejected?.headline).toBe(
      "Bottega on Mac mini rejected this device's sign-in proof",
    );
    expect(proofRejected?.steps.join(" ")).not.toContain("expired or was revoked");
    expect(proofRejected?.steps.join(" ")).toContain("pair this device again");

    const proofRejectedViaRelay = diagnose(
      backoff(
        mapRemoteDpopEnvironmentError(
          new EnvironmentAuthInvalidError({
            code: "auth_invalid",
            reason: "invalid_credential",
            dpopFailureReason: "request_mismatch",
            traceId: "trace-proof-relay",
          }),
          "relay",
        ),
      ),
      "relay",
    );
    expect(proofRejectedViaRelay?.headline).toBe(
      "Bottega on Mac mini rejected this device's sign-in proof",
    );
    expect(proofRejectedViaRelay?.steps.join(" ")).toContain(
      "sign out of Bottega Connect and sign in again",
    );
    expect(proofRejectedViaRelay?.steps.join(" ")).not.toContain("pair");

    const forbidden = diagnose(
      backoff(
        mapRemoteEnvironmentError(
          new EnvironmentScopeRequiredError({
            code: "insufficient_scope",
            requiredScope: "orchestration:read",
            traceId: "trace-scope",
          }),
          "direct",
        ),
      ),
      "direct",
    );
    expect(forbidden?.headline).toBe("This device does not have permission to access Mac mini");
    expect(forbidden?.steps.join(" ")).not.toContain("Make sure Bottega is running");
    expect(forbidden?.steps.join(" ")).toContain("permissions");

    const legacy = diagnose(
      backoff(
        mapRemoteEnvironmentError(
          new EnvironmentAuthInvalidError({
            code: "auth_invalid",
            reason: "invalid_credential",
            traceId: "trace-legacy",
          }),
          "direct",
        ),
      ),
      "direct",
    );
    expect(legacy?.headline).toBe("Bottega on Mac mini did not accept this device");
    expect(legacy?.steps.join(" ")).toContain("expired or was revoked");
  });
});
