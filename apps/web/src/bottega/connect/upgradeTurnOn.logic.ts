/**
 * [INPUT]: The stored intent of an upgrade to Pro, the sign-in and plan of now, this client's computer, its remote control reading, and the time.
 * [OUTPUT]: The intent's shape and storage, and resolveUpgradeTurnOn: whether the computer turns remote control on by itself now, the intent keeps waiting, or it is dropped.
 * [POS]: Pure rule of ConnectUpgradeTurnOn.tsx: an upgrade to Pro that was started on this computer turns its remote control on when the account reads Pro, once, inside the payment confirmation window.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  type ConnectPlan,
  paidPlanOf,
  PAYMENT_CONFIRMATION_WINDOW_MS,
} from "@t3tools/client-runtime/bottega/connect-plan";
import type { EnvironmentId } from "@t3tools/contracts";
import * as Schema from "effect/Schema";

import { readLocalStorageValue, writeLocalStorageValue } from "~/hooks/useLocalStorage";

/** The intent of an upgrade: turn this computer's remote control on when the account reads Pro. */
export const UpgradeTurnOnIntentSchema = Schema.Struct({
  accountId: Schema.String,
  environmentId: Schema.String,
  /** The version of the plan the user saw when they started the upgrade. */
  planVersion: Schema.Number,
  at: Schema.Number,
});
export type UpgradeTurnOnIntent = typeof UpgradeTurnOnIntentSchema.Type;

const STORAGE_KEY = "bottega:connect-upgrade-turn-on:v1";
const StoredIntentSchema = Schema.NullOr(UpgradeTurnOnIntentSchema);

export function readUpgradeTurnOnIntent(): UpgradeTurnOnIntent | null {
  return readLocalStorageValue(STORAGE_KEY, null, StoredIntentSchema);
}

export function writeUpgradeTurnOnIntent(intent: UpgradeTurnOnIntent | null): void {
  writeLocalStorageValue(STORAGE_KEY, intent, null, StoredIntentSchema);
}

/**
 * What the stored intent asks of this client now: "turn-on" when the account reads Pro with
 * a newer version than the user saw, inside the payment window, and this computer is off or
 * paused; "drop" when it is spent or impossible; "wait" while nothing is decided yet.
 */
export function resolveUpgradeTurnOn(input: {
  readonly intent: UpgradeTurnOnIntent | null;
  /** The account of the sign-in of now. */
  readonly accountId: string | null;
  /** This client's own computer; null in a browser that is not on one. */
  readonly thisEnvironmentId: EnvironmentId | null;
  readonly plan: ConnectPlan | null;
  readonly now: number;
  /** Remote control is already on (or turning on) here. */
  readonly computerOn: boolean;
  readonly controllerOnly: boolean;
}): "turn-on" | "wait" | "drop" {
  const { intent } = input;
  if (intent === null) return "wait";
  if (input.accountId === null || input.accountId !== intent.accountId) return "drop";
  if (input.thisEnvironmentId === null || input.thisEnvironmentId !== intent.environmentId) {
    return "drop";
  }
  if (input.now - intent.at >= PAYMENT_CONFIRMATION_WINDOW_MS) return "drop";
  if (input.computerOn || input.controllerOnly) return "drop";
  if (
    input.plan !== null &&
    input.plan.version > intent.planVersion &&
    paidPlanOf(input.plan) === "pro"
  ) {
    return "turn-on";
  }
  return "wait";
}
