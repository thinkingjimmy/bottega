/**
 * [INPUT]: cachedCloudAccount helpers, managedRelaySessionAtom, and mocked expo-secure-store / Clerk instances.
 * [OUTPUT]: Unit tests for synchronous cached Connect account persistence, optimistic Relay session seeding, Clerk readiness handoff, sign-out cleanup, and account mismatch isolation.
 * [POS]: Verifies cold-start optimistic Connect session launch on mobile.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it } from "@effect/vitest";
import { managedRelaySessionAtom, setManagedRelaySession } from "@t3tools/client-runtime/relay";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import { afterEach, vi } from "vite-plus/test";

const store = new Map<string, string>();

vi.mock("expo-secure-store", () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 4,
  getItem: vi.fn((key: string) => store.get(key) ?? null),
  setItem: vi.fn((key: string, value: string) => {
    store.set(key, value);
  }),
  deleteItemAsync: vi.fn(async (key: string) => {
    store.delete(key);
  }),
}));

import { appAtomRegistry } from "../../../state/atom-registry";
import {
  cacheCloudAccountFromClerkUser,
  cachedCloudAccountAtom,
  clearCachedCloudAccount,
  disposeOptimisticCloudSession,
  handoffOptimisticCloudSession,
  readCachedCloudAccount,
  reloadCachedCloudAccountFromStorage,
  seedOptimisticCloudSession,
  type OptimisticClerkLike,
  type OptimisticClerkResources,
  type OptimisticClerkSessionLike,
} from "./cachedCloudAccount";

function makeFakeClerk(initial?: {
  client?: { id?: string | null } | null;
  user?: { id: string; fullName?: string | null } | null;
  session?: OptimisticClerkSessionLike | null;
}) {
  const listeners = new Set<(resources: OptimisticClerkResources) => void>();
  const clerk = {
    client: initial?.client,
    user: initial?.user,
    session: initial?.session,
    addListener: (listener: (resources: OptimisticClerkResources) => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
  const emit = (resources: OptimisticClerkResources) => {
    if ("client" in resources) clerk.client = resources.client;
    if ("user" in resources) clerk.user = resources.user;
    if ("session" in resources) clerk.session = resources.session;
    for (const listener of Array.from(listeners)) {
      listener(resources);
    }
  };
  return {
    clerk: clerk as unknown as OptimisticClerkLike,
    emit,
    listenerCount: () => listeners.size,
  };
}

afterEach(() => {
  disposeOptimisticCloudSession();
  clearCachedCloudAccount();
  setManagedRelaySession(appAtomRegistry, null);
  store.clear();
  vi.clearAllMocks();
});

describe("cachedCloudAccount", () => {
  it("persists and reloads signed-in account identity synchronously", () => {
    cacheCloudAccountFromClerkUser({
      id: "user_123",
      fullName: "Ada Lovelace",
      primaryEmailAddress: { emailAddress: "ada@example.com" },
      hasImage: true,
      imageUrl: "https://example.com/ada.png",
    });

    expect(readCachedCloudAccount()).toEqual({
      accountId: "user_123",
      name: "Ada Lovelace",
      email: "ada@example.com",
      displayName: "Ada Lovelace",
      initial: "A",
      avatarUrl: "https://example.com/ada.png",
    });

    appAtomRegistry.set(cachedCloudAccountAtom, null);
    expect(reloadCachedCloudAccountFromStorage()).toEqual({
      accountId: "user_123",
      name: "Ada Lovelace",
      email: "ada@example.com",
      displayName: "Ada Lovelace",
      initial: "A",
      avatarUrl: "https://example.com/ada.png",
    });

    clearCachedCloudAccount();
    expect(readCachedCloudAccount()).toBeNull();
    expect(store.size).toBe(0);
  });

  it.effect(
    "seeds managedRelaySessionAtom immediately and waits for Clerk session readiness on token reads",
    () =>
      Effect.gen(function* () {
        cacheCloudAccountFromClerkUser({
          id: "user_123",
          fullName: "Ada Lovelace",
        });
        const { clerk, emit, listenerCount } = makeFakeClerk();

        const seededAccountId = seedOptimisticCloudSession(clerk, { template: "relay" });
        expect(seededAccountId).toBe("user_123");

        const session = appAtomRegistry.get(managedRelaySessionAtom);
        expect(session?.accountId).toBe("user_123");

        // Token read awaits Clerk instead of returning null immediately.
        const tokenFiber = yield* Effect.forkChild(session!.readClerkToken());
        yield* Effect.yieldNow;
        expect(listenerCount()).toBe(1);

        // Offline client_init placeholder does not abort the optimistic wait.
        emit({ client: { id: "client_init" }, user: null, session: null });
        expect(listenerCount()).toBe(1);

        const getToken = vi.fn(async () => "clerk-jwt-123");
        emit({
          client: { id: "client_real" },
          user: { id: "user_123" },
          session: { id: "sess_1", getToken },
        });

        expect(yield* Fiber.join(tokenFiber)).toBe("clerk-jwt-123");
        expect(getToken).toHaveBeenCalledWith({ template: "relay" });
        expect(listenerCount()).toBe(0);
      }),
  );

  it.effect(
    "keeps the same managedRelaySession instance when Clerk confirms the same account and hands off pending reads",
    () =>
      Effect.gen(function* () {
        cacheCloudAccountFromClerkUser({ id: "user_123" });
        const { clerk, listenerCount } = makeFakeClerk();

        seedOptimisticCloudSession(clerk);
        const optimisticSession = appAtomRegistry.get(managedRelaySessionAtom);
        expect(optimisticSession?.accountId).toBe("user_123");

        const pendingFiber = yield* Effect.forkChild(optimisticSession!.readClerkToken());
        yield* Effect.yieldNow;
        expect(listenerCount()).toBe(1);

        const liveTokenReader = vi.fn(async () => "live-clerk-jwt");
        handoffOptimisticCloudSession(liveTokenReader);
        setManagedRelaySession(appAtomRegistry, {
          accountId: "user_123",
          readClerkToken: liveTokenReader,
        });

        // Updating the token reader for the same account preserves session identity (no reconnect).
        expect(appAtomRegistry.get(managedRelaySessionAtom)).toBe(optimisticSession);
        expect(yield* Fiber.join(pendingFiber)).toBe("live-clerk-jwt");
        expect(listenerCount()).toBe(0);
      }),
  );

  it.effect("resolves null immediately when Clerk confirms sign-out or a different account", () =>
    Effect.gen(function* () {
      cacheCloudAccountFromClerkUser({ id: "user_123" });
      const { clerk, emit, listenerCount } = makeFakeClerk();

      seedOptimisticCloudSession(clerk);
      const session = appAtomRegistry.get(managedRelaySessionAtom)!;
      const pendingFiber = yield* Effect.forkChild(session.readClerkToken());
      yield* Effect.yieldNow;
      expect(listenerCount()).toBe(1);

      emit({ client: { id: "client_real" }, user: null, session: null });
      expect(yield* Fiber.join(pendingFiber)).toBeNull();
      expect(listenerCount()).toBe(0);
    }),
  );
});
