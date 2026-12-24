/**
 * [INPUT]: The host's linked account ID, known profiles, and computer slot usage.
 * [OUTPUT]: The linked account label, whether the account has room for another computer, and the plan-and-listing reconciliation of "full" for a turn-on.
 * [POS]: Shared account state for the guide and device management.
 * [PROTOCOL]: Update this header when making changes.
 */

import { planEndsAt } from "@t3tools/client-runtime/bottega/connect-plan";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { RelayClientPlanResponse } from "@t3tools/contracts/bottega";
import * as Schema from "effect/Schema";

export const SharingAccountProfile = Schema.Struct({ id: Schema.String, label: Schema.String });
type Profile = typeof SharingAccountProfile.Type;

export function linkedAccountLabel(
  id: string | null,
  viewer: Profile | null,
  saved: Profile | null,
) {
  if (id === null) return null;
  if (viewer?.id === id) return viewer.label;
  return saved?.id === id ? saved.label : id;
}

export function isSharingAccountFull(
  tunnelLimit: number | null,
  { used, limit }: { readonly used: number | null; readonly limit: number | null },
): boolean {
  return tunnelLimit !== null && !(used !== null && limit !== null && used < limit);
}

type TunnelUsage = { readonly used: number | null; readonly limit: number | null };

/**
 * True when the plan's own answer already says every place is taken by other computers, so the
 * full-account dialog can open without a request. A wrong guess is safe: the switch's prepare
 * answers "not full" and the flow then links the ordinary way.
 */
export function planAnswerReadsFull(
  plan: RelayClientPlanResponse | null,
  thisEnvironmentId: EnvironmentId | null,
  now: number,
): boolean {
  if (plan === null || plan.billing !== "on") return false;
  if (plan.status !== "trial" && plan.status !== "paid") return false;
  const endsAt = planEndsAt(plan);
  if (endsAt !== null && endsAt <= now) return false;
  const others = plan.computersOn.filter(
    (computer) => computer.environmentId !== thisEnvironmentId,
  ).length;
  return others >= plan.limit;
}

/**
 * The plan's count for a turn-on: full only when the account's listing is loaded AND shows
 * no free place. A listing that is not loaded reads nothing — the turn-on goes the ordinary
 * way, and the relay decides; a stale plan count never decides in its place.
 */
export function planAnswerReadsFullForTurnOn(
  plan: RelayClientPlanResponse | null,
  thisEnvironmentId: EnvironmentId | null,
  now: number,
  usage: TunnelUsage,
): boolean {
  if (!planAnswerReadsFull(plan, thisEnvironmentId, now)) return false;
  if (plan?.billing !== "on") return false;
  return usage.used !== null && usage.used >= plan.limit;
}

/**
 * True when turning remote control on here would be refused: the relay refused it before and
 * no place was freed since, or the account's listing shows every place taken. The relay has
 * the last word: it answers "not full" when this reading is out of date.
 */
export function sharingAccountReadsFull(tunnelLimit: number | null, usage: TunnelUsage): boolean {
  return (
    isSharingAccountFull(tunnelLimit, usage) ||
    (usage.used !== null && usage.limit !== null && usage.used >= usage.limit)
  );
}
