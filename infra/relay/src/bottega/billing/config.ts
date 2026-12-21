/**
 * [INPUT]: The Worker's configuration: RELAY_BILLING_MODE, BILLING_URL, BILLING_API_SECRET, BILLING_LINK_SECRET, RELAY_BILLING_STARTS_AT and the three RELAY_BILLING_RETRY_* intervals.
 * [OUTPUT]: BillingConfiguration, the part of RelayConfiguration that billing reads, the Config that loads it, and the default intervals at which a computer that its plan refused asks again.
 * [POS]: Bottega Connect billing: the one switch. Billing is on only for the exact mode `enabled` with the service's address and both secrets set; every other value reads "off" and never fails a deployment.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as Config from "effect/Config";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";

export interface BillingServiceSettings {
  readonly baseUrl: string;
  /** Authenticates the relay to the billing service, and the service's change notices to the relay. */
  readonly apiSecret: Redacted.Redacted<string>;
  /** Signs the links a browser opens at the billing service. */
  readonly linkSecret: Redacted.Redacted<string>;
}

/**
 * How long a computer whose tunnel recovery the plan refused waits before it asks again, by
 * how long ago the plan ended. The relay decides, so a change needs no new release of the app.
 */
export interface BillingRetryIntervals {
  /** The plan ended less than 7 days ago, and for a plan whose computers are all in use. */
  readonly firstWeekSeconds: number;
  /** The plan ended 7 to 30 days ago. */
  readonly firstMonthSeconds: number;
  /** The plan ended more than 30 days ago. */
  readonly laterSeconds: number;
}

export const DEFAULT_BILLING_RETRY: BillingRetryIntervals = {
  firstWeekSeconds: 5 * 60,
  firstMonthSeconds: 60 * 60,
  laterSeconds: 24 * 60 * 60,
};

export interface BillingConfiguration {
  /** Null while billing is off. */
  readonly service: BillingServiceSettings | null;
  /** When billing is planned to start. A computer that reads "off" asks again at this time. */
  readonly startsAt: string | null;
  /** Absent means DEFAULT_BILLING_RETRY. */
  readonly retry?: BillingRetryIntervals;
}

/** A deployment passes an unset variable as an empty string. */
const nonEmpty = <A>(value: Option.Option<A>, text: (value: A) => string) =>
  Option.filter(value, (present) => text(present).trim().length > 0);

const decodeStartsAt = Schema.decodeUnknownOption(Schema.DateTimeUtcFromString);

/**
 * A value this cannot read leaves billing off and the start time unset: a typo neither stops a
 * deployment nor turns billing on. Only the exact mode `enabled` turns it on.
 */
export const billingConfiguration = Effect.gen(function* () {
  const text = (name: string) =>
    Config.option(Config.String(name)).pipe(
      Config.map((value) =>
        Option.map(
          nonEmpty(value, (present) => present),
          (present) => present.trim(),
        ),
      ),
    );
  const mode = yield* text("RELAY_BILLING_MODE");
  const baseUrl = yield* text("BILLING_URL");
  const apiSecret = nonEmpty(
    yield* Config.option(Config.Redacted("BILLING_API_SECRET")),
    Redacted.value,
  );
  const linkSecret = nonEmpty(
    yield* Config.option(Config.Redacted("BILLING_LINK_SECRET")),
    Redacted.value,
  );
  const startsAtText = yield* text("RELAY_BILLING_STARTS_AT");
  const startsAt = Option.flatMap(startsAtText, decodeStartsAt);
  if (Option.isSome(startsAtText) && Option.isNone(startsAt)) {
    yield* Effect.logWarning("RELAY_BILLING_STARTS_AT is not an ISO 8601 time; it is ignored");
  }
  const retrySeconds = Effect.fnUntraced(function* (name: string, fallback: number) {
    const configured = yield* text(name);
    if (Option.isNone(configured)) return fallback;
    const seconds = Number(configured.value);
    if (Number.isInteger(seconds) && seconds > 0) return seconds;
    yield* Effect.logWarning(`${name} is not a whole number of seconds above 0; it is ignored`);
    return fallback;
  });
  const retry: BillingRetryIntervals = {
    firstWeekSeconds: yield* retrySeconds(
      "RELAY_BILLING_RETRY_FIRST_WEEK_SECONDS",
      DEFAULT_BILLING_RETRY.firstWeekSeconds,
    ),
    firstMonthSeconds: yield* retrySeconds(
      "RELAY_BILLING_RETRY_FIRST_MONTH_SECONDS",
      DEFAULT_BILLING_RETRY.firstMonthSeconds,
    ),
    laterSeconds: yield* retrySeconds(
      "RELAY_BILLING_RETRY_LATER_SECONDS",
      DEFAULT_BILLING_RETRY.laterSeconds,
    ),
  };
  const service =
    Option.contains(mode, "enabled") &&
    Option.isSome(baseUrl) &&
    Option.isSome(apiSecret) &&
    Option.isSome(linkSecret)
      ? { baseUrl: baseUrl.value, apiSecret: apiSecret.value, linkSecret: linkSecret.value }
      : null;
  return {
    service,
    startsAt: Option.getOrNull(Option.map(startsAt, DateTime.formatIso)),
    retry,
  } satisfies BillingConfiguration;
});
