/**
 * [INPUT]: ExecutionEnvironmentDescriptor metadata and connection phase state.
 * [OUTPUT]: Laptop-aware alwaysOn resolution for steady shells and aligned sync-banner host eligibility.
 * [POS]: Isolates Bottega's client-only laptop default so steadyShells and mobile sync notices share one rule without changing server semantics.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ExecutionEnvironmentDescriptor } from "@t3tools/contracts";

import type { EnvironmentConnectionPhase } from "../connection/presentation.ts";

export function resolveSteadyShellAlwaysOn(
  environment: Pick<ExecutionEnvironmentDescriptor, "alwaysOn" | "platform"> | null | undefined,
): boolean | undefined {
  if (environment?.alwaysOn !== undefined) {
    return environment.alwaysOn;
  }
  if (environment?.platform.machine === "laptop") {
    return false;
  }
  return undefined;
}

/**
 * Mirrors `steadyShells.ts`'s `activeConnection` rule for the mobile syncing banner:
 * - Already-connected hosts count regardless of `alwaysOn` (including laptops).
 * - Initial connecting hosts count when always-on (`alwaysOn !== false`), or when every enabled
 *   host on the account is non-always-on (laptop-only accounts).
 */
export function shouldIncludeInSyncBanner(input: {
  readonly connectionPhase: EnvironmentConnectionPhase;
  readonly alwaysOn: boolean | undefined;
  readonly allNonAlwaysOn: boolean;
}): boolean {
  if (input.connectionPhase === "connected") {
    return true;
  }
  if (input.connectionPhase === "connecting") {
    return input.alwaysOn !== false || input.allNonAlwaysOn;
  }
  return false;
}
