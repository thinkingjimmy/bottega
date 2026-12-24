import { RelayPlanExpiredError } from "@t3tools/contracts/bottega";
import { EnvironmentAuthInvalidError } from "@t3tools/contracts/environmentHttp";
import {
  RelayEnvironmentConnectNotAuthorizedError,
  type RelayProtectedError,
  RelayRemoteControlOffError,
} from "@t3tools/contracts/relay";
import { describe, expect, it } from "@effect/vitest";

import {
  isHostCredentialRefusal,
  mapManagedRelayError,
  mapRemoteDpopEnvironmentError,
  mapRemoteEnvironmentError,
} from "./errors.ts";
import { ManagedRelayRequestFailedError } from "../relay/managedRelay.ts";

describe("mapManagedRelayError", () => {
  it("retries a tunnel that is still being set up, and blocks other refusals", () => {
    const mapRelayRefusal = (relayError: RelayProtectedError) =>
      mapManagedRelayError(
        new ManagedRelayRequestFailedError({
          action: "connect relay environment",
          cause: relayError,
          relayError,
        }),
      );
    const mapConnectRefusal = (reason: RelayEnvironmentConnectNotAuthorizedError["reason"]) =>
      mapRelayRefusal(
        new RelayEnvironmentConnectNotAuthorizedError({
          code: "environment_connect_not_authorized",
          reason,
          traceId: "trace-connect-refused",
        }),
      );

    expect(mapConnectRefusal("managed_endpoint_allocation_not_ready")).toMatchObject({
      _tag: "ConnectionTransientError",
      reason: "endpoint-unavailable",
      detail: "The environment's Bottega Connect tunnel is still being set up.",
      traceId: "trace-connect-refused",
    });
    expect(mapConnectRefusal("endpoint_provider_not_managed")).toMatchObject({
      _tag: "ConnectionBlockedError",
      reason: "permission",
      // bottega: a non-managed endpoint is a computer whose remote control is off.
      detail: expect.stringContaining("Remote control is off on that computer"),
    });
    expect(mapConnectRefusal(undefined)).toMatchObject({
      _tag: "ConnectionBlockedError",
      reason: "permission",
    });
    // bottega: a plan that has ended blocks with its own words, and only that refusal does.
    expect(
      mapRelayRefusal(
        new RelayPlanExpiredError({ code: "plan_expired", expiredAt: null, traceId: "trace-plan" }),
      ),
    ).toMatchObject({
      _tag: "ConnectionBlockedError",
      reason: "permission",
      detail: "Remote control is paused.",
      failureCause: "remote_control_paused",
    });
    expect(
      mapRelayRefusal(
        new RelayRemoteControlOffError({ code: "remote_control_off", traceId: "trace-off" }),
      ),
    ).toMatchObject({
      _tag: "ConnectionBlockedError",
      reason: "permission",
      detail: "Remote control is off for this computer.",
    });
  });
});

describe("mapRemoteEnvironmentError / mapRemoteDpopEnvironmentError", () => {
  it("maps expired and revoked sessions without adding a clock-skew hint", () => {
    const expired = new EnvironmentAuthInvalidError({
      code: "auth_invalid",
      reason: "invalid_credential",
      credentialFailureReason: "session_expired",
      traceId: "trace-expired",
    });
    const mappedDirect = mapRemoteEnvironmentError(expired, "direct");
    expect(mappedDirect).toMatchObject({
      _tag: "ConnectionBlockedError",
      reason: "authentication",
      failureCause: "session_expired",
      detail: "The environment session has expired.",
      hop: "server",
      via: "direct",
    });
    expect(isHostCredentialRefusal(mappedDirect)).toBe(true);

    const mappedDpop = mapRemoteDpopEnvironmentError(expired, "direct");
    expect(mappedDpop).toMatchObject({
      _tag: "ConnectionBlockedError",
      reason: "authentication",
      failureCause: "session_expired",
      detail: "The environment session has expired.",
    });
    expect(mappedDpop.detail).not.toContain("clock skew");

    const revoked = mapRemoteDpopEnvironmentError(
      new EnvironmentAuthInvalidError({
        code: "auth_invalid",
        reason: "invalid_credential",
        credentialFailureReason: "session_revoked",
        traceId: "trace-revoked",
      }),
      "direct",
    );
    expect(revoked).toMatchObject({
      _tag: "ConnectionBlockedError",
      reason: "authentication",
      failureCause: "session_revoked",
      detail: "The environment session was revoked.",
    });
    expect(isHostCredentialRefusal(revoked)).toBe(true);
  });

  it("maps missing credentials and non-clock DPoP proof failures to distinct causes", () => {
    expect(
      mapRemoteEnvironmentError(
        new EnvironmentAuthInvalidError({
          code: "auth_invalid",
          reason: "missing_credential",
          traceId: "trace-missing",
        }),
        "direct",
      ),
    ).toMatchObject({
      _tag: "ConnectionBlockedError",
      reason: "authentication",
      failureCause: "missing_credential",
      detail: "The environment did not receive credentials for this request.",
    });

    expect(
      mapRemoteDpopEnvironmentError(
        new EnvironmentAuthInvalidError({
          code: "auth_invalid",
          reason: "invalid_credential",
          dpopFailureReason: "request_mismatch",
          traceId: "trace-dpop",
        }),
        "direct",
      ),
    ).toMatchObject({
      _tag: "ConnectionBlockedError",
      reason: "authentication",
      failureCause: "dpop_proof_rejected",
    });
  });
});
