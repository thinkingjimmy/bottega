/**
 * [INPUT]: This device's network and the enabled connections' sign-in requirements.
 * [OUTPUT]: At most one device-wide notice, independent of focus or individual host retries.
 * [POS]: Approval, task and connection progress stay with their own coordinators.
 * [PROTOCOL]: Update this header when making changes.
 */
import type {
  EnvironmentConnectionPresentation,
  NetworkStatus,
} from "@t3tools/client-runtime/connection";

export function deviceConnectionNotice(
  network: NetworkStatus,
  environments: ReadonlyArray<{
    readonly entry: { readonly enabled: boolean };
    readonly connection: Partial<EnvironmentConnectionPresentation>;
  }>,
) {
  if (network === "offline") return "offline";
  return environments.some(({ entry, connection }) => entry.enabled && connection.signInMissing)
    ? "sign-in"
    : null;
}
