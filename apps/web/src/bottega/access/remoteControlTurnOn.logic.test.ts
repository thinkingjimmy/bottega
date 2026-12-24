/**
 * [INPUT]: runRemoteControlTurnOn with ports the test answers (the sign-in, the plan as last read and as read now, the computer's resume and the ordinary link), a paused computer's answers, and the relay's refusals of a link.
 * [OUTPUT]: Checks one turn-on: a paused computer asks for its tunnel whatever else reads; the relay's refusal of the link for an ended plan is an answer; the plan is read before the link only for a server that knows plans and only when it last read "ended"; a turn-on whose sign-in changed while it waited ends without an outcome and sends nothing more. And when a refusal of an ended plan still stands: a newer plan read that is not ended clears it, a read with equal content, a failed one, or none yet does not.
 * [POS]: Unit tests for remoteControlTurnOn.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import { ManagedRelay } from "@t3tools/client-runtime/relay";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import {
  type RelayClientPlanResponse,
  RelayPlanExpiredError,
  RelayPlanFullError,
} from "@t3tools/contracts/bottega";
import { expect, it } from "vite-plus/test";

import {
  linkRefusedByEndedPlan,
  refusalShown,
  type RemoteControlTurnOnLink,
  resumeAnswerAsLink,
  runRemoteControlTurnOn,
} from "./remoteControlTurnOn.logic";

interface Scenario {
  readonly paused?: boolean;
  /** The computer's server reports no state: it knows no plans. */
  readonly olderHost?: boolean;
  /** What the relay last said about the plan in this client, and what it says when asked now. */
  readonly planRead?: "ended" | "not ended";
  readonly planNow?: "ended" | "not ended";
  readonly accountReadsFull?: boolean;
  readonly resume?: RemoteControlTurnOnLink;
  readonly link?: RemoteControlTurnOnLink;
  /** The account signs out while this request waits for its answer. */
  readonly signOutDuring?: "plan read" | "link" | "resume";
}

/** One turn-on. `sent` has every request in the order it was sent. */
async function turnOn(scenario: Scenario) {
  const sent: Array<string> = [];
  let session: object | null = { accountId: "account-1" };
  const answer = <A>(request: Scenario["signOutDuring"] & string, value: A) => {
    sent.push(request);
    if (scenario.signOutDuring === request) session = null;
    return Promise.resolve(value);
  };
  const outcome = await runRemoteControlTurnOn({
    session: () => session,
    paused: scenario.paused === true,
    hostKnowsPlans: scenario.olderHost !== true,
    planReadsEnded: () => scenario.planRead === "ended",
    planEndedNow: () => answer("plan read", (scenario.planNow ?? scenario.planRead) === "ended"),
    accountReadsFull: scenario.accountReadsFull === true,
    resume: () => answer("resume", scenario.resume ?? "linked"),
    link: () => answer("link", scenario.link ?? "linked"),
  });
  return { outcome, sent: sent.join(" → ") };
}

it.each<[string, Scenario, string, string]>([
  ["an account with room", {}, "turning-on", "link"],
  ["an account that reads full", { accountReadsFull: true }, "offer-switch", ""],
  [
    "the relay refuses the link for a full account",
    { link: "account-full" },
    "offer-switch",
    "link",
  ],
  ["the link fails", { link: "failed" }, "failed", "link"],

  // The relay's refusal is the truth about an ended plan, whatever this client had read.
  ["the relay refuses the link for an ended plan", { link: "paused" }, "refused-by-plan", "link"],
  [
    "the relay refuses the link of an older host for an ended plan",
    { olderHost: true, planRead: "ended", link: "paused" },
    "refused-by-plan",
    "link",
  ],
  // The plan read before the link only saves the request.
  ["the plan read ended, and still has", { planRead: "ended" }, "refused-by-plan", "plan read"],
  [
    "the plan read ended, and an account without a plan reads full",
    { planRead: "ended", accountReadsFull: true },
    "refused-by-plan",
    "plan read",
  ],
  [
    "the plan read ended, and was bought a moment ago",
    { planRead: "ended", planNow: "not ended" },
    "turning-on",
    "plan read → link",
  ],
  // A server that knows no plans turns on as it always did.
  [
    "an older host whose plan read ended",
    { olderHost: true, planRead: "ended" },
    "turning-on",
    "link",
  ],

  // A paused computer is on for the account already: it counts in a full account, and its
  // plan may be back before this client has read it.
  [
    "a paused computer",
    { paused: true, planRead: "ended", accountReadsFull: true },
    "turning-on",
    "resume",
  ],
  [
    "a paused computer that the plan still refuses",
    { paused: true, resume: "paused" },
    "refused-by-plan",
    "resume",
  ],
  [
    "a paused computer that gives no answer",
    { paused: true, resume: "failed" },
    "failed",
    "resume",
  ],

  // The turn-on belongs to the sign-in that started it.
  [
    "the account signs out while the plan is read",
    { planRead: "ended", planNow: "not ended", signOutDuring: "plan read" },
    "abandoned",
    "plan read",
  ],
  [
    "the account signs out while the plan is read, and the plan has ended",
    { planRead: "ended", signOutDuring: "plan read" },
    "abandoned",
    "plan read",
  ],
  [
    "the account signs out while the relay refuses the link",
    { link: "paused", signOutDuring: "link" },
    "abandoned",
    "link",
  ],
  [
    "the account signs out while a paused computer answers",
    { paused: true, resume: "paused", signOutDuring: "resume" },
    "abandoned",
    "resume",
  ],
])("%s", async (_, scenario, outcome, sent) => {
  expect(await turnOn(scenario)).toEqual({ outcome, sent });
});

it.each([
  [{ status: "on" }, "linked"],
  // The plan still refuses the computer: the control says so, and nothing failed.
  [{ status: "paused" }, "paused"],
  // The computer's state moved under the request, or it gave no answer.
  [{ status: "tunnel_limit", limit: 1 }, "failed"],
  [{ status: "connector_not_started" }, "failed"],
  [null, "failed"],
] as const)("a paused computer's answer %j ends the turn-on as %s", (answer, link) => {
  expect(resumeAnswerAsLink(answer)).toBe(link);
});

it("reads the relay's refusal of a link for an ended plan, and no other failure, as that answer", () => {
  const refused = (relayError: RelayPlanExpiredError | RelayPlanFullError | undefined) =>
    new Error("environment-links failed", {
      cause: new ManagedRelay.ManagedRelayRequestFailedError({
        action: "link relay environment",
        cause: null,
        ...(relayError === undefined ? {} : { relayError }),
      }),
    });
  const ended = new RelayPlanExpiredError({ code: "plan_expired", expiredAt: null, traceId: "t" });
  const full = new RelayPlanFullError({
    code: "plan_full",
    limit: 1,
    computersOn: [{ environmentId: EnvironmentId.make("studio"), name: "Studio Mac" }],
    traceId: "t",
  });
  expect(linkRefusedByEndedPlan(refused(ended))).toBe(true);
  expect(linkRefusedByEndedPlan(refused(full))).toBe(false);
  expect(linkRefusedByEndedPlan(refused(undefined))).toBe(false);
  expect(linkRefusedByEndedPlan(new Error("socket closed"))).toBe(false);
});

it.each([
  ["a cached trial plan and a failed refresh (the same object)", "trial", "same", true, false],
  ["a refreshed plan that is ended", "trial", "ended", true, false],
  ["an ended plan, then a paid one", "ended", "paid", false, false],
  ["no plan read yet", "trial", "none", true, false],
  ["another sign-in", "trial", "paid", false, true],
] as const)(
  "the refusal of an ended plan stands: %s",
  (_, captured, now, expected, otherSession) => {
    const plan = (
      status: "trial" | "paid" | "expired",
      version: number,
    ): RelayClientPlanResponse => ({
      billing: "on",
      status,
      plan: status === "trial" ? null : "basic",
      limit: 1,
      trialEndsAt: null,
      validUntil: null,
      expiredAt: status === "expired" ? "2027-01-01T00:00:00Z" : null,
      version,
      computersOn: [],
      offers: [],
    });
    const trial = plan("trial", 1);
    const capturedPlan =
      captured === "trial" ? trial : captured === "ended" ? plan("expired", 2) : null;
    const session = { accountId: "account-1" };
    const refusal = { session, plan: capturedPlan };
    const nowPlan =
      now === "same"
        ? capturedPlan
        : now === "none"
          ? null
          : plan(now === "ended" ? "expired" : "paid", 3);
    expect(
      refusalShown({
        refusal,
        session: otherSession ? { accountId: "account-2" } : session,
        plan: nowPlan,
      }),
    ).toBe(expected);
  },
);
