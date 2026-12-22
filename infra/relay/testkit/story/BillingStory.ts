/**
 * [INPUT]: The story runner and its actors, the in-memory billing service of the testkit, and the test crypto for a link proof.
 * [OUTPUT]: What the billing stories share: a story with billing on (with its closing check that no request to the billing service came from inside a transaction) and with billing off, the fake service of a story, the account fixtures and the steps that set them, the change notice of the billing service, a link request as an effect and as a step, a client's requests, a computer's plan read, an action between a plan reading and its decision, the tunnels Cloudflare still has, and the queue's drain.
 * [POS]: Story testkit for Bottega Connect billing. Billing.story.ts, BillingRequests.story.ts and BillingCron.story.ts build on it, so a helper exists once.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as Effect from "effect/Effect";

import * as BillingService from "./BillingService.ts";
import * as Crypto from "./Crypto.ts";
import * as Story from "./Story.ts";

export const START = "2026-12-21T12:00:00.000Z";
export const SEVEN_DAYS_LATER = "2026-12-28T12:00:00.000Z";
export const A_YEAR_LATER = "2027-12-21T12:00:00.000Z";
export const encodeJson = (value: unknown) => JSON.stringify(value);

/** The story's in-memory billing service. */
export const service = (state: Story.StoryState) => state.ctx.http.billing;

/**
 * A story with billing on. Every such story ends with the same check: the relay never asked
 * the billing service while it held a transaction, and so never while it held the account lock.
 */
export const billingOn = (name: string): Story.StoryRunner => {
  const story = Story.make({
    name,
    startTime: START,
    config: { billing: BillingService.BILLING_ON },
  });
  return (...steps) =>
    story(
      ...steps,
      Story.expect("no request to the billing service came from inside a transaction", (state) => {
        const inside = service(state).requests.filter((request) => request.insideTransaction);
        if (inside.length > 0) {
          throw new Error(
            `Asked the billing service from inside a transaction: ${inside
              .map((request) => `${request.method} ${request.path}`)
              .join(", ")}`,
          );
        }
      }),
    );
};

/**
 * A story with billing off. Without `startsAt` the relay has no billing configuration at all;
 * with it, the relay knows only the planned start of billing, or that none is planned (null).
 */
export const billingOff = (name: string, startsAt?: string | null): Story.StoryRunner =>
  Story.make({
    name,
    startTime: START,
    ...(startsAt === undefined ? {} : { config: { billing: { service: null, startsAt } } }),
  });

// What a story sets for an account. A paid plan and a trial change by time at their end.
export const TRIAL: BillingService.FakeBillingAccount = {
  status: "trial",
  limit: 3,
  trialEndsAt: SEVEN_DAYS_LATER,
  nextChangeAt: SEVEN_DAYS_LATER,
};
export const BASIC: BillingService.FakeBillingAccount = {
  status: "paid",
  plan: "basic",
  limit: 1,
  validUntil: A_YEAR_LATER,
  nextChangeAt: A_YEAR_LATER,
};
export const PRO: BillingService.FakeBillingAccount = {
  status: "paid",
  plan: "pro",
  limit: 3,
  validUntil: A_YEAR_LATER,
  nextChangeAt: A_YEAR_LATER,
};
/** A plan that ended at this time. */
export const endedAt = (expiredAt: string): BillingService.FakeBillingAccount => ({
  status: "expired",
  limit: 0,
  expiredAt,
});

export const setAccount = (
  user: Story.UserRef,
  account: BillingService.FakeBillingAccount,
): Story.StoryStep =>
  Story.do(
    `the billing service answers ${account.status}/${account.limit} for ${user.userId}`,
    (state) => service(state).setAccount(user.userId, account),
  );

export const setDown = (down: boolean): Story.StoryStep =>
  Story.do(`the billing service is ${down ? "down" : "up"}`, (state) =>
    service(state).setDown(down),
  );

/**
 * The billing service's notice that an account changed, with the account's version at the
 * moment it is sent. The answer is the relay's: 204 when the notice was taken.
 */
export const postAccountChanged = (
  state: Story.StoryState,
  user: Story.UserRef,
  options?: { readonly secret?: string; readonly version?: number },
) =>
  Effect.suspend(() =>
    state.http("POST", "/v1/internal/billing/account-changed", {
      headers: {
        authorization: `Bearer ${options?.secret ?? BillingService.TEST_BILLING_API_SECRET}`,
        "content-type": "application/json",
      },
      body: encodeJson({
        userId: user.userId,
        version: options?.version ?? service(state).versionOf(user.userId),
      }),
    }),
  );

/** The notice as a step; the next step reads the relay's answer. */
export const accountChanged = (
  user: Story.UserRef,
  options?: { readonly secret?: string; readonly version?: number },
): Story.StoryStep =>
  Story.do(`the billing service says ${user.userId} changed`, (state) =>
    Effect.asVoid(postAccountChanged(state, user, options)),
  );

export const bearer = (state: Story.StoryState, user: Story.UserRef) => ({
  authorization: `Bearer ${state.ensureUser(user).sessionToken}`,
});

export const jsonHeaders = (state: Story.StoryState, user: Story.UserRef) => ({
  ...bearer(state, user),
  "content-type": "application/json",
});

export const clientGet = (user: Story.UserRef, path: string): Story.StoryStep =>
  Story.do(`${user.userId} reads ${path}`, (state) =>
    Effect.asVoid(state.http("GET", path, { headers: bearer(state, user) })),
  );

export const clientPost = (user: Story.UserRef, path: string, body?: unknown): Story.StoryStep =>
  Story.do(`${user.userId} posts ${path}`, (state) =>
    Effect.asVoid(
      state.http("POST", path, {
        headers: jsonHeaders(state, user),
        ...(body === undefined ? {} : { body: encodeJson(body) }),
      }),
    ),
  );

/** A computer reads its plan with its own credential. */
export const hostGetPlan = (host: Story.HostRef): Story.StoryStep =>
  Story.do(`${host.id} reads its plan`, (state) =>
    Effect.asVoid(
      state.http("GET", `/v1/environments/${host.id}/plan`, {
        headers: { authorization: `Bearer ${state.getLinkedHost(host).environmentCredential}` },
      }),
    ),
  );

/**
 * One link request with a tunnel, as an effect, so a story can link in the middle of another
 * request: a challenge, the host's proof for it, and the link itself. The answer is returned,
 * and a link that was made is recorded for the story.
 */
export const linkNow = Effect.fn(function* (
  state: Story.StoryState,
  user: Story.UserRef,
  host: Story.HostRef,
  names?: { readonly swapId?: string; readonly reservationId?: string },
) {
  const capabilities = {
    notificationsEnabled: true,
    liveActivitiesEnabled: true,
    managedTunnelsEnabled: true,
  };
  const headers = jsonHeaders(state, user);
  const challenge = yield* state.http("POST", "/v1/client/environment-link-challenges", {
    headers,
    body: encodeJson(capabilities),
  });
  const proof = yield* Crypto.signLinkProof({
    host: state.ensureHost(host),
    challenge: (challenge.body as { readonly challenge: string }).challenge,
    nowSeconds: yield* state.nowSeconds,
    label: host.label,
  });
  const linked = yield* state.http("POST", "/v1/client/environment-links", {
    headers,
    body: encodeJson({
      ...capabilities,
      proof,
      ...(names?.swapId === undefined ? {} : { remoteControlSwapId: names.swapId }),
      ...(names?.reservationId === undefined
        ? {}
        : { remoteControlReservationId: names.reservationId }),
    }),
  });
  if (linked.status === 200) yield* state.recordLinkResponse(user, host, linked);
  return linked;
});

/** The same link, which must be made. */
export const linkNowOk = (...args: Parameters<typeof linkNow>) =>
  Effect.flatMap(linkNow(...args), (linked) =>
    linked.status === 200
      ? Effect.void
      : Effect.die(new Error(`The link was refused with ${linked.status}: ${linked.text}`)),
  );

/** A link with a tunnel whose answer the next step reads; `Story.User.link` asserts success. */
export const tryLink = (user: Story.UserRef, host: Story.HostRef): Story.StoryStep =>
  Story.do(`${user.userId} links ${host.id}`, (state) => Effect.asVoid(linkNow(state, user, host)));

export const linkWithoutTunnel = (user: Story.UserRef, host: Story.HostRef) =>
  Story.User.link(user, host, { managedTunnelsEnabled: false, registerResponder: false });

/** `act` runs once, after the relay has its next plan answer and before the transaction that decides with it. */
export const betweenNextReadingAndItsDecision = (
  state: Story.StoryState,
  act: Effect.Effect<void>,
) =>
  service(state).betweenNextAnswerAndItsArrival(
    Effect.sync(() => state.ctx.beforeNextTransaction(act)),
  );

/** The tunnels that Cloudflare still has. */
export const liveTunnels = (state: Story.StoryState) =>
  Array.from(state.ctx.cloudflare.tunnels.values()).filter((tunnel) => tunnel.deletedAt === null);

/** The work the relay queued for after a response, run by the real queue consumer. */
export const drainQueue = Story.do("the queue runs what was left for after the response", (state) =>
  Effect.asVoid(state.ctx.drainTunnelReleaseQueue()),
);
