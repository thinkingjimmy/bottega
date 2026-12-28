import { RelayProtectedError } from "@t3tools/contracts/relay";
import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as HttpClientError from "effect/http/HttpClientError";

// bottega: A refusal by the account's plan is recognised in one place.
import { PlanRefusal, planRefusalOf } from "../bottega/connectPlanRefusal.ts";

/** Only unavailable is retryable. Descriptions expose relay explanations and trace IDs, never request details. */
export class RelayRequestError extends Schema.TaggedError<RelayRequestError>()(
  "RelayRequestError",
  {
    // bottega: "remote_control_off" is the relay saying this computer's remote control is off; permanent like unauthorized.
    rejection: Schema.Literals([
      "unauthorized",
      "remote_control_off",
      "forbidden",
      "link_removed",
      "rejected",
      "unavailable",
    ]),
    description: Schema.String,
    /** How long the relay asked callers to wait (`Retry-After`) before retrying. */
    retryAfterMillis: Schema.optionalKey(Schema.Number),
    // bottega: The account's limit, when the relay refused a link for being at it; the
    // command line names that refusal instead of guessing it from the status code.
    tunnelLimit: Schema.optionalKey(Schema.Number),
    // bottega: Set when the account's plan refused this computer's tunnel, with the time the
    // relay wants to be asked again.
    planRefusal: Schema.optionalKey(PlanRefusal),
  },
) {
  override get message(): string {
    return this.description;
  }
}

const isRelayRequestError = Schema.is(RelayRequestError);

export function relayRequestError(cause: unknown): RelayRequestError {
  return isRelayRequestError(cause)
    ? cause
    : new RelayRequestError({
        rejection: "unavailable",
        description: `Could not complete the Bottega Connect relay request. ${relayFailureReason(cause)} Check this machine's network connection and relay availability, then retry.`,
      });
}

function relayFailureReason(cause: unknown): string {
  if (HttpClientError.isHttpClientError(cause))
    return `The relay request failed (${cause.reason._tag}).`;
  if (Cause.isTimeoutError(cause)) return "The relay did not respond in time.";
  return "The relay returned an unexpected response.";
}

export const shouldRetryRelayRequest = (error: unknown): boolean =>
  !isRelayRequestError(error) || error.rejection === "unavailable";

/** The relay answered and asked to be retried later; nothing local is wrong. */
export const isRelayUnavailable = (error: unknown): boolean =>
  isRelayRequestError(error) && error.rejection === "unavailable";

// Retry-After is either delay-seconds or an HTTP date (RFC 9110 §10.2.3).
const MAX_RELAY_RETRY_AFTER_MILLIS = 15 * 60 * 1000;
function parseRetryAfterMillis(value: string | undefined, nowMillis: number): number | undefined {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  const millis = /^\d+$/.test(trimmed) ? Number(trimmed) * 1000 : Date.parse(trimmed) - nowMillis;
  if (!Number.isFinite(millis) || millis <= 0) return undefined;
  return Math.min(millis, MAX_RELAY_RETRY_AFTER_MILLIS);
}

/** The relay's requested wait, found anywhere in a failure's cause chain. */
export function relayRetryAfterMillis(error: unknown): number | undefined {
  for (let current = error, depth = 0; depth < 8; depth++) {
    if (isRelayRequestError(current)) return current.retryAfterMillis;
    if (typeof current !== "object" || current === null || !("cause" in current)) return undefined;
    current = current.cause;
  }
  return undefined;
}

function recoveryHint(error: RelayProtectedError): string {
  switch (error._tag) {
    case "RelayEnvironmentLinkLimitExceededError":
    // bottega: a plan with all its computers in use is the same refusal with billing on.
    case "RelayPlanFullError":
      return "Unlink an unused environment in Bottega Connect, then restart Bottega on this machine.";
    // bottega: nothing on this machine changes an ended plan, so the advice is not to retry.
    case "RelayPlanExpiredError":
      return "The plan of this Bottega account has ended. Remote control cannot be turned on until it is renewed.";
    case "RelayAuthInvalidError":
      return "Run `bottega connect login` to check this machine's authorization. If the stored credential was revoked, sign out with `bottega connect logout`, then run `bottega connect` again. Restart Bottega after signing in.";
    case "RelayEnvironmentLinkProofInvalidError":
      if (error.reason === "environment_key_mismatch") {
        return "Bottega Connect already has this environment linked with a different key. Unlink it in Bottega Connect, run `bottega connect link`, then restart Bottega on this machine.";
      }
      if (error.reason === "link_removed") {
        return "This machine is no longer on the signed-in Bottega Connect account. To add it back, run `bottega connect link`, then restart Bottega.";
      }
      return "Check this machine's date and time, update Bottega, then restart it.";
    case "RelayEnvironmentLinkProofExpiredError":
      return "Check this machine's date and time, update Bottega, then restart it.";
    default:
      return "Retry when the relay is available. If this continues, include the trace ID when reporting it.";
  }
}

export const filterRelayResponse = Effect.fn("cloud.filter_relay_response")(function* (
  response: HttpClientResponse.HttpClientResponse,
) {
  if (response.status >= 200 && response.status < 300) return response;
  const decoded = yield* HttpClientResponse.schemaBodyJson(RelayProtectedError)(response).pipe(
    Effect.option,
  );
  const ray = response.headers["cf-ray"];
  const requestId = ray && /^[a-zA-Z0-9-]{1,128}$/.test(ray) ? ` Cloudflare Ray ID: ${ray}.` : "";
  const description = Option.isSome(decoded)
    ? `Bottega Connect: ${decoded.value.message}. ${recoveryHint(decoded.value)} Trace ID: ${decoded.value.traceId}.`
    : `Bottega Connect relay returned HTTP ${response.status} without a recognized error response. Check relay access and any proxy or firewall restrictions, then restart Bottega.${requestId}`;

  // Only a schema-decoded expired-proof 401 is retryable for clock skew; every other 401 is permanent.
  if (
    response.status === 401 &&
    Option.isSome(decoded) &&
    decoded.value._tag === "RelayEnvironmentLinkProofExpiredError"
  ) {
    return yield* new RelayRequestError({ rejection: "unavailable", description });
  }
  // bottega: decided by the decoded error, before the status-code classes below.
  if (Option.isSome(decoded) && decoded.value._tag === "RelayRemoteControlOffError") {
    return yield* new RelayRequestError({ rejection: "remote_control_off", description });
  }
  // bottega: a refusal by the account's plan keeps the relay's own time to ask again, so it
  // is neither "retry within 15 minutes" nor a rejection to give up on.
  const planRefusal = planRefusalOf(decoded);
  if (planRefusal !== undefined) {
    return yield* new RelayRequestError({ rejection: "forbidden", description, ...planRefusal });
  }
  if (response.status === 401) {
    return yield* new RelayRequestError({ rejection: "unauthorized", description });
  }
  if (response.status === 403) {
    return yield* new RelayRequestError({
      rejection: "forbidden",
      description,
      // bottega: The decoded limit error travels with the rejection, also when the limit is
      // the plan's.
      ...(Option.isSome(decoded) && decoded.value._tag === "RelayEnvironmentLinkLimitExceededError"
        ? { tunnelLimit: decoded.value.maxTunnels }
        : Option.isSome(decoded) && decoded.value._tag === "RelayPlanFullError"
          ? { tunnelLimit: decoded.value.limit }
          : {}),
    });
  }
  if (
    Option.isSome(decoded) &&
    decoded.value._tag === "RelayEnvironmentLinkProofInvalidError" &&
    decoded.value.reason === "link_removed"
  ) {
    return yield* new RelayRequestError({ rejection: "link_removed", description });
  }
  if (
    response.status >= 400 &&
    response.status < 500 &&
    response.status !== 408 &&
    response.status !== 429
  ) {
    return yield* new RelayRequestError({ rejection: "rejected", description });
  }
  const retryAfterMillis = parseRetryAfterMillis(
    response.headers["retry-after"],
    yield* Clock.currentTimeMillis,
  );
  return yield* new RelayRequestError({
    rejection: "unavailable",
    description,
    ...(retryAfterMillis === undefined ? {} : { retryAfterMillis }),
  });
});
