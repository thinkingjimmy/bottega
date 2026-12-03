/**
 * [INPUT]: Live host membership, account approval settings, and pending requests.
 * [OUTPUT]: Checks that users see the next actionable step and can approve outstanding requests.
 * [POS]: Unit tests for the incoming account guide.
 * [PROTOCOL]: Update this header when making changes.
 */

import { expect, it } from "vite-plus/test";
import { incomingConnectProgress } from "./AccessOnboarding.logic";

it("waits for the host to join and then advances when the other device requests access", () => {
  expect(incomingConnectProgress(false, true, false)).toEqual({
    signIn: "current",
    otherSignIn: "todo",
    approval: "todo",
  });
  expect(incomingConnectProgress(true, true, false)).toEqual({
    signIn: "done",
    otherSignIn: "current",
    approval: "todo",
  });
  expect(incomingConnectProgress(true, true, true)).toEqual({
    signIn: "done",
    otherSignIn: "done",
    approval: "current",
  });
});

it("omits approval only when the host disables it and no request remains", () => {
  expect(incomingConnectProgress(true, false, false)).toEqual({
    signIn: "done",
    otherSignIn: "current",
    approval: null,
  });
  expect(incomingConnectProgress(true, false, true).approval).toBe("current");
  expect(incomingConnectProgress(true, undefined, false).approval).toBe("todo");
});
