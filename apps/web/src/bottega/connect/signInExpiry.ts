/**
 * [INPUT]: What Clerk reports about the sign-in of this app, and the current time.
 * [OUTPUT]: Whether the last sign-in ended by itself, decided once when it ends.
 * [POS]: Lets the Connect cards say "expired" only when it is true. A switch of accounts or a sign-out elsewhere looks the same to them.
 * [PROTOCOL]: Update this header when making changes.
 */
import { isClientFromClerkApi } from "@t3tools/client-runtime/relay";
import * as Schema from "effect/Schema";

import {
  readLocalStorageValue,
  useLocalStorage,
  writeLocalStorageValue,
} from "~/hooks/useLocalStorage";

const STORAGE_KEY = "bottega.connect.sign-in-end";
/** The end of the present sign-in, or how the last one ended. */
const SignInEnd = Schema.NullOr(Schema.Union([Schema.Number, Schema.Literal("expired")]));
type SignInEnd = typeof SignInEnd.Type;

/** Clerk ends a sign-in by its own clock, which can be ahead of this computer's. */
const CLOCK_TOLERANCE_MS = 5 * 60_000;

interface ClerkResources {
  readonly client?: { readonly id?: string | null | undefined } | null | undefined;
  readonly session?: { readonly expireAt: Date } | null | undefined;
  readonly user?: object | null | undefined;
}

export function nextSignInEnd(
  end: SignInEnd,
  { client, session, user }: ClerkResources,
  now: number,
): SignInEnd {
  // Offline, Clerk makes up a client, and its session ends at once.
  if (!isClientFromClerkApi(client)) return end;
  if (session) return session.expireAt.getTime();
  if (user !== null || typeof end !== "number") return end;
  return now + CLOCK_TOLERANCE_MS >= end ? "expired" : null;
}

export function watchSignInEnd(clerk: {
  readonly addListener: (listener: (resources: ClerkResources) => void) => () => void;
}): () => void {
  return clerk.addListener((resources) => {
    const end = readLocalStorageValue(STORAGE_KEY, null, SignInEnd);
    const next = nextSignInEnd(end, resources, Date.now());
    // Clerk reports each refresh of a token.
    if (next !== end)
      writeLocalStorageValue(STORAGE_KEY, next, null, SignInEnd, { keepRejected: true });
  });
}

export function useSignInExpired(): boolean {
  return useLocalStorage(STORAGE_KEY, null, SignInEnd)[0] === "expired";
}
