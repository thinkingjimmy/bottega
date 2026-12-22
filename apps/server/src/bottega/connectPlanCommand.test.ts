/**
 * [INPUT]: The command harness of connectCommand.testkit.ts, an in-memory relay with the plan of an account, and the secrets a computer holds.
 * [OUTPUT]: What `bottega connect status` prints about the account's plan and a paused computer, what `bottega connect buy` asks the relay and the running server and what it prints, and the plan in one line (planSummary).
 * [POS]: The command-level coverage of Bottega Connect plans. The pause and the recovery a host makes are covered in connectPlan.lifecycle.testkit.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import type { RelayClientPlanResponse } from "@t3tools/contracts";
import * as NetService from "@t3tools/shared/Net";
import { assert, describe, it } from "@effect/vitest";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { CLOUD_CLI_DESIRED_LINK_SECRET } from "../cloud/CliState.ts";
import {
  CLOUD_ENDPOINT_RUNTIME_CONFIG,
  CLOUD_LINKED_USER_ID,
  RELAY_ENVIRONMENT_CREDENTIAL_SECRET,
} from "../cloud/config.ts";
import {
  CLI_SIGN_IN_SECRET,
  cliSignIn,
  ENVIRONMENT_ID,
  RELAY_URL,
  runConnectCommand,
} from "./connectCommand.testkit.ts";
import { planSummary } from "./connectPlanAccount.ts";
import { CLOUD_REMOTE_CONTROL_PAUSED } from "./remoteControlMark.ts";

const PLAN = "GET /v1/client/plan";
const PURCHASE_LINK = "POST /v1/client/plan/purchase-link";
const PLAN_CHECK = "POST /api/connect/plan/check";
const CHECKOUT = "https://billing.example.test/checkout?token=signed";
const DAY = 24 * 60 * 60 * 1_000;
const iso = (millis: number) => DateTime.formatIso(DateTime.makeUnsafe(millis));

/** A member of the account that the command line signed in. */
const member = {
  [CLI_SIGN_IN_SECRET]: cliSignIn,
  [CLOUD_CLI_DESIRED_LINK_SECRET]: "managed",
  [CLOUD_LINKED_USER_ID]: "user_1",
  [RELAY_ENVIRONMENT_CREDENTIAL_SECRET]: "relay_credential",
};
const onMember = { ...member, [CLOUD_ENDPOINT_RUNTIME_CONFIG]: "{}" };
const pausedMember = { ...member, [CLOUD_REMOTE_CONTROL_PAUSED]: "true" };

const offer = (name: "basic" | "pro" | "upgrade-pro", label: string) => ({
  offer: name,
  name: label,
  currency: "USD",
  amountMinor: 0,
});
type BillingOn = Extract<RelayClientPlanResponse, { readonly billing: "on" }>;
const account = (plan: Partial<BillingOn>): RelayClientPlanResponse => ({
  billing: "on",
  status: "trial",
  plan: null,
  limit: 3,
  trialEndsAt: null,
  validUntil: null,
  expiredAt: null,
  version: 1,
  computersOn: [],
  offers: [],
  ...plan,
});
// The commands run on a test clock that reads 0.
const trial = account({ trialEndsAt: iso(4.5 * DAY) });
const basic = account({ status: "paid", plan: "basic", validUntil: "2027-12-23T12:00:00.000Z" });
const ended = account({ status: "expired", expiredAt: iso(0) });
const billingOff = () =>
  Response.json(
    { _tag: "RelayBillingOffError", code: "billing_off", traceId: "trace-billing-off" },
    { status: 409 },
  );
const linkState = {
  linked: true,
  cloudUserId: "user_1",
  relayUrl: RELAY_URL,
  relayIssuer: RELAY_URL,
  managedTunnelActive: false,
  remoteControl: "paused",
  publishAgentActivity: false,
};

describe("planSummary", () => {
  it.each([
    { name: "billing off", plan: { billing: "off" } as const, expected: null },
    { name: "a trial", plan: trial, expected: "trial, 5 days left" },
    {
      name: "the last day of a trial",
      plan: account({ trialEndsAt: iso(DAY / 2) }),
      expected: "trial, 1 day left",
    },
    {
      name: "a trial whose end has passed",
      plan: account({ trialEndsAt: iso(0) }),
      expected: "trial, ends today",
    },
    { name: "Basic", plan: basic, expected: "Basic, valid until 2027-12-23" },
    {
      name: "Pro",
      plan: account({ status: "paid", plan: "pro", validUntil: "2028-01-01T00:30:00.000Z" }),
      expected: "Pro, valid until 2028-01-01",
    },
    { name: "an ended plan", plan: ended, expected: "ended. Remote control is paused." },
    {
      name: "an account that never turned remote control on",
      plan: account({ status: "none" }),
      expected: "none yet. A trial starts when remote control is turned on for the first time.",
    },
  ])("$name", ({ plan, expected }) => {
    assert.equal(planSummary(plan, 0, "UTC"), expected);
  });

  it("writes the date of the computer's own time zone", () => {
    const plan = account({ status: "paid", plan: "pro", validUntil: "2028-01-01T00:30:00.000Z" });
    assert.equal(planSummary(plan, 0, "America/Los_Angeles"), "Pro, valid until 2027-12-31");
  });
});

it.layer(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, NetService.layer))(
  "bottega connect plans",
  (it) => {
    it.effect.each([
      {
        name: "a trial",
        secrets: onMember,
        relay: () => Response.json(trial),
        prints: ["  Remote control: on", "  Plan: trial, 5 days left"],
      },
      {
        name: "a paid plan",
        secrets: onMember,
        relay: () => Response.json(basic),
        // The date is the computer's own, a day around the relay's.
        prints: ["  Remote control: on", "  Plan: Basic, valid until 2027-12-2"],
      },
      {
        name: "an ended plan and a paused computer",
        secrets: pausedMember,
        relay: () => Response.json(ended),
        prints: [
          "  Remote control: paused",
          "  Plan: ended. Remote control is paused.",
          "Buy a plan with `",
        ],
      },
      {
        name: "a relay without billing",
        secrets: onMember,
        relay: () => Response.json({ billing: "off" }),
        prints: ["  Remote control: on"],
        hides: "Plan:",
      },
      {
        name: "a relay that does not answer",
        secrets: onMember,
        relay: () => new Response("unavailable", { status: 503 }),
        prints: ["  Remote control: on"],
        hides: "Plan:",
      },
    ])("connect status shows $name", ({ secrets, relay, prints, hides }) =>
      Effect.gen(function* () {
        const { relayRequests, printed, failure } = yield* runConnectCommand(["status"], {
          serverRunning: false,
          secrets,
          relay,
        });

        assert.isNull(failure);
        assert.deepEqual(relayRequests, [PLAN]);
        for (const line of prints) assert.include(printed, line);
        if (hides !== undefined) assert.notInclude(printed, hides);
      }),
    );

    it.effect.each([
      {
        name: "the plan the user names, for this computer",
        args: ["basic"],
        secrets: pausedMember,
        asks: [PURCHASE_LINK],
        sends: { offer: "basic", locale: "en", environmentId: ENVIRONMENT_ID },
        prints: "It turns on again by itself after you pay.",
      },
      {
        name: "the upgrade from Basic to Pro",
        args: ["upgrade"],
        secrets: onMember,
        asks: [PURCHASE_LINK],
        sends: { offer: "upgrade-pro", locale: "en", environmentId: ENVIRONMENT_ID },
        prints: CHECKOUT,
      },
      {
        name: "the one plan the account can buy now, when the user names none",
        args: [],
        secrets: onMember,
        plan: account({ status: "paid", plan: "basic", offers: [offer("upgrade-pro", "Pro")] }),
        asks: [PLAN, PURCHASE_LINK],
        sends: { offer: "upgrade-pro", locale: "en", environmentId: ENVIRONMENT_ID },
        prints: CHECKOUT,
      },
      {
        name: "a computer that is not in an account names no computer",
        args: ["pro"],
        secrets: { [CLI_SIGN_IN_SECRET]: cliSignIn },
        asks: [PURCHASE_LINK],
        sends: { offer: "pro", locale: "en" },
        prints: CHECKOUT,
      },
    ])("connect buy prints a link for $name, and asks the server to check", (row) =>
      Effect.gen(function* () {
        let sent: unknown;
        const { serverRequests, relayRequests, printed, failure } = yield* runConnectCommand(
          ["buy", ...row.args],
          {
            serverRunning: true,
            secrets: row.secrets,
            relay: (request, body) => {
              if (request === PLAN) return Response.json(row.plan);
              sent = body;
              return Response.json({ url: CHECKOUT });
            },
            server: () => ({ status: 200, body: linkState }),
          },
        );

        assert.isNull(failure);
        assert.deepEqual(relayRequests, row.asks);
        assert.deepEqual(sent, row.sends);
        assert.include(
          printed,
          "Open this link in any browser to pay. It is valid for 10 minutes.",
        );
        assert.include(printed, CHECKOUT);
        assert.include(printed, row.prints);
        // The running server asks the relay now, so it comes back soon after the payment.
        assert.deepEqual(serverRequests, [PLAN_CHECK]);
      }),
    );

    it.effect.each([
      {
        name: "billing is off, with a plan named",
        args: ["basic"],
        secrets: onMember,
        relay: billingOff,
        asks: [PURCHASE_LINK],
        says: "Bottega Connect plans are not available yet.",
        fails: false,
      },
      {
        name: "billing is off, with no plan named",
        args: [],
        secrets: onMember,
        relay: () => Response.json({ billing: "off" }),
        asks: [PLAN],
        says: "Bottega Connect plans are not available yet.",
        fails: false,
      },
      {
        name: "the account can buy more than one plan and the user names none",
        args: [],
        secrets: onMember,
        relay: () =>
          Response.json(account({ offers: [offer("basic", "Basic"), offer("pro", "Pro")] })),
        asks: [PLAN],
        says: "connect buy pro",
        fails: true,
      },
      {
        name: "the command line is not signed in",
        args: ["basic"],
        secrets: {},
        relay: billingOff,
        asks: [],
        says: "Sign in first",
        fails: true,
      },
    ])("connect buy makes no link when $name", ({ args, secrets, relay, asks, says, fails }) =>
      Effect.gen(function* () {
        const { serverRequests, relayRequests, printed, failure } = yield* runConnectCommand(
          ["buy", ...args],
          { serverRunning: true, secrets, relay },
        );

        assert.deepEqual(relayRequests, asks);
        assert.include(failure ?? printed, says);
        assert.equal(failure !== null, fails);
        assert.notInclude(printed, "Open this link");
        assert.deepEqual(serverRequests, []);
      }),
    );
  },
);
