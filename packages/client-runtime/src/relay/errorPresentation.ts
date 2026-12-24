import type { DpopFailureReason } from "@t3tools/contracts/baseSchemas";
import {
  T3CHAT_PLAN_TUNNEL_LIMITS,
  type RelayEnvironmentStatusResponse,
  type RelayProtectedError,
} from "@t3tools/contracts/relay";
import { mSource, msg } from "gt-i18n";
import type { M } from "gt-i18n";

import { type MarkedText, resolveMarkedText } from "../errors/translatable.ts";

const DPOP_CLOCK_HINT = msg(
  "Hint: Check that automatic date and time is enabled on both devices, then try again.",
);

/** Older servers omit the DPoP category, but newer servers can also omit it for
 * a credential failure that happens after proof verification. */
const DPOP_UNKNOWN_HINT = msg(
  "Hint: Try again. If it still fails, clock skew may be the cause; check that automatic date and time is enabled on both devices.",
);

const DPOP_RETRY_HINT = msg("Hint: Try again. If the problem continues, copy the trace ID.");

function dpopFailureHint(reason: DpopFailureReason | undefined): string {
  if (reason === "time_window") return DPOP_CLOCK_HINT;
  if (reason === undefined) return DPOP_UNKNOWN_HINT;
  return DPOP_RETRY_HINT;
}

export function dpopFailureText(
  message: string,
  reason: DpopFailureReason | undefined,
): MarkedText {
  return [message, dpopFailureHint(reason)];
}

/** The relay's refusal as marked sentences, for errors that carry `i18nMessage`. */
export function relayProtectedErrorText(error: RelayProtectedError): MarkedText {
  switch (error._tag) {
    case "RelayAuthInvalidError":
      switch (error.reason) {
        case "missing_bearer":
        case "invalid_bearer":
          return [msg("Relay rejected the cloud session token.")];
        case "invalid_dpop":
          return dpopFailureText(msg("Relay rejected the DPoP proof."), error.dpopFailureReason);
        case "not_authorized":
          return [msg("Relay rejected the authenticated request.")];
      }
    // bottega: the relay's remote-control-off answer gets the computer's own words.
    case "RelayRemoteControlOffError":
      return [msg("Remote control is off for this computer.")];
    // bottega: the sign-in link falls back to a link without a tunnel; this text is for a caller that does not.
    case "RelayRemoteControlReservationInvalidError":
      return [msg("Another computer on this account turned remote control on first.")];
    // bottega: why "switch to this computer" did not happen; the other computer stays on.
    case "RelayRemoteControlSwapNotFullError":
      return [msg("Your account has room for this computer now.")];
    case "RelayRemoteControlSwapReplacedNotOnError":
      return [msg("Remote control is no longer on for the computer you chose.")];
    case "RelayRemoteControlSwapPendingError":
      return [
        msg(
          "Another computer on this account is being switched right now. Try again in a few minutes.",
        ),
      ];
    case "RelayRemoteControlSwapInvalidError":
      return [msg("The switch ended before this computer was ready. The other computer stays on.")];
    // bottega: what the account's plan refuses, in the words the plan screens use.
    case "RelayPlanExpiredError":
      return [msg("Your plan has ended. Remote control cannot be turned on.")];
    case "RelayPlanFullError":
      return [msg("Your plan's computers are all in use.")];
    case "RelayBillingOffError":
      return [msg("Plans are not turned on yet.")];
    case "RelayPlanComputerNotFoundError":
      return [msg("That computer is not in your account.")];
    case "RelayOffersRateLimitedError":
      return [msg("Too many requests for the plans. Try again in a minute.")];
    case "RelayEnvironmentLinkProofExpiredError":
      return [msg("Relay rejected an expired environment link proof.")];
    case "RelayEnvironmentLinkProofInvalidError":
      return [msg`Relay rejected the environment link proof (${{ reason: error.reason }}).`];
    case "RelayEnvironmentConnectNotAuthorizedError":
      // "Not authorized" covers non-auth causes too; surface the reason so a
      // missing link does not read as a credential problem.
      if (error.reason === "environment_link_not_found") {
        return [
          msg(
            "Relay has no active link for this environment. If it was deregistered from Bottega Connect, link it again on that machine.",
          ),
        ];
      }
      if (error.reason === "managed_endpoint_allocation_not_ready") {
        return [msg("The environment's Bottega Connect tunnel is still being set up.")];
      }
      if (error.reason === "endpoint_provider_not_managed") {
        // bottega: an endpoint that is not relay-managed is a computer whose remote control is off.
        return [msg("Remote control is off on that computer. Turn it on there to use it.")];
      }
      return error.reason
        ? [msg`Relay rejected the environment connection request (${{ reason: error.reason }}).`]
        : [msg("Relay rejected the environment connection request.")];
    case "RelayEnvironmentEndpointUnavailableError":
      return [msg`Relay could not reach the environment endpoint (${{ reason: error.reason }}).`];
    case "RelayEnvironmentEndpointTimedOutError":
      return [msg("Relay timed out while contacting the environment endpoint.")];
    case "RelayEnvironmentLinkFailedError":
      return [msg`Relay could not link the environment (${{ reason: error.reason }}).`];
    case "RelayEnvironmentLinkUnavailableError":
      return error.provisioningStage
        ? [
            msg`Relay cannot provision the managed endpoint (${{ reason: error.reason }}). Failed stage: ${{ stage: error.provisioningStage }}.`,
          ]
        : [msg`Relay cannot provision the managed endpoint (${{ reason: error.reason }}).`];
    case "RelayEnvironmentLinkLimitExceededError":
      return error.maxTunnels < T3CHAT_PLAN_TUNNEL_LIMITS.premier
        ? [
            msg`Relay refused the link: this account already has its maximum of ${{ maxTunnels: error.maxTunnels }} managed tunnels. Unlink an environment, or link a paid Bottega account account in your Bottega Connect account settings on web or desktop. Pro raises the default limit to ${{ pro: T3CHAT_PLAN_TUNNEL_LIMITS.pro }} and Premier to ${{ premier: T3CHAT_PLAN_TUNNEL_LIMITS.premier }}.`,
          ]
        : [
            msg`Relay refused the link: this account already has its maximum of ${{ maxTunnels: error.maxTunnels }} managed tunnels. Unlink an environment to free one up.`,
          ];
    case "RelayAgentActivityPublishProofExpiredError":
      return [msg("Relay rejected an expired agent activity publish proof.")];
    case "RelayAgentActivityPublishProofInvalidError":
      return [msg`Relay rejected the agent activity publish proof (${{ reason: error.reason }}).`];
    case "RelayAgentActivityPublishRateLimitedError":
      return [msg("Relay is limiting agent activity updates from this environment.")];
    case "RelayHostRequestInvalidError":
      return error.reason === "key_mismatch"
        ? [msg("This machine's key changed. Refresh and compare the code again.")]
        : [msg`Relay rejected the machine request (${{ reason: error.reason }}).`];
    case "RelayHostRequestNotFoundError":
      return [msg("This machine request no longer exists.")];
    case "RelayHostRequestConflictError":
      return [msg("This machine request was already handled.")];
    case "RelayHostRequestRateLimitedError":
      return [msg("Too many machines are waiting for this address.")];
    case "RelayInternalError":
      return [msg`Relay encountered an internal error (${{ reason: error.reason }}).`];
  }
}

// The relay cuts off a request it cannot finish in time with a 504 that no
// endpoint declares, so the client sees only the status.
const RELAY_GATEWAY_TIMEOUT_MESSAGE = msg(
  "Relay timed out before it finished the request (HTTP 504). Try again in a few minutes. If it keeps failing, copy the trace ID when you report it.",
);

export function relayRequestFailureText(error: {
  readonly relayError?: RelayProtectedError | undefined;
  readonly status?: number | undefined;
}): MarkedText | null {
  if (error.relayError) return relayProtectedErrorText(error.relayError);
  if (error.status === 504) return [RELAY_GATEWAY_TIMEOUT_MESSAGE];
  if (error.status !== undefined)
    return [msg`Relay returned an unexpected HTTP ${{ status: error.status }}.`];
  return null;
}

export function relayRequestFailureDetail(
  error: {
    readonly relayError?: RelayProtectedError | undefined;
    readonly status?: number | undefined;
  },
  resolve: M = mSource,
): string | null {
  const text = relayRequestFailureText(error);
  return text === null ? null : resolveMarkedText(text, resolve);
}

export function relayOfflineReasonMessage(
  status: Pick<RelayEnvironmentStatusResponse, "offlineReason">,
  resolve: M = mSource,
): string | null {
  switch (status.offlineReason) {
    case "tunnel_released":
      // bottega: what the user does next, without the tunnel and without an update that is not needed.
      return resolve(
        msg("Offline for a while. Start Bottega on that computer to connect to it again."),
      );
    case undefined:
      return null;
  }
}
