/**
 * [INPUT]: A relay request's failure with the relay's typed refusal, and a resolver of the user's language.
 * [OUTPUT]: Checks that the reason shown in a toast is resolved in the user's language, not left in English.
 * [POS]: Unit test for relayFailureReason.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import { ManagedRelay } from "@t3tools/client-runtime/relay";
import { RelayPlanExpiredError } from "@t3tools/contracts/bottega";
import { type M, mSource } from "gt-react";
import { expect, it } from "vite-plus/test";

import { relayFailureReason } from "./relayFailureReason";

it("gives the relay's refusal in the user's language", () => {
  // Stands in for a locale: every sentence it resolves is marked.
  const inLocale = ((...args: Parameters<M>) => `[zh] ${mSource(...args)}`) as M;
  const refused = new ManagedRelay.ManagedRelayRequestFailedError({
    action: "link relay environment",
    cause: null,
    relayError: new RelayPlanExpiredError({
      code: "plan_expired",
      expiredAt: null,
      traceId: "trace-1",
    }),
  });

  expect(relayFailureReason(refused, inLocale)).toMatch(/^\[zh\] /);
});
