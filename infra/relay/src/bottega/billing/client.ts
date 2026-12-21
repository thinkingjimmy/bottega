/**
 * [INPUT]: The billing service's address and API secret, an HttpClient, and the wire shapes shared with the clients in @t3tools/contracts.
 * [OUTPUT]: makeBillingClient: the five relay-facing requests of the billing service, each with a 5 second limit and one failure type; the Entitlement shape the relay caches; and signLinkToken for the links a browser opens.
 * [POS]: Bottega Connect billing: the only code that talks to the billing service. The wire contract is the service's `contract.ts`; change both together.
 * [PROTOCOL]: Update this header when making changes.
 */
import { hmac } from "@noble/hashes/hmac";
import { sha256 } from "@noble/hashes/sha2";
import {
  type BillingOffer,
  BillingOfferView,
  BillingPlan,
  BillingStatus,
  RelayPlanPurchaseStatusResponse,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import * as Base64Url from "effect/encoding/Base64Url";
import type * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpClientResponse from "effect/http/HttpClientResponse";

import type { BillingServiceSettings } from "./config.ts";

const BILLING_REQUEST_TIMEOUT = "5 seconds";

const NonNegativeInt = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));
/** An ISO 8601 time. A text that is not a time makes the whole answer unusable. */
const WireTime = Schema.String.check(
  Schema.makeFilter((value) => Option.isSome(DateTime.make(value)) || "an ISO 8601 time"),
);

/** `POST /v1/entitlement`: what the account may use now. */
export const Entitlement = Schema.Struct({
  userId: Schema.String,
  status: BillingStatus,
  plan: Schema.NullOr(BillingPlan),
  limit: NonNegativeInt,
  trialEndsAt: Schema.NullOr(WireTime),
  validUntil: Schema.NullOr(WireTime),
  expiredAt: Schema.NullOr(WireTime),
  nextChangeAt: Schema.NullOr(WireTime),
  version: NonNegativeInt,
  candidates: Schema.Array(Schema.String),
  offers: Schema.Array(BillingOfferView),
});
export type Entitlement = typeof Entitlement.Type;

const EntitlementBatch = Schema.Struct({
  accounts: Schema.Array(
    Schema.Struct({
      userId: Schema.String,
      status: BillingStatus,
      limit: NonNegativeInt,
      expiredAt: Schema.NullOr(WireTime),
      nextChangeAt: Schema.NullOr(WireTime),
      version: NonNegativeInt,
    }),
  ),
});

const Offers = Schema.Struct({ offers: Schema.Array(BillingOfferView) });
const Ok = Schema.Struct({ ok: Schema.Literal(true) });

const BillingOperation = Schema.Literals([
  "entitlement",
  "entitlements-batch",
  "offers",
  "purchase-status",
  "delete-account",
]);
type BillingOperation = typeof BillingOperation.Type;

/** The service did not answer in time, answered an error, or answered a body the relay cannot read. */
export class BillingRequestFailed extends Schema.TaggedError<BillingRequestFailed>()(
  "BillingRequestFailed",
  { operation: BillingOperation, cause: Schema.Defect() },
) {
  override get message(): string {
    return `Billing service '${this.operation}' request failed`;
  }
}

/** The payload of a signed link, as the billing service reads it. */
export interface LinkToken {
  readonly purpose: "buy" | "orders";
  readonly userId: string;
  /** Prefills the checkout. */
  readonly email: string;
  /** Only for "buy". */
  readonly offer?: BillingOffer;
  readonly locale: string;
  /** The computer the purchase was started on. */
  readonly buyer?: string;
  /** The computer the user chose to keep. */
  readonly keep?: string;
  /** The entitlement version the client saw. */
  readonly seenVersion?: number;
  /** Seconds since the epoch. */
  readonly exp: number;
}

const LINK_TOKEN_VERSION = "v1";

const linkTokenSignature = (secret: string, signed: string) =>
  Base64Url.encode(
    hmac(sha256, new TextEncoder().encode(secret), new TextEncoder().encode(signed)),
  );

/** `v1.<base64url JSON payload>.<base64url HMAC-SHA256 of "v1." + the payload part>`. */
export const signLinkToken = (secret: string, payload: LinkToken) => {
  const signed = `${LINK_TOKEN_VERSION}.${Base64Url.encode(JSON.stringify(payload))}`;
  return `${signed}.${linkTokenSignature(secret, signed)}`;
};

const withoutTrailingSlash = (baseUrl: string) => baseUrl.replace(/\/+$/u, "");

/** The address of a page or a request of the billing service: `<BILLING_URL><path>`. */
export const billingUrl = (settings: BillingServiceSettings, path: string) =>
  `${withoutTrailingSlash(settings.baseUrl)}${path}`;

export const makeBillingClient = (
  settings: BillingServiceSettings,
  client: HttpClient.HttpClient,
) => {
  // The limit covers the body read, so a response that stalls still fails in time.
  const send = <S extends Schema.Top>(
    operation: BillingOperation,
    request: HttpClientRequest.HttpClientRequest,
    answer: S,
  ) =>
    request.pipe(
      HttpClientRequest.bearerToken(Redacted.value(settings.apiSecret)),
      client.execute,
      Effect.flatMap(HttpClientResponse.filterStatusOk),
      Effect.flatMap((response) => response.json),
      Effect.flatMap(Schema.decodeUnknownEffect(answer)),
      Effect.timeout(BILLING_REQUEST_TIMEOUT),
      Effect.mapError((cause) => new BillingRequestFailed({ operation, cause })),
      Effect.withSpan("relay.bottega.billing.request"),
    );

  const post = <S extends Schema.Top>(
    operation: BillingOperation,
    path: string,
    body: unknown,
    answer: S,
  ) =>
    send(
      operation,
      HttpClientRequest.post(billingUrl(settings, path)).pipe(
        HttpClientRequest.bodyJsonUnsafe(body),
      ),
      answer,
    );

  return {
    /**
     * `startTrial` tells the service when the account first turned remote control on; the
     * service keeps it only when the account has no trial yet.
     */
    entitlement: (input: {
      readonly userId: string;
      readonly environmentId?: string | undefined;
      readonly startTrial?: { readonly startedAt: string } | undefined;
    }) =>
      post(
        "entitlement",
        "/v1/entitlement",
        {
          userId: input.userId,
          ...(input.environmentId === undefined ? {} : { environmentId: input.environmentId }),
          ...(input.startTrial === undefined ? {} : { startTrial: input.startTrial }),
        },
        Entitlement,
      ).pipe(
        // An answer about another account must never be used for this one.
        Effect.filterOrFail(
          (answer) => answer.userId === input.userId,
          () =>
            new BillingRequestFailed({
              operation: "entitlement",
              cause: "the answer names another account",
            }),
        ),
      ),
    /** At most 100 accounts. */
    entitlementsBatch: (input: { readonly userIds: ReadonlyArray<string> }) =>
      post("entitlements-batch", "/v1/entitlements/batch", input, EntitlementBatch).pipe(
        Effect.map((answer) => answer.accounts),
      ),
    offers: send("offers", HttpClientRequest.get(billingUrl(settings, "/v1/offers")), Offers).pipe(
      Effect.map((answer) => answer.offers),
    ),
    purchaseStatus: (input: { readonly userId: string; readonly purchaseId: string }) =>
      post("purchase-status", "/v1/purchases/status", input, RelayPlanPurchaseStatusResponse),
    deleteAccount: (input: { readonly userId: string }) =>
      post("delete-account", "/v1/accounts/delete", input, Ok).pipe(Effect.asVoid),
  };
};

export type BillingClient = ReturnType<typeof makeBillingClient>;
