/**
 * [INPUT]: Synthetic Clerk session ids.
 * [OUTPUT]: Unit tests for the per-sign-in id derivation and live-session reading.
 * [POS]: Regression tests for connectSignIn.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it } from "vite-plus/test";

import { connectSignInId, makeConnectSignIn } from "./connectSignIn.ts";

describe("connectSignInId", () => {
  it("is opaque, stable per session, and different across sessions", () => {
    const id = connectSignInId("sess_secret_abcdef");
    expect(id).toHaveLength(32);
    expect(id).toMatch(/^[0-9a-f]{32}$/);
    expect(id).not.toContain("sess_secret_abcdef");
    expect(connectSignInId("sess_secret_abcdef")).toBe(id);
    expect(connectSignInId("sess_other")).not.toBe(id);
  });
});

describe("makeConnectSignIn", () => {
  it("has no id without a reader or with a null or blank session id", () => {
    const state = makeConnectSignIn();
    expect(state.current()).toBeUndefined();
    state.observe(() => null);
    expect(state.current()).toBeUndefined();
    state.observe(() => "   ");
    expect(state.current()).toBeUndefined();
    state.observe(null);
    expect(state.current()).toBeUndefined();
  });

  it("reads the live session id on every call, so a new session needs no re-observe", () => {
    let sessionId: string | null = "sess-1";
    const state = makeConnectSignIn();
    state.observe(() => sessionId);
    expect(state.current()).toBe(connectSignInId("sess-1"));
    sessionId = "sess-2";
    expect(state.current()).toBe(connectSignInId("sess-2"));
    sessionId = null;
    expect(state.current()).toBeUndefined();
  });
});
