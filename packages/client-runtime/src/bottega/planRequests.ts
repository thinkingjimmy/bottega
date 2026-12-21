/**
 * [INPUT]: The relay's four client endpoints of an account's plan and ManagedRelayClient's request helpers.
 * [OUTPUT]: The plan requests of ManagedRelayClient (read the plan, the links to buy one and to see the orders, one purchase's status), their action and activity names, and the text of their failures.
 * [POS]: Bottega Connect billing: the client reads what the relay says about the account's plan. The relay answers "off" while billing is off. relay/managedRelay.ts spreads these into its client.
 * [PROTOCOL]: Update this header when making changes.
 */
import type {
  RelayClientPlanResponse,
  RelayPlanLinkResponse,
  RelayPlanOrdersLinkRequest,
  RelayPlanPurchaseLinkRequest,
  RelayPlanPurchaseStatusResponse,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import { msg } from "gt-i18n";

export const PLAN_ACTIONS = [
  "read relay plan",
  "create relay plan purchase link",
  "create relay plan orders link",
  "read relay plan purchase status",
] as const;
type Action = (typeof PLAN_ACTIONS)[number];

export const PLAN_ACTIVITIES = [
  "Relay plan lookup",
  "Relay plan purchase link",
  "Relay plan orders link",
  "Relay plan purchase status",
] as const;
type Activity = (typeof PLAN_ACTIVITIES)[number];

type FailedText = { readonly failed: string; readonly failedWithDetail: string };

// The two links are one step to the user: a page of the billing service opens.
const PAGE_TIMED_OUT = msg("Opening the page timed out.");
const PAGE_FAILED: FailedText = {
  failed: msg("Could not open the page."),
  failedWithDetail: msg("Could not open the page:"),
};

export const PLAN_TIMED_OUT_TEXT: Record<Activity, string> = {
  "Relay plan lookup": msg("Reading your plan timed out."),
  "Relay plan purchase link": PAGE_TIMED_OUT,
  "Relay plan orders link": PAGE_TIMED_OUT,
  "Relay plan purchase status": msg("Checking your payment timed out."),
};

export const PLAN_FAILED_TEXT: Record<Action, FailedText> = {
  "read relay plan": {
    failed: msg("Could not read your plan."),
    failedWithDetail: msg("Could not read your plan:"),
  },
  "create relay plan purchase link": PAGE_FAILED,
  "create relay plan orders link": PAGE_FAILED,
  "read relay plan purchase status": {
    failed: msg("Could not check your payment."),
    failedWithDetail: msg("Could not check your payment:"),
  },
};

/** `E` is the relay client's own error. */
export interface PlanRequests<E> {
  /** `{ billing: "off" }` while the relay does not bill: the client then shows nothing about plans. */
  readonly getPlan: (input: {
    readonly clerkToken: string;
  }) => Effect.Effect<RelayClientPlanResponse, E>;
  /** A link to the checkout, valid for 10 minutes. Open it in the browser. */
  readonly createPlanPurchaseLink: (input: {
    readonly clerkToken: string;
    readonly payload: RelayPlanPurchaseLinkRequest;
  }) => Effect.Effect<RelayPlanLinkResponse, E>;
  /** A link to the account's orders, receipts and refund requests, valid for 10 minutes. */
  readonly createPlanOrdersLink: (input: {
    readonly clerkToken: string;
    readonly payload: RelayPlanOrdersLinkRequest;
  }) => Effect.Effect<RelayPlanLinkResponse, E>;
  /** `purchaseId` is the id the checkout returned the buyer with. */
  readonly getPlanPurchaseStatus: (input: {
    readonly clerkToken: string;
    readonly purchaseId: string;
  }) => Effect.Effect<RelayPlanPurchaseStatusResponse, E>;
}

type BearerHeaders = { readonly authorization: string };

export const makePlanRequests = <Cause, E>(relay: {
  readonly endpoints: {
    readonly getPlan: (request: {
      readonly headers: BearerHeaders;
    }) => Effect.Effect<RelayClientPlanResponse, Cause>;
    readonly createPlanPurchaseLink: (request: {
      readonly headers: BearerHeaders;
      readonly payload: RelayPlanPurchaseLinkRequest;
    }) => Effect.Effect<RelayPlanLinkResponse, Cause>;
    readonly createPlanOrdersLink: (request: {
      readonly headers: BearerHeaders;
      readonly payload: RelayPlanOrdersLinkRequest;
    }) => Effect.Effect<RelayPlanLinkResponse, Cause>;
    readonly getPlanPurchaseStatus: (request: {
      readonly headers: BearerHeaders;
      readonly params: { readonly purchaseId: string };
    }) => Effect.Effect<RelayPlanPurchaseStatusResponse, Cause>;
  };
  readonly bearerHeaders: (clerkToken: string) => BearerHeaders;
  readonly failed: (action: Action) => (cause: Cause) => E;
  readonly timeout: (activity: Activity) => <A>(effect: Effect.Effect<A, E>) => Effect.Effect<A, E>;
}): PlanRequests<E> => ({
  getPlan: Effect.fnUntraced(function* (input) {
    return yield* relay.endpoints
      .getPlan({ headers: relay.bearerHeaders(input.clerkToken) })
      .pipe(Effect.mapError(relay.failed("read relay plan")), relay.timeout("Relay plan lookup"));
  }, Effect.withSpan("clientRuntime.managedRelay.getPlan")),
  createPlanPurchaseLink: Effect.fnUntraced(function* (input) {
    return yield* relay.endpoints
      .createPlanPurchaseLink({
        headers: relay.bearerHeaders(input.clerkToken),
        payload: input.payload,
      })
      .pipe(
        Effect.mapError(relay.failed("create relay plan purchase link")),
        relay.timeout("Relay plan purchase link"),
      );
  }, Effect.withSpan("clientRuntime.managedRelay.createPlanPurchaseLink")),
  createPlanOrdersLink: Effect.fnUntraced(function* (input) {
    return yield* relay.endpoints
      .createPlanOrdersLink({
        headers: relay.bearerHeaders(input.clerkToken),
        payload: input.payload,
      })
      .pipe(
        Effect.mapError(relay.failed("create relay plan orders link")),
        relay.timeout("Relay plan orders link"),
      );
  }, Effect.withSpan("clientRuntime.managedRelay.createPlanOrdersLink")),
  getPlanPurchaseStatus: Effect.fnUntraced(function* (input) {
    return yield* relay.endpoints
      .getPlanPurchaseStatus({
        headers: relay.bearerHeaders(input.clerkToken),
        params: { purchaseId: input.purchaseId },
      })
      .pipe(
        Effect.mapError(relay.failed("read relay plan purchase status")),
        relay.timeout("Relay plan purchase status"),
      );
  }, Effect.withSpan("clientRuntime.managedRelay.getPlanPurchaseStatus")),
});

/** The same four requests for a client without a usable relay URL. */
export const unavailablePlanRequests = <E>(
  unavailable: (spanName: string) => () => Effect.Effect<never, E>,
): PlanRequests<E> => ({
  getPlan: unavailable("clientRuntime.managedRelay.getPlan"),
  createPlanPurchaseLink: unavailable("clientRuntime.managedRelay.createPlanPurchaseLink"),
  createPlanOrdersLink: unavailable("clientRuntime.managedRelay.createPlanOrdersLink"),
  getPlanPurchaseStatus: unavailable("clientRuntime.managedRelay.getPlanPurchaseStatus"),
});
