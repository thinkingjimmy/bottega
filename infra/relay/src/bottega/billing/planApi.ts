/**
 * [INPUT]: Billing, the relay database for a computer's own link, the pending plan notice of a computer, RelayConfiguration for the billing service's secret, and the relay's API contract.
 * [OUTPUT]: What the plan endpoints answer: the account's plan, the two signed links and a purchase's status for a client; the plan for a computer; and layerApi with the public list prices (rate-limited by OffersRateLimiter) and the billing service's change notice.
 * [POS]: Bottega Connect billing: the HTTP side. http/Api.ts calls one function per endpoint of its own groups, and runtime.ts adds layerApi.
 * [PROTOCOL]: Update this header when making changes.
 */
import { sha256 } from "@noble/hashes/sha2";
import {
  RelayBillingOffError,
  type RelayClientPlanResponse,
  type RelayEnvironmentPlanResponse,
  RelayOffersRateLimitedError,
  RelayPlanComputerNotFoundError,
  type RelayPlanOrdersLinkRequest,
  type RelayPlanPurchaseLinkRequest,
} from "@t3tools/contracts/bottega";
import { RelayApi, RelayInternalError } from "@t3tools/contracts/relay";
import { and, desc, eq, isNull } from "drizzle-orm";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Mac from "effect/crypto/Mac";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import * as HttpEffect from "effect/http/HttpEffect";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as HttpApiBuilder from "effect/http-api/HttpApiBuilder";

import * as RelayConfiguration from "../../Config.ts";
import * as RelayDb from "../../db.ts";
import { relayEnvironmentLinks } from "../../persistence/schema.ts";
import { awaitsSwapConfirmation } from "../remoteControlSwapPlaces.ts";
import { Billing } from "./Billing.ts";
import * as PlanNotices from "./planNotices.ts";
import { nextCheckBeforeBilling, nextCheckOfPlan, planNextCheckAt } from "./planRequests.ts";

/** One address may ask for the list prices this often. */
export const OFFERS_RATE_LIMIT = { limit: 30, periodSeconds: 60 } as const;

export class OffersRateLimiter extends Context.Service<
  OffersRateLimiter,
  { readonly allow: (key: string) => Effect.Effect<boolean> }
>()("t3code-relay/bottega/billing/planApi/OffersRateLimiter") {}

const link = relayEnvironmentLinks;

const currentTraceId = Effect.currentParentSpan.pipe(
  Effect.map((span) => span.traceId),
  Effect.orElseSucceed(() => "unavailable"),
);

const internalError = (reason: RelayInternalError["reason"]) =>
  Effect.flatMap(currentTraceId, (traceId) =>
    Effect.fail(new RelayInternalError({ code: "internal_error", reason, traceId })),
  );

const billingOff = Effect.flatMap(currentTraceId, (traceId) =>
  Effect.fail(new RelayBillingOffError({ code: "billing_off", traceId })),
);

/** `GET /v1/client/plan`. */
export const planForClient = Effect.fnUntraced(function* (
  userId: string,
): Effect.fn.Return<RelayClientPlanResponse, RelayInternalError, Billing> {
  const billing = yield* Billing;
  if (!billing.enabled) return { billing: "off" };
  const lookup = yield* billing.readPlan({ userId });
  // No answer is not "off": the client keeps what it shows and asks again.
  if (lookup._tag !== "answer") return yield* internalError("upstream_unavailable");
  const computersOn = yield* billing
    .computersOn(userId)
    .pipe(Effect.catch(() => internalError("persistence_failed")));
  const { status, plan, limit, trialEndsAt, validUntil, expiredAt, version, offers } =
    lookup.answer;
  return {
    billing: "on",
    status,
    plan,
    limit,
    trialEndsAt,
    validUntil,
    expiredAt,
    version,
    computersOn,
    offers,
  };
});

const planComputerNotFound = Effect.flatMap(currentTraceId, (traceId) =>
  Effect.fail(new RelayPlanComputerNotFoundError({ code: "plan_computer_not_found", traceId })),
);

/** `POST /v1/client/plan/purchase-link`. */
export const purchaseLinkForClient = (userId: string, request: RelayPlanPurchaseLinkRequest) =>
  Billing.use((billing) => billing.createPurchaseLink({ userId, ...request })).pipe(
    Effect.map((url) => ({ url })),
    Effect.catchTags({
      BillingOff: () => billingOff,
      PlanComputerNotFound: () => planComputerNotFound,
      BillingEmailUnavailable: () => internalError("upstream_unavailable"),
      BillingPersistenceError: () => internalError("persistence_failed"),
    }),
  );

/** `POST /v1/client/plan/orders-link`. */
export const ordersLinkForClient = (userId: string, request: RelayPlanOrdersLinkRequest) =>
  Billing.use((billing) => billing.createOrdersLink({ userId, locale: request.locale })).pipe(
    Effect.map((url) => ({ url })),
    Effect.catchTags({ BillingOff: () => billingOff }),
  );

/** `POST /v1/client/plan/purchases/:purchaseId`. */
export const purchaseStatusForClient = (input: {
  readonly userId: string;
  readonly purchaseId: string;
}) =>
  Billing.use((billing) => billing.purchaseStatus(input)).pipe(
    Effect.catchTags({
      BillingOff: () => billingOff,
      BillingRequestFailed: () => internalError("upstream_unavailable"),
    }),
  );

/**
 * `GET /v1/environments/:environmentId/plan`. The credential names a computer, not an
 * account: the account is the one whose link has this computer's remote control on. A
 * computer that several accounts turned on reads the account that linked it last.
 */
export const planForEnvironment = Effect.fnUntraced(function* (computer: {
  readonly environmentId: string;
  readonly environmentPublicKey: string;
}): Effect.fn.Return<RelayEnvironmentPlanResponse, RelayInternalError, Billing | RelayDb.RelayDb> {
  const billing = yield* Billing;
  if (!billing.enabled) {
    return {
      billing: "off",
      nextCheckAt: billing.startsAt,
      planNextCheckAt: nextCheckBeforeBilling({
        startsAt: billing.startsAt,
        environmentId: computer.environmentId,
        nowMillis: yield* Clock.currentTimeMillis,
      }),
    };
  }
  const db = yield* RelayDb.RelayDb;
  const links = yield* db
    .select({
      userId: link.userId,
      on: link.managedTunnelsEnabled,
      awaitsSwapConfirmation,
    })
    .from(link)
    .where(
      and(
        eq(link.environmentId, computer.environmentId),
        eq(link.environmentPublicKey, computer.environmentPublicKey),
        isNull(link.revokedAt),
      ),
    )
    .orderBy(desc(link.updatedAt))
    .pipe(Effect.catch(() => internalError("persistence_failed")));
  const on = links.find((row) => row.on && !row.awaitsSwapConfirmation);
  if (on === undefined) {
    // The time follows the same rule as for a computer that is on: the plan of the account
    // that linked the computer last. A plan the relay cannot read gives none.
    const [linked] = links;
    return {
      billing: "on",
      remoteControl: "off",
      planNextCheckAt:
        linked === undefined
          ? null
          : yield* planNextCheckAt({
              userId: linked.userId,
              environmentId: computer.environmentId,
            }),
    };
  }
  const lookup = yield* billing
    .readPlan({ userId: on.userId, environmentId: computer.environmentId })
    .pipe(
      // The computer has read its plan: the cron stops telling it to.
      PlanNotices.clearedByReading({ userId: on.userId, environmentId: computer.environmentId }),
    );
  // No answer changes nothing for the computer: it keeps its state and asks again.
  if (lookup._tag !== "answer") return yield* internalError("upstream_unavailable");
  const { status, expiredAt, nextChangeAt } = lookup.answer;
  return {
    billing: "on",
    remoteControl: "on",
    status,
    expiredAt,
    nextCheckAt: nextChangeAt,
    planNextCheckAt: nextCheckOfPlan(lookup.answer),
  };
});

const AccountChangedNotice = Schema.fromJsonString(
  Schema.Struct({
    userId: Schema.String.check(Schema.isNonEmpty()),
    version: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  }),
);
const decodeAccountChangedNotice = Schema.decodeUnknownEffect(AccountChangedNotice);

const utf8 = (text: string) => new TextEncoder().encode(text);

/** Compared as digests, so the comparison takes the same time for every length. */
const isBillingServiceBearer = (authorization: string | undefined, secret: string) => {
  const presented = /^Bearer (.+)$/u.exec(authorization ?? "")?.[1];
  return (
    presented !== undefined && Mac.timingSafeEqual(sha256(utf8(presented)), sha256(utf8(secret)))
  );
};

/**
 * `POST /v1/internal/billing/account-changed`. The billing service repeats the notice until it
 * gets a 2xx, so an account the relay keeps nothing for is a success too.
 */
const handleAccountChanged = Effect.fn("relay.bottega.billing.account_changed_notice")(function* (
  request: HttpServerRequest.HttpServerRequest,
) {
  const config = yield* RelayConfiguration.RelayConfiguration;
  const secret = config.billing?.service?.apiSecret;
  if (secret === undefined) return HttpServerResponse.empty({ status: 404 });
  if (!isBillingServiceBearer(request.headers.authorization, Redacted.value(secret))) {
    return HttpServerResponse.empty({ status: 401 });
  }
  const notice = yield* request.text.pipe(
    Effect.flatMap(decodeAccountChangedNotice),
    Effect.option,
  );
  if (notice._tag === "None") return HttpServerResponse.empty({ status: 400 });
  const billing = yield* Billing;
  return yield* billing.accountChanged(notice.value).pipe(
    Effect.as(HttpServerResponse.empty({ status: 204 })),
    Effect.orElseSucceed(() => HttpServerResponse.empty({ status: 500 })),
  );
});

export const layerApi = HttpApiBuilder.group(
  RelayApi,
  "billing",
  Effect.fnUntraced(function* (handlers) {
    const config = yield* RelayConfiguration.RelayConfiguration;
    const billing = yield* Billing;
    const rateLimiter = yield* OffersRateLimiter;
    return handlers
      .handle(
        "listOffers",
        Effect.fn("relay.api.billing.listOffers")(function* () {
          if (!billing.enabled) return { billing: "off" as const, offers: [] };
          const request = yield* HttpServerRequest.HttpServerRequest;
          const clientIp = request.headers["cf-connecting-ip"] ?? "unknown";
          if (!(yield* rateLimiter.allow(clientIp))) {
            yield* HttpEffect.appendPreResponseHandler((_request, response) =>
              Effect.succeed(
                HttpServerResponse.setHeader(
                  response,
                  "retry-after",
                  String(OFFERS_RATE_LIMIT.periodSeconds),
                ),
              ),
            );
            return yield* new RelayOffersRateLimitedError({
              code: "offers_rate_limited",
              traceId: yield* currentTraceId,
            });
          }
          const offers = yield* billing.offers.pipe(
            Effect.catch(() => internalError("upstream_unavailable")),
          );
          return { billing: "on" as const, offers };
        }),
      )
      .handleRaw("accountChanged", ({ request }) =>
        handleAccountChanged(request).pipe(
          Effect.provideService(RelayConfiguration.RelayConfiguration, config),
          Effect.provideService(Billing, billing),
        ),
      );
  }),
);
