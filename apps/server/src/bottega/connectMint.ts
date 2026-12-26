/**
 * [INPUT]: A verified relay mint, the spent pairing id and the local account's denial records.
 * [OUTPUT]: The login bound to that mint and a guard for Connect exchanges and renewals.
 * [POS]: Never use the current device record as proof of the login that issued a credential.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { AuthClientMetadata } from "@t3tools/contracts/auth";
import type { ConnectNoticeIdentity } from "@t3tools/contracts/bottega";
import type * as Digest from "effect/crypto/Digest";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import {
  ServerAuthConnectDevicesError,
  ServerAuthInvalidCredentialError,
} from "../auth/EnvironmentAuth.ts";
import type { ServerSecretStore } from "../auth/ServerSecretStore.ts";
import { CLOUD_LINKED_USER_ID } from "../cloud/config.ts";
import type { ConnectAccessStore } from "./connectAccessStore.ts";
import { ConnectCheckPending, type ConnectHostChecks } from "./connectHostChecks.ts";
import { resolveConnectLinkBinding } from "./connectTokenRenewal.ts";

const storageError = (cause: unknown) => new ServerAuthConnectDevicesError({ cause });

export function makeConnectMintGuard(
  store: ConnectAccessStore,
  checks: ConnectHostChecks,
  secrets: ServerSecretStore["Service"],
  digest: Digest.Digest["Service"],
) {
  const account = secrets.get(CLOUD_LINKED_USER_ID).pipe(
    Effect.map((id) => (Option.isSome(id) ? new TextDecoder().decode(id.value) : undefined)),
    Effect.mapError(storageError),
  );

  const checkLogin = Effect.fnUntraced(function* (key: string, login?: string) {
    const userId = yield* account;
    if (
      userId &&
      (yield* store.deniedVersion(userId, key, login).pipe(Effect.mapError(storageError))) !==
        undefined
    ) {
      return yield* new ServerAuthInvalidCredentialError({ connectRefusalReason: "signed_out" });
    }
  });

  const current = Effect.gen(function* () {
    const binding = yield* resolveConnectLinkBinding(secrets, digest);
    const owner = yield* account;
    if (
      !owner ||
      Option.isNone(binding) ||
      (checks.enabled && (yield* checks.window)?.evidence.binding !== binding.value)
    ) {
      return yield* new ConnectCheckPending({});
    }
    return { account: owner, binding: binding.value };
  });

  const prepare = Effect.fnUntraced(function* (identity?: { userId: string; signInId?: string }) {
    if (!identity) {
      if (checks.enabled) return yield* new ConnectCheckPending({});
      return undefined;
    }
    const link = yield* current;
    if (link.account !== identity.userId) return yield* new ConnectCheckPending({});
    return { ...link, login: identity.signInId };
  });
  const bind = Effect.fnUntraced(function* (
    id: string,
    expires: number,
    claim: Effect.Success<ReturnType<typeof prepare>>,
  ) {
    if (claim)
      yield* store
        .bindMint(id, claim.account, claim.binding, claim.login, expires)
        .pipe(Effect.mapError(storageError));
  });
  const matches = Effect.fnUntraced(function* (
    id: string,
    claim: Effect.Success<ReturnType<typeof prepare>>,
  ) {
    const saved = yield* store.mint(id).pipe(Effect.mapError(storageError));
    return (
      saved?.binding === claim?.binding &&
      saved?.account === claim?.account &&
      (saved?.login ?? undefined) === claim?.login
    );
  });

  const exchange = Effect.fnUntraced(function* (
    id: string | undefined,
    key: string | undefined,
    client: AuthClientMetadata,
  ) {
    const mint = id ? yield* store.mint(id).pipe(Effect.mapError(storageError)) : undefined;
    if (checks.enabled && !mint) return yield* new ConnectCheckPending({});
    if (mint) {
      const link = yield* current;
      if (
        mint.account !== link.account ||
        mint.binding !== link.binding ||
        (mint.login && client.signInId && mint.login !== client.signInId)
      ) {
        return yield* new ServerAuthInvalidCredentialError({});
      }
    }
    const identity: ConnectNoticeIdentity | undefined = mint?.login
      ? { userId: mint.account, signInId: mint.login }
      : undefined;
    // Legacy relay proofs cannot attest to a replacement login after a denial.
    if (key)
      yield* checkLogin(key, identity?.signInId ?? (checks.enabled ? undefined : client.signInId));
    return { client: identity ? { ...client, signInId: identity.signInId } : client, identity };
  });
  return { prepare, bind, matches, exchange, checkLogin };
}
