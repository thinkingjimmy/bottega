/**
 * [INPUT]: Linked account IDs, viewer profiles, and computer slot usage.
 * [OUTPUT]: Checks displayed account identity, when a computer can retry joining, when a turn-on asks to switch instead, and how a pending switch is read.
 * [POS]: Unit tests for Sharing & access account presentation.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { RelayClientPlanResponse } from "@t3tools/contracts/bottega";
import { expect, it } from "vite-plus/test";
import {
  isSharingAccountFull,
  linkedAccountLabel,
  planAnswerReadsFull,
  planAnswerReadsFullForTurnOn,
  sharingAccountReadsFull,
} from "./AccessAccount.logic";

it("only displays a profile that belongs to the host's linked account", () => {
  const owner = { id: "owner", label: "Owner" };
  const visitor = { id: "visitor", label: "Visitor" };
  expect(linkedAccountLabel("owner", { ...owner, label: "New name" }, owner)).toBe("New name");
  expect(linkedAccountLabel("owner", visitor, owner)).toBe("Owner");
  expect(linkedAccountLabel("owner", null, visitor)).toBe("owner");
  expect(linkedAccountLabel(null, owner, owner)).toBeNull();
});

it("keeps the join refusal until usage confirms a free slot", () => {
  expect(isSharingAccountFull(2, { used: 2, limit: 2 })).toBe(true);
  expect(isSharingAccountFull(2, { used: null, limit: 2 })).toBe(true);
  expect(isSharingAccountFull(2, { used: 1, limit: null })).toBe(true);
  expect(isSharingAccountFull(2, { used: 1, limit: 2 })).toBe(false);
  expect(isSharingAccountFull(null, { used: 2, limit: 2 })).toBe(false);
});

it("reads the account as full from a refusal or from the listing, whichever says so", () => {
  // No refusal yet, but the listing shows every place taken: the turn-on would be refused.
  expect(sharingAccountReadsFull(null, { used: 1, limit: 1 })).toBe(true);
  expect(sharingAccountReadsFull(null, { used: 3, limit: 2 })).toBe(true);
  expect(sharingAccountReadsFull(null, { used: 0, limit: 1 })).toBe(false);
  // An unknown listing says nothing; only a recorded refusal does.
  expect(sharingAccountReadsFull(null, { used: null, limit: 1 })).toBe(false);
  expect(sharingAccountReadsFull(null, { used: 1, limit: null })).toBe(false);
  expect(sharingAccountReadsFull(1, { used: null, limit: null })).toBe(true);
  // A place was freed after the refusal.
  expect(sharingAccountReadsFull(1, { used: 0, limit: 1 })).toBe(false);
});

const NOW = Date.parse("2026-03-10T12:00:00Z");

function planAnswer(patch: {
  readonly status?: "trial" | "paid" | "expired";
  readonly limit?: number;
  readonly trialEndsAt?: string | null;
  readonly validUntil?: string | null;
  readonly computersOn?: ReadonlyArray<string>;
}): RelayClientPlanResponse {
  return {
    billing: "on",
    status: patch.status ?? "paid",
    plan: "basic",
    limit: patch.limit ?? 1,
    trialEndsAt: (patch.trialEndsAt ?? null) as never,
    validUntil: (patch.validUntil ?? "2027-03-10T12:00:00Z") as never,
    expiredAt: null,
    version: 1,
    computersOn: (patch.computersOn ?? ["env-other"]).map(
      (id) => ({ environmentId: id, name: id }) as never,
    ),
    offers: [],
  };
}

it("reads the plan's own answer as full only while the plan is alive and every place is taken", () => {
  // Full: one place, and the one computer that is on is another one.
  expect(planAnswerReadsFull(planAnswer({}), "env-here" as never, NOW)).toBe(true);
  // The negative rows, one at a time.
  expect(planAnswerReadsFull(null, "env-here" as never, NOW)).toBe(false);
  expect(planAnswerReadsFull({ billing: "off" }, "env-here" as never, NOW)).toBe(false);
  expect(planAnswerReadsFull(planAnswer({ status: "expired" }), "env-here" as never, NOW)).toBe(
    false,
  );
  // A place is still free, or only this computer fills the count.
  expect(planAnswerReadsFull(planAnswer({ limit: 2 }), "env-here" as never, NOW)).toBe(false);
  expect(
    planAnswerReadsFull(planAnswer({ computersOn: ["env-here"] }), "env-here" as never, NOW),
  ).toBe(false);
  // The end has passed by the clock, whatever the cached status says.
  expect(
    planAnswerReadsFull(
      planAnswer({ validUntil: "2026-03-10T11:00:00Z" }),
      "env-here" as never,
      NOW,
    ),
  ).toBe(false);
  // A trial reads the same way, from its own end.
  expect(
    planAnswerReadsFull(
      planAnswer({ status: "trial", trialEndsAt: "2026-03-11T12:00:00Z", validUntil: null }),
      "env-here" as never,
      NOW,
    ),
  ).toBe(true);
  expect(
    planAnswerReadsFull(
      planAnswer({ status: "trial", trialEndsAt: "2026-03-09T12:00:00Z", validUntil: null }),
      "env-here" as never,
      NOW,
    ),
  ).toBe(false);
});

it("a newer listing with a free place outweighs the plan's stale full count", () => {
  const full = () => planAnswer({});
  const reads = (usage: { used: number | null; limit: number | null }) =>
    planAnswerReadsFullForTurnOn(full(), "env-here" as never, NOW, usage);
  // The listing is not loaded: nothing reads full — the turn-on goes the ordinary way.
  expect(reads({ used: null, limit: null })).toBe(false);
  // A free place in the newer listing allows the ordinary turn-on.
  expect(reads({ used: 0, limit: 1 })).toBe(false);
  // No free place: both readings agree.
  expect(reads({ used: 1, limit: 1 })).toBe(true);
  // A plan that does not read full stays not full whatever the listing says.
  expect(planAnswerReadsFullForTurnOn(null, "env-here" as never, NOW, { used: 1, limit: 1 })).toBe(
    false,
  );
});
