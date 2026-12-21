/**
 * [INPUT]: The relay's decoded error of a failed request.
 * [OUTPUT]: PlanRefusal, what a relay request error carries when the account's plan refused this computer's tunnel, and planRefusalOf, which reads it from the relay's answer for cloud/relayResponse.ts.
 * [POS]: Bottega Connect plans on the computer: the one place that recognises `plan_expired` and `plan_full`. A file of its own, so the relay response filter imports no other Bottega module.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { RelayProtectedError } from "@t3tools/contracts/relay";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

/**
 * Why the account's plan gives this computer no tunnel, and when the relay wants to be
 * asked again. Only a refused tunnel recovery carries `retryAt`.
 */
export const PlanRefusal = Schema.Struct({
  reason: Schema.Literals(["plan_expired", "plan_full"]),
  retryAt: Schema.optionalKey(Schema.String),
});
export type PlanRefusal = typeof PlanRefusal.Type;

/**
 * The fields a relay request error gets for a refusal by the plan, or undefined for any
 * other answer. A full plan also names its limit, as the relay's own tunnel limit does.
 */
export const planRefusalOf = (
  decoded: Option.Option<RelayProtectedError>,
): { readonly planRefusal: PlanRefusal; readonly tunnelLimit?: number } | undefined => {
  if (Option.isNone(decoded)) return undefined;
  const error = decoded.value;
  const retryAt =
    "retryAt" in error && error.retryAt !== undefined ? { retryAt: error.retryAt } : {};
  switch (error._tag) {
    case "RelayPlanExpiredError":
      return { planRefusal: { reason: "plan_expired", ...retryAt } };
    case "RelayPlanFullError":
      return { planRefusal: { reason: "plan_full", ...retryAt }, tunnelLimit: error.limit };
    default:
      return undefined;
  }
};
