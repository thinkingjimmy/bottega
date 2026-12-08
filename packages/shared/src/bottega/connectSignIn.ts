/**
 * [INPUT]: The live account session id of the signed-in user.
 * [OUTPUT]: The opaque sign-in id a client presents on Connect token exchanges.
 * [POS]: Shared per-sign-in identity rule used by web and mobile; the id changes each time the account signs in on the device.
 * [PROTOCOL]: Update this header when making changes.
 */

import { sha256 } from "@noble/hashes/sha2";

const SIGN_IN_ID_LENGTH = 32;

function toHex(bytes: Uint8Array): string {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Opaque id of one account sign-in: first 32 hex chars of SHA-256("bottega-connect-sign-in:" + sessionId). */
export function connectSignInId(sessionId: string): string {
  return toHex(sha256(new TextEncoder().encode(`bottega-connect-sign-in:${sessionId}`))).slice(
    0,
    SIGN_IN_ID_LENGTH,
  );
}

export interface ConnectSignIn {
  /** Sets where the live account session id is read from; null when signed out. */
  readonly observe: (readSessionId: (() => string | null | undefined) | null) => void;
  /** The sign-in id of the session right now, or undefined when there is none. */
  readonly current: () => string | undefined;
}

export function makeConnectSignIn(): ConnectSignIn {
  let readSessionId: (() => string | null | undefined) | null = null;
  let memoizedSessionId: string | undefined;
  let memoizedId: string | undefined;
  return {
    observe: (reader) => {
      readSessionId = reader;
    },
    current: () => {
      const sessionId = readSessionId?.()?.trim();
      if (!sessionId) return undefined;
      if (sessionId !== memoizedSessionId) {
        memoizedSessionId = sessionId;
        memoizedId = connectSignInId(sessionId);
      }
      return memoizedId;
    },
  };
}

export const connectSignIn: ConnectSignIn = makeConnectSignIn();
