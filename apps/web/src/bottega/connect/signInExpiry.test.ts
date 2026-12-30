/**
 * [INPUT]: The reports of Clerk during the life of a sign-in.
 * [OUTPUT]: Coverage for when the Connect cards may say that a sign-in expired.
 * [POS]: A wrong yes would give a false reason for a sign-out.
 * [PROTOCOL]: Update this header when making changes.
 */
import { expect, it } from "vite-plus/test";

import { nextSignInEnd } from "./signInExpiry";

const DAY = 86_400_000;
const END = Date.UTC(2026, 11, 30, 9, 22);
const client = { id: "client_1" };
const signedIn = { client, session: { expireAt: new Date(END) }, user: {} };
const signedOut = { client, session: null, user: null };

it("calls a sign-in expired only when it was over at its end", () => {
  const end = nextSignInEnd(null, signedIn, END - 7 * DAY);
  expect(nextSignInEnd(end, signedOut, END + 240_000)).toBe("expired");
  // This clock is a little behind.
  expect(nextSignInEnd(end, signedOut, END - 60_000)).toBe("expired");
  // The user left earlier, and the old end passes later.
  const left = nextSignInEnd(end, signedOut, END - 3 * DAY);
  expect(nextSignInEnd(left, signedOut, END + DAY)).toBeNull();
});

it("keeps the reason until the next sign-in", () => {
  expect(nextSignInEnd("expired", signedOut, END + DAY)).toBe("expired");
  expect(nextSignInEnd("expired", signedIn, END - DAY)).toBe(END);
});

it("ignores what Clerk makes up while it is offline or loading", () => {
  const offline = { client: { id: "client_init" }, session: { expireAt: new Date(0) }, user: {} };
  expect(nextSignInEnd(END, offline, END - DAY)).toBe(END);
  expect(nextSignInEnd(END, { client: undefined, session: null, user: null }, END + DAY)).toBe(END);
  expect(nextSignInEnd(END, { client, session: undefined, user: undefined }, END + DAY)).toBe(END);
});
