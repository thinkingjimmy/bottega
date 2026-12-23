/**
 * [INPUT]: The requested Wi-Fi grant, held scopes, and pairing credential commands.
 * [OUTPUT]: The effective request and safe replacement of a previous credential.
 * [POS]: Wi-Fi pairing credential rules, independent of the guide UI.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { AtomCommandResult } from "@t3tools/client-runtime/state/runtime";
import type { AuthEnvironmentScope, AuthPairingCredentialResult } from "@t3tools/contracts/auth";
import type { WifiGrant } from "./accessState";

export function wifiCredentialRequest(grant: WifiGrant, held: ReadonlyArray<AuthEnvironmentScope>) {
  const scopes = grant.scopes.filter((scope) => held.some((value) => scope === value));
  const label = grant.label.trim();
  return {
    input: { scopes, ...(label ? { label } : {}) },
    signature: `${scopes.join(",")}:${label}`,
  };
}

export function wifiCredentialRefreshDelay({
  ready,
  signature,
  issuedSignature,
  hasCredential,
}: {
  readonly ready: boolean;
  readonly signature: string;
  readonly issuedSignature: string | null;
  readonly hasCredential: boolean;
}): number | null {
  if (!ready) return hasCredential ? 0 : null;
  if (issuedSignature === signature) return null;
  return issuedSignature === null ? 0 : 350;
}

export async function replaceWifiCredential<E>({
  revokeCurrent,
  isCurrent,
  issue,
  revokeStale,
  settle,
}: {
  readonly revokeCurrent: () => Promise<boolean>;
  readonly isCurrent: () => boolean;
  readonly issue: () => Promise<AtomCommandResult<AuthPairingCredentialResult, E>>;
  readonly revokeStale: (id: string) => void;
  readonly settle: (result: AtomCommandResult<AuthPairingCredentialResult, E> | null) => void;
}): Promise<void> {
  const revoked = await revokeCurrent();
  if (!isCurrent()) return;
  if (!revoked) {
    settle(null);
    return;
  }
  const result = await issue();
  if (!isCurrent()) {
    if (result._tag === "Success") revokeStale(result.value.id);
    return;
  }
  settle(result);
}
