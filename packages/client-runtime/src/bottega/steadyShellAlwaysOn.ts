/**
 * [INPUT]: ExecutionEnvironmentDescriptor metadata.
 * [OUTPUT]: Laptop-aware alwaysOn resolution for steady shells and aligned sync-banner host eligibility.
 * [POS]: Isolates Bottega's client-only laptop default so steadyShells and mobile sync notices share one rule without changing server semantics.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ExecutionEnvironmentDescriptor } from "@t3tools/contracts/environment";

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
