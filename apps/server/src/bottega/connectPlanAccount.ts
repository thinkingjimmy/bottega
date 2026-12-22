/**
 * [INPUT]: The relay's plan endpoints for an account and for a computer, the account sign-in the command line stores, the link this computer stores, and an HTTP client.
 * [OUTPUT]: The account's plan as the relay reads it (readAccountPlan), the purchase link request (createAccountPurchaseLink), the plan in one line (planSummary), and the plan that `bottega connect status` shows for this computer (readPlanForStatus).
 * [POS]: The relay requests about plans that the command line makes. A linked computer reads its plan with its own credential, so the plan is the one of the account that holds it; the command line's sign-in adds the plan's name only when it is that account. It holds no price: the checkout page shows those. A file without the commands, so cli/connect.ts can import it through bottega/connectStatus.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import type {
  BillingPlan,
  BillingStatus,
  RelayClientPlanResponse,
  RelayPlanPurchaseLinkRequest,
} from "@t3tools/contracts";
import { RelayApi } from "@t3tools/contracts/relay";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { HttpClient } from "effect/http";
import * as HttpApiClient from "effect/http-api/HttpApiClient";

import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import {
  CLOUD_LINK_REVOKED,
  CLOUD_LINKED_USER_ID,
  RELAY_ENVIRONMENT_CREDENTIAL_SECRET,
  RELAY_URL_SECRET,
} from "../cloud/config.ts";
import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import { makeRelayEnvironmentClient } from "../relay/relayEnvironmentClient.ts";
import { listAccountComputers, readAccountRequest } from "./remoteControlAccount.ts";

interface AccountRequest {
  readonly relayUrl: string;
  /** The access token of the account sign-in. */
  readonly accessToken: string;
}

const RELAY_REQUEST_TIMEOUT = "10 seconds";
// `bottega connect status` shows the plan when the relay answers fast, and goes on without it.
const STATUS_PLAN_TIMEOUT = "5 seconds";
const DAY_MILLIS = 24 * 60 * 60 * 1_000;

const accountClient = Effect.fnUntraced(function* (input: AccountRequest) {
  const client = yield* HttpApiClient.group(RelayApi, {
    group: "client",
    httpClient: yield* HttpClient.HttpClient,
    baseUrl: input.relayUrl,
  });
  return { client, headers: { authorization: `Bearer ${input.accessToken}` } };
});

export const readAccountPlan = Effect.fn("connectPlan.readAccountPlan")(function* (
  input: AccountRequest,
) {
  const { client, headers } = yield* accountClient(input);
  return yield* client.getPlan({ headers }).pipe(Effect.timeout(RELAY_REQUEST_TIMEOUT));
});

/** A link to the checkout, valid for 10 minutes. The relay refuses when billing is off. */
export const createAccountPurchaseLink = Effect.fn("connectPlan.createAccountPurchaseLink")(
  function* (input: AccountRequest & { readonly payload: RelayPlanPurchaseLinkRequest }) {
    const { client, headers } = yield* accountClient(input);
    return yield* client
      .createPlanPurchaseLink({ headers, payload: input.payload })
      .pipe(Effect.timeout(RELAY_REQUEST_TIMEOUT));
  },
);

/** What `bottega connect status` shows of a plan, also with `--json`. */
export interface ConnectPlanStatus {
  readonly status: BillingStatus;
  /** Known only from the sign-in of the account that holds this computer. */
  readonly plan: BillingPlan | null;
  /** When the trial ends or until when the paid plan is valid. */
  readonly endsAt: string | null;
  /** The plan in one line. */
  readonly summary: string;
}

const PLAN_NAMES: Record<BillingPlan, string> = { basic: "Basic", pro: "Pro" };

const localDate = (iso: string, timeZone: string | undefined) => {
  const millis = Date.parse(iso);
  // en-CA writes a date as year-month-day.
  return Number.isFinite(millis)
    ? new Intl.DateTimeFormat("en-CA", {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        ...(timeZone === undefined ? {} : { timeZone }),
      }).format(millis)
    : null;
};

/**
 * A plan in one line, as `bottega connect status` prints it after "Plan: ". It says what the
 * plan is, and nothing about this computer: that is the line "Remote control".
 */
export const planSummary = (
  plan: Omit<ConnectPlanStatus, "summary">,
  nowMillis: number,
  /** The time zone of the dates; the computer's own when left out. */
  timeZone?: string,
): string => {
  switch (plan.status) {
    case "none":
      return "none yet. A trial starts when remote control is turned on for the first time.";
    case "trial": {
      const end = plan.endsAt === null ? Number.NaN : Date.parse(plan.endsAt);
      if (!Number.isFinite(end)) return "trial";
      const days = Math.ceil((end - nowMillis) / DAY_MILLIS);
      return days <= 0 ? "trial, ends today" : `trial, ${days} ${days === 1 ? "day" : "days"} left`;
    }
    case "paid": {
      const name = plan.plan === null ? "paid" : PLAN_NAMES[plan.plan];
      const until = plan.endsAt === null ? null : localDate(plan.endsAt, timeZone);
      return until === null ? name : `${name}, valid until ${until}`;
    }
    case "expired":
      return "ended.";
  }
};

const ofAccount = (plan: RelayClientPlanResponse): Omit<ConnectPlanStatus, "summary"> | null =>
  plan.billing === "off"
    ? null
    : {
        status: plan.status,
        plan: plan.plan,
        endsAt: plan.status === "trial" ? plan.trialEndsAt : plan.validUntil,
      };

/**
 * The plan for `bottega connect status`. A linked computer asks with its own credential, so
 * the plan is the one of the account that holds it. The command line's sign-in adds the
 * plan's name only when it is that account. `null` when billing is off and when the relay
 * does not answer: the status command never fails for the plan.
 */
export const readPlanForStatus = Effect.gen(function* () {
  const secrets = yield* ServerSecretStore.ServerSecretStore;
  const environmentId = yield* (yield* ServerEnvironment.ServerEnvironmentIdentity)
    .getEnvironmentId;
  const [relayUrl, credential, linkedUser, revoked] = yield* Effect.all([
    secrets.get(RELAY_URL_SECRET),
    secrets.get(RELAY_ENVIRONMENT_CREDENTIAL_SECRET),
    secrets.get(CLOUD_LINKED_USER_ID),
    secrets.get(CLOUD_LINK_REVOKED),
  ]);
  const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
  const linked =
    Option.isSome(relayUrl) &&
    Option.isSome(credential) &&
    Option.isSome(linkedUser) &&
    Option.isNone(revoked)
      ? { url: text(relayUrl.value), environmentCredential: text(credential.value) }
      : null;
  const quietly = <A, E, R>(request: Effect.Effect<A, E, R>) =>
    request.pipe(Effect.timeout(STATUS_PLAN_TIMEOUT), Effect.option, Effect.map(Option.getOrNull));

  const account = yield* readAccountRequest;
  // The sign-in speaks for this computer when its account lists it, or when no link says
  // which account the computer is in.
  const accountHoldsComputer =
    account !== null &&
    (linked === null ||
      ((yield* quietly(listAccountComputers(account)))?.some(
        (computer) => computer.environmentId === environmentId,
      ) ??
        false));
  const fromAccount = accountHoldsComputer ? yield* quietly(readAccountPlan(account)) : null;

  let plan = fromAccount === null ? null : ofAccount(fromAccount);
  if (fromAccount === null && linked !== null) {
    const client = yield* makeRelayEnvironmentClient(linked);
    const own = yield* quietly(client.server.getEnvironmentPlan({ params: { environmentId } }));
    // A computer whose remote control is off for the account reads no plan this way.
    if (own !== null && own.billing === "on" && own.remoteControl === "on") {
      plan = { status: own.status, plan: null, endsAt: own.nextCheckAt };
    }
  }
  return plan === null
    ? null
    : ({
        ...plan,
        summary: planSummary(plan, yield* Clock.currentTimeMillis),
      } satisfies ConnectPlanStatus);
}).pipe(Effect.orElseSucceed(() => null));
