/**
 * [INPUT]: The account's relay listing, the relay discovery's reading of each computer, this computer's id, and the relay's refusal of a link.
 * [OUTPUT]: Whether a refused link means "the account is full" and with which limit, the computers a full account offers to replace, the one that is chosen before the user chooses, and the one time-aware answer whether an upgrade can be offered.
 * [POS]: Pure logic of the "switch to this computer" dialog (ConnectAccountFullDialog.tsx).
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  connectPlanStatusAt,
  findPlanOffer,
  paidPlanOf,
} from "@t3tools/client-runtime/bottega/connect-plan";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { BillingOfferView, RelayClientPlanResponse } from "@t3tools/contracts/bottega";
import type { RelayClientEnvironmentRecord, RelayProtectedError } from "@t3tools/contracts/relay";

/**
 * The account's limit when the relay refused a link because every place is taken, else null.
 * The relay says it in two ways: the tunnel limit while it does not bill, and the plan's
 * computers once it does. Both lead to the same offer to switch. A plan that has ended is not
 * a full account: there is no place to switch to.
 */
export function accountFullLimit(refusal: RelayProtectedError | undefined): number | null {
  switch (refusal?._tag) {
    case "RelayEnvironmentLinkLimitExceededError":
      return refusal.maxTunnels;
    case "RelayPlanFullError":
      return refusal.limit;
    default:
      return null;
  }
}

export interface AccountFullChoice {
  readonly environmentId: EnvironmentId;
  readonly name: string;
  /** The relay could not reach the computer. It can still be replaced: it learns when it is back. */
  readonly offline: boolean;
}

/**
 * The account's other computers with remote control on, in the listing's order. `availability`
 * comes from the relay discovery; a computer that it has not checked yet is not called offline.
 */
export function accountFullChoices(input: {
  readonly listed: ReadonlyArray<RelayClientEnvironmentRecord>;
  readonly availability: (environmentId: EnvironmentId) => string | undefined;
  readonly thisEnvironmentId: EnvironmentId;
}): ReadonlyArray<AccountFullChoice> {
  return input.listed
    .filter(
      (environment) =>
        environment.environmentId !== input.thisEnvironmentId &&
        environment.endpoint.providerKind === "cloudflare_tunnel",
    )
    .map((environment) => ({
      environmentId: environment.environmentId,
      name: environment.label,
      offline: input.availability(environment.environmentId) === "offline",
    }));
}

/**
 * The choice the dialog starts with. A single computer needs no choosing. With several, the
 * user chooses: turning one off is theirs to decide. A choice that left the list is dropped.
 */
export function resolveAccountFullChoice(
  choices: ReadonlyArray<AccountFullChoice>,
  chosen: EnvironmentId | null,
): EnvironmentId | null {
  if (choices.length === 1) return choices[0]!.environmentId;
  return choices.some((choice) => choice.environmentId === chosen) ? chosen : null;
}

/**
 * The one time-aware answer whether an upgrade can be offered here: the plan reads "paid" at
 * this moment (a cached paid plan past its end offers nothing), it is Basic, and the relay's
 * upgrade offer can be written as a price. Both guards of the dialog read this one answer.
 */
export function upgradeOfferAt(
  plan: RelayClientPlanResponse | null,
  now: number,
): BillingOfferView | null {
  if (plan === null || plan.billing !== "on") return null;
  if (connectPlanStatusAt(plan, now) !== "paid") return null;
  if (paidPlanOf(plan) !== "basic") return null;
  return findPlanOffer(plan, "upgrade-pro");
}
