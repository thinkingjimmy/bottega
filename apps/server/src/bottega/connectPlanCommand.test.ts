/**
 * [INPUT]: The command harness of connectCommand.testkit.ts, an in-memory relay with the plan of an account and of a computer, a second relay, and the secrets a computer holds.
 * [OUTPUT]: What `bottega connect status --json` reports of this computer's remote control and of the plan of the account that holds it, what `bottega connect buy` asks the relay and the running server, and the boundaries of the plan's one line (planSummary).
 * [POS]: The command-level coverage of Bottega Connect plans. The pause and the recovery a host makes are covered in connectPlan.lifecycle.testkit.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import type {
  RelayClientPlanResponse,
  RelayEnvironmentPlanResponse,
} from "@t3tools/contracts/bottega";
import * as NetService from "@t3tools/shared/Net";
import { assert, describe, it } from "@effect/vitest";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { CLOUD_CLI_DESIRED_LINK_SECRET } from "../cloud/CliState.ts";
import {
  CLOUD_ENDPOINT_RUNTIME_CONFIG,
  CLOUD_LINK_REVOKED,
  CLOUD_LINKED_USER_ID,
  RELAY_ENVIRONMENT_CREDENTIAL_SECRET,
  RELAY_URL_SECRET,
} from "../cloud/config.ts";
import {
  atOtherRelay,
  CLI_SIGN_IN_SECRET,
  cliSignIn,
  ENVIRONMENT_ID,
  OTHER_RELAY_URL,
  RELAY_URL,
  runConnectCommand,
} from "./connectCommand.testkit.ts";
import { planSummary } from "./connectPlanAccount.ts";
import { CLOUD_REMOTE_CONTROL_PAUSED } from "./remoteControlMark.ts";

const ACCOUNT_PLAN = "GET /v1/client/plan";
const COMPUTER_PLAN = `GET /v1/environments/${ENVIRONMENT_ID}/plan`;
const LISTING = "GET /v1/environments";
const PURCHASE_LINK = "POST /v1/client/plan/purchase-link";
const PLAN_CHECK = "POST /api/connect/plan/check";
const CHECKOUT = "https://billing.example.test/checkout?token=signed";
const DAY = 24 * 60 * 60 * 1_000;
const iso = (millis: number) => DateTime.formatIso(DateTime.makeUnsafe(millis));

/** A computer in an account, as a link from the app leaves it: no command-line sign-in. */
const linked = {
  [RELAY_URL_SECRET]: RELAY_URL,
  [CLOUD_LINKED_USER_ID]: "user_1",
  [RELAY_ENVIRONMENT_CREDENTIAL_SECRET]: "relay_credential",
};
const on = { ...linked, [CLOUD_ENDPOINT_RUNTIME_CONFIG]: "{}" };
const paused = { ...linked, [CLOUD_REMOTE_CONTROL_PAUSED]: "true" };
/** The user turned remote control off on this computer. */
const off = { ...linked, [CLOUD_CLI_DESIRED_LINK_SECRET]: "publish_only" };
const signedIn = { [CLI_SIGN_IN_SECRET]: cliSignIn };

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
const basicUntil = "2027-12-23T12:00:00.000Z";
// The commands run on a test clock that reads 0.
const computerPlan = (
  status: "trial" | "paid" | "expired",
  endsAt: string | null,
): RelayEnvironmentPlanResponse => ({
  billing: "on",
  remoteControl: "on",
  status,
  expiredAt: status === "expired" ? iso(0) : null,
  nextCheckAt: endsAt,
  planNextCheckAt: endsAt,
});
const listing = (...environmentIds: ReadonlyArray<string>) =>
  Response.json({
    environments: environmentIds.map((environmentId) => ({
      environmentId,
      label: environmentId,
      endpoint: {
        httpBaseUrl: `https://${environmentId}.example.test`,
        wsBaseUrl: `wss://${environmentId}.example.test`,
        providerKind: "cloudflare_tunnel",
      },
      linkedAt: "2026-01-01T00:00:00.000Z",
    })),
  });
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
    { name: "rounds a trial's days up", endsAt: iso(4.5 * DAY), expected: "trial, 5 days left" },
    { name: "counts the last day as one", endsAt: iso(DAY / 2), expected: "trial, 1 day left" },
    { name: "has no days left at the end", endsAt: iso(0), expected: "trial, ends today" },
  ])("$name", ({ endsAt, expected }) => {
    assert.equal(planSummary({ status: "trial", plan: null, endsAt }, 0, "UTC"), expected);
  });

  it.each([
    { timeZone: "UTC", date: "2028-01-01" },
    { timeZone: "America/Los_Angeles", date: "2027-12-31" },
  ])("writes the last day of a paid plan as the date in $timeZone", ({ timeZone, date }) => {
    const plan = { status: "paid", plan: "pro", endsAt: "2028-01-01T00:30:00.000Z" } as const;
    assert.include(planSummary(plan, 0, timeZone), date);
  });
});

it.layer(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, NetService.layer))(
  "bottega connect plans",
  (it) => {
    // regression: the plan was read with the command line's sign-in alone, so a computer
    // linked from the app showed none, and another account's sign-in showed its own plan.
    it.effect.each([
      {
        name: "a computer linked from the app reads its plan with its own credential",
        secrets: on,
        relay: () => Response.json(computerPlan("trial", iso(4.5 * DAY))),
        asks: [COMPUTER_PLAN],
        reports: {
          remoteControl: "on",
          plan: { status: "trial", plan: null, endsAt: iso(4.5 * DAY) },
        },
      },
      {
        name: "the sign-in of the account that holds the computer adds the plan's name",
        secrets: { ...on, ...signedIn },
        relay: (request: string) =>
          request === LISTING
            ? listing(ENVIRONMENT_ID)
            : Response.json(account({ status: "paid", plan: "basic", validUntil: basicUntil })),
        asks: [LISTING, ACCOUNT_PLAN],
        reports: {
          remoteControl: "on",
          plan: { status: "paid", plan: "basic", endsAt: basicUntil },
        },
      },
      {
        name: "the sign-in of another account adds nothing of its own plan",
        secrets: { ...on, ...signedIn },
        relay: (request: string) =>
          request === LISTING
            ? listing("env_of_another_account")
            : Response.json(computerPlan("paid", basicUntil)),
        asks: [LISTING, COMPUTER_PLAN],
        reports: { remoteControl: "on", plan: { status: "paid", plan: null, endsAt: basicUntil } },
      },
      {
        // The same computer id at the sign-in's relay says nothing about this link.
        name: "the sign-in of another relay adds nothing, and only the link's relay is asked",
        secrets: { ...on, ...signedIn, [RELAY_URL_SECRET]: OTHER_RELAY_URL },
        relay: () => listing(ENVIRONMENT_ID),
        otherRelay: () => Response.json(computerPlan("trial", iso(4.5 * DAY))),
        asks: [atOtherRelay(COMPUTER_PLAN)],
        reports: { remoteControl: "on", plan: { status: "trial", plan: null } },
      },
      {
        name: "a link the relay rejected shows no plan, also with a sign-in",
        secrets: { ...on, ...signedIn, [CLOUD_LINK_REVOKED]: "true" },
        relay: () => Response.json(account({ status: "paid", plan: "pro" })),
        asks: [],
        reports: { remoteControl: "off", plan: null },
      },
      {
        name: "a computer without a link shows no plan, also with a sign-in",
        secrets: signedIn,
        relay: () => Response.json(account({ status: "paid", plan: "pro" })),
        asks: [],
        reports: { remoteControl: "off", plan: null },
      },
      {
        // The plan's line and the computer's line are two facts.
        name: "a computer the user turned off stays off under an ended plan",
        secrets: { ...off, ...signedIn },
        relay: (request: string) =>
          request === LISTING
            ? listing(ENVIRONMENT_ID)
            : Response.json(account({ status: "expired", expiredAt: iso(0) })),
        asks: [LISTING, ACCOUNT_PLAN],
        reports: { remoteControl: "off", plan: { status: "expired" } },
      },
      {
        name: "a computer that the plan paused is paused",
        secrets: paused,
        relay: () => Response.json(computerPlan("expired", null)),
        asks: [COMPUTER_PLAN],
        reports: { remoteControl: "paused", plan: { status: "expired" } },
      },
      {
        name: "a relay without billing has no plan",
        secrets: on,
        relay: () => Response.json({ billing: "off", nextCheckAt: null }),
        asks: [COMPUTER_PLAN],
        reports: { remoteControl: "on", plan: null },
      },
      {
        name: "a relay that does not answer leaves the plan out",
        secrets: on,
        relay: () => new Response("unavailable", { status: 503 }),
        asks: [COMPUTER_PLAN],
        reports: { remoteControl: "on", plan: null },
      },
    ])("connect status: $name", ({ secrets, relay, otherRelay, asks, reports }) =>
      Effect.gen(function* () {
        const { relayRequests, printed, failure } = yield* runConnectCommand(["status", "--json"], {
          serverRunning: false,
          secrets,
          relay,
          ...(otherRelay === undefined ? {} : { otherRelay }),
        });

        assert.isNull(failure);
        assert.deepEqual(relayRequests, asks);
        const status = JSON.parse(printed) as {
          readonly remoteControl: string;
          readonly plan: unknown;
        };
        assert.equal(status.remoteControl, reports.remoteControl);
        if (reports.plan === null) assert.isNull(status.plan);
        else assert.deepInclude(status.plan, reports.plan);
      }),
    );

    it.effect.each([
      {
        name: "the plan the user names, for this computer",
        args: ["basic"],
        secrets: { ...paused, ...signedIn },
        asks: [ACCOUNT_PLAN, PURCHASE_LINK],
        sends: { offer: "basic", locale: "en", environmentId: ENVIRONMENT_ID, seenVersion: 1 },
      },
      {
        name: "the upgrade from Basic to Pro",
        args: ["upgrade"],
        secrets: { ...on, ...signedIn },
        asks: [ACCOUNT_PLAN, PURCHASE_LINK],
        sends: {
          offer: "upgrade-pro",
          locale: "en",
          environmentId: ENVIRONMENT_ID,
          seenVersion: 1,
        },
      },
      {
        name: "the one plan the account can buy now, when the user names none",
        args: [],
        secrets: { ...on, ...signedIn },
        plan: account({ status: "paid", plan: "basic", offers: [offer("upgrade-pro", "Pro")] }),
        asks: [ACCOUNT_PLAN, PURCHASE_LINK],
        sends: {
          offer: "upgrade-pro",
          locale: "en",
          environmentId: ENVIRONMENT_ID,
          seenVersion: 1,
        },
      },
      {
        name: "a computer that is not in an account names no computer",
        args: ["pro"],
        secrets: signedIn,
        asks: [ACCOUNT_PLAN, PURCHASE_LINK],
        sends: { offer: "pro", locale: "en", seenVersion: 1 },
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
              if (request === ACCOUNT_PLAN) return Response.json(row.plan ?? account({}));
              sent = body;
              return Response.json({ url: CHECKOUT });
            },
            server: () => ({ status: 200, body: linkState }),
          },
        );

        assert.isNull(failure);
        assert.deepEqual(relayRequests, row.asks);
        assert.deepEqual(sent, row.sends);
        assert.include(printed, CHECKOUT);
        // The running server asks the relay now, so it comes back soon after the payment.
        assert.deepEqual(serverRequests, [PLAN_CHECK]);
      }),
    );

    it.effect.each([
      {
        name: "billing is off, with a plan named",
        args: ["basic"],
        secrets: { ...on, ...signedIn },
        relay: () => Response.json({ billing: "off" }),
        asks: [ACCOUNT_PLAN],
        fails: false,
      },
      {
        name: "billing is off, with no plan named",
        args: [],
        secrets: { ...on, ...signedIn },
        relay: () => Response.json({ billing: "off" }),
        asks: [ACCOUNT_PLAN],
        fails: false,
      },
      {
        name: "the account can buy more than one plan and the user names none",
        args: [],
        secrets: { ...on, ...signedIn },
        relay: () =>
          Response.json(account({ offers: [offer("basic", "Basic"), offer("pro", "Pro")] })),
        asks: [ACCOUNT_PLAN],
        // It names the command for each plan.
        says: "connect buy pro",
        fails: true,
      },
      {
        name: "the command line is not signed in",
        args: ["basic"],
        secrets: on,
        relay: billingOff,
        asks: [],
        fails: true,
      },
    ])("connect buy makes no link when $name", ({ args, secrets, relay, asks, says, fails }) =>
      Effect.gen(function* () {
        const { serverRequests, relayRequests, printed, failure } = yield* runConnectCommand(
          ["buy", ...args],
          { serverRunning: true, secrets, relay },
        );

        assert.deepEqual(relayRequests, asks);
        assert.equal(failure !== null, fails);
        if (says !== undefined) assert.include(failure ?? printed, says);
        assert.notInclude(printed, "https://");
        assert.deepEqual(serverRequests, []);
      }),
    );
  },
);
