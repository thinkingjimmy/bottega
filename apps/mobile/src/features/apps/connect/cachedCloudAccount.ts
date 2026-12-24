/**
 * [INPUT]: Clerk auth/user resources, expo-secure-store, managedRelaySessionAtom, and connectSignIn.
 * [OUTPUT]: Synchronous cached Connect account storage, reactive atom, and optimistic cold-start Relay session seeding.
 * [POS]: Lets mobile Connect launch and render signed-in UI immediately without blocking on Clerk /v1/client.
 * [PROTOCOL]: Update this header when making changes.
 */

import { managedRelaySessionAtom, setManagedRelaySession } from "@t3tools/client-runtime/relay";
import {
  resolveConnectAccountIdentity,
  type ConnectAccountIdentity,
  type ConnectAccountUserLike,
} from "@t3tools/shared/bottega/connect";
import { connectSignIn } from "@t3tools/shared/bottega/connectSignIn";
import * as Atom from "effect/reactivity/Atom";
import * as SecureStore from "expo-secure-store";

import { appAtomRegistry } from "../../../state/atom-registry";
import * as NativeWebSocket from "../../../native/nativeWebSocket";

const CACHED_CLOUD_ACCOUNT_KEY = "bottega.connect.cached-account.v1";

function secureStoreOptions(): SecureStore.SecureStoreOptions {
  return typeof SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY === "number"
    ? { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY }
    : {};
}

export interface CachedCloudAccount extends ConnectAccountIdentity {
  readonly accountId: string;
}

export interface OptimisticClerkTokenOptions {
  readonly template?: string | undefined;
}

export interface OptimisticClerkSessionLike {
  readonly id?: string | null | undefined;
  readonly getToken: (options?: OptimisticClerkTokenOptions) => Promise<string | null>;
}

export interface OptimisticClerkClientLike {
  readonly id?: string | null | undefined;
}

export interface OptimisticClerkUserLike extends ConnectAccountUserLike {
  readonly id: string;
}

export interface OptimisticClerkResources {
  readonly client?: OptimisticClerkClientLike | null | undefined;
  readonly user?: OptimisticClerkUserLike | null | undefined;
  readonly session?: OptimisticClerkSessionLike | null | undefined;
}

export interface OptimisticClerkLike {
  readonly client?: OptimisticClerkClientLike | null | undefined;
  readonly user?: OptimisticClerkUserLike | null | undefined;
  readonly session?: OptimisticClerkSessionLike | null | undefined;
  readonly addListener: (listener: (resources: OptimisticClerkResources) => void) => () => void;
}

function isClientFromClerkApi(
  source: OptimisticClerkResources | OptimisticClerkLike | null | undefined,
): boolean {
  // oxlint-disable-next-line t3code/no-rpc-permission-bypass -- Reads Clerk's auth client resource, not an RPC client.
  const clerkClient = source?.client;
  return Boolean(clerkClient?.id) && clerkClient?.id !== "client_init";
}

function nullableString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function parseCachedCloudAccount(raw: string | null | undefined): CachedCloudAccount | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return null;
    const record = parsed as Record<string, unknown>;
    const accountId = nullableString(record.accountId);
    if (!accountId) return null;
    const name = nullableString(record.name);
    const email = nullableString(record.email);
    const displayName = nullableString(record.displayName) ?? name ?? email;
    const initial =
      nullableString(record.initial) ?? ([...(displayName ?? "B")][0] ?? "B").toUpperCase();
    const avatarUrl = nullableString(record.avatarUrl);
    return {
      accountId,
      name,
      email,
      displayName,
      initial,
      avatarUrl,
    };
  } catch {
    return null;
  }
}

function sameCachedCloudAccount(
  left: CachedCloudAccount | null,
  right: CachedCloudAccount | null,
): boolean {
  if (left === right) return true;
  if (left === null || right === null) return false;
  return (
    left.accountId === right.accountId &&
    left.name === right.name &&
    left.email === right.email &&
    left.displayName === right.displayName &&
    left.initial === right.initial &&
    left.avatarUrl === right.avatarUrl
  );
}

export function readCachedCloudAccountFromStorage(): CachedCloudAccount | null {
  try {
    if (typeof SecureStore.getItem !== "function") return null;
    return parseCachedCloudAccount(
      SecureStore.getItem(CACHED_CLOUD_ACCOUNT_KEY, secureStoreOptions()),
    );
  } catch {
    return null;
  }
}

export const cachedCloudAccountAtom = Atom.make<CachedCloudAccount | null>(
  readCachedCloudAccountFromStorage(),
).pipe(Atom.keepAlive, Atom.withLabel("bottega:cached-cloud-account"));

export function readCachedCloudAccount(): CachedCloudAccount | null {
  return appAtomRegistry.get(cachedCloudAccountAtom);
}

export function reloadCachedCloudAccountFromStorage(): CachedCloudAccount | null {
  const next = readCachedCloudAccountFromStorage();
  if (!sameCachedCloudAccount(appAtomRegistry.get(cachedCloudAccountAtom), next)) {
    appAtomRegistry.set(cachedCloudAccountAtom, next);
  }
  return next;
}

export function writeCachedCloudAccount(account: CachedCloudAccount): void {
  const current = appAtomRegistry.get(cachedCloudAccountAtom);
  if (sameCachedCloudAccount(current, account)) {
    return;
  }
  appAtomRegistry.set(cachedCloudAccountAtom, account);
  const serialized = JSON.stringify(account);
  const options = secureStoreOptions();
  try {
    if (typeof SecureStore.setItem === "function") {
      SecureStore.setItem(CACHED_CLOUD_ACCOUNT_KEY, serialized, options);
      return;
    }
    if (typeof SecureStore.setItemAsync === "function") {
      void SecureStore.setItemAsync(CACHED_CLOUD_ACCOUNT_KEY, serialized, options).catch(
        () => undefined,
      );
    }
  } catch {
    // Keychain can be temporarily unavailable when the device is locked.
  }
}

export function cacheCloudAccountFromClerkUser(
  user: (ConnectAccountUserLike & { readonly id?: string | null | undefined }) | null | undefined,
  fallbackAccountId?: string | null,
): void {
  const accountId = nullableString(user?.id) ?? nullableString(fallbackAccountId);
  if (!accountId) return;
  if (user && nullableString(user.id)) {
    const identity = resolveConnectAccountIdentity(user);
    writeCachedCloudAccount({
      accountId,
      ...identity,
    });
    return;
  }
  const current = appAtomRegistry.get(cachedCloudAccountAtom);
  if (current?.accountId === accountId) {
    return;
  }
  writeCachedCloudAccount({
    accountId,
    name: null,
    email: null,
    displayName: null,
    initial: "B",
    avatarUrl: null,
  });
}

export function clearCachedCloudAccount(): void {
  NativeWebSocket.discardPreconnectedSockets();
  if (appAtomRegistry.get(cachedCloudAccountAtom) !== null) {
    appAtomRegistry.set(cachedCloudAccountAtom, null);
  }
  try {
    if (typeof SecureStore.deleteItemAsync === "function") {
      void SecureStore.deleteItemAsync(CACHED_CLOUD_ACCOUNT_KEY, secureStoreOptions()).catch(
        () => undefined,
      );
    }
  } catch {
    // Best-effort removal when Keychain is temporarily unavailable.
  }
}

export interface OptimisticClerkTokenReader {
  readonly readToken: () => Promise<string | null>;
  readonly handoff: (readLiveToken: () => Promise<string | null>) => void;
  readonly dispose: () => void;
}

/**
 * Reads a Clerk Relay token once Clerk has loaded the matching session.
 * While Clerk is still bootstrapping /v1/client, callers await readiness instead
 * of immediately receiving null and tripping authentication-blocked state.
 */
export function createOptimisticClerkTokenReader(
  clerk: OptimisticClerkLike,
  expectedAccountId: string,
  tokenOptions?: OptimisticClerkTokenOptions,
): OptimisticClerkTokenReader {
  let disposed = false;
  let handedOffReader: (() => Promise<string | null>) | null = null;
  const activeWaiters = new Set<(next: Promise<string | null> | string | null) => void>();

  const readToken = (): Promise<string | null> => {
    if (disposed) return Promise.resolve(null);
    if (handedOffReader !== null) return handedOffReader();
    if (clerk.user && clerk.user.id !== expectedAccountId) {
      return Promise.resolve(null);
    }
    if (clerk.session) {
      return clerk.session.getToken(tokenOptions);
    }
    if (clerk.user === null && isClientFromClerkApi(clerk)) {
      return Promise.resolve(null);
    }

    return new Promise<string | null>((resolve) => {
      let settled = false;
      let unsubscribe = () => {};
      const finish = (value: Promise<string | null> | string | null) => {
        if (settled) return;
        settled = true;
        activeWaiters.delete(finish);
        unsubscribe();
        resolve(value);
      };
      activeWaiters.add(finish);
      unsubscribe = clerk.addListener((resources) => {
        if (settled) return;
        const user = resources.user !== undefined ? resources.user : clerk.user;
        if (user && user.id !== expectedAccountId) {
          finish(null);
          return;
        }
        const session = resources.session ?? clerk.session;
        if (session) {
          finish(session.getToken(tokenOptions));
          return;
        }
        if (user === null && (isClientFromClerkApi(resources) || isClientFromClerkApi(clerk))) {
          finish(null);
        }
      });
    });
  };

  return {
    readToken,
    handoff: (readLiveToken) => {
      if (disposed) return;
      handedOffReader = readLiveToken;
      const waiters = Array.from(activeWaiters);
      activeWaiters.clear();
      for (const finish of waiters) {
        finish(readLiveToken());
      }
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      handedOffReader = null;
      const waiters = Array.from(activeWaiters);
      activeWaiters.clear();
      for (const finish of waiters) {
        finish(null);
      }
    },
  };
}

let activeOptimisticReader: OptimisticClerkTokenReader | null = null;

export function handoffOptimisticCloudSession(readLiveToken: () => Promise<string | null>): void {
  activeOptimisticReader?.handoff(readLiveToken);
  activeOptimisticReader = null;
}

export function disposeOptimisticCloudSession(): void {
  activeOptimisticReader?.dispose();
  activeOptimisticReader = null;
}

/**
 * Seeds `managedRelaySessionAtom` from the last signed-in Connect account before Clerk
 * finishes loading so hosts with cached or directly renewable DPoP tokens connect at t=0.
 */
export function seedOptimisticCloudSession(
  clerk: OptimisticClerkLike,
  tokenOptions?: OptimisticClerkTokenOptions,
): string | null {
  const cached = appAtomRegistry.get(cachedCloudAccountAtom);
  if (!cached) return null;
  if (appAtomRegistry.get(managedRelaySessionAtom) !== null) {
    return cached.accountId;
  }
  disposeOptimisticCloudSession();
  connectSignIn.observe(() => clerk.session?.id);
  const reader = createOptimisticClerkTokenReader(clerk, cached.accountId, tokenOptions);
  activeOptimisticReader = reader;
  setManagedRelaySession(appAtomRegistry, {
    accountId: cached.accountId,
    readClerkToken: reader.readToken,
  });
  return cached.accountId;
}
