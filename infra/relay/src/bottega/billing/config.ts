/**
 * [INPUT]: The Worker's configuration: RELAY_BILLING_MODE, BILLING_URL, BILLING_API_SECRET, BILLING_LINK_SECRET and RELAY_BILLING_STARTS_AT.
 * [OUTPUT]: BillingConfiguration, the part of RelayConfiguration that billing reads, and the Config that loads it.
 * [POS]: Bottega Connect billing: the one switch. Billing is on only when the mode says so and the service's address and both secrets are set; everything else reads "off".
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

export interface BillingConfiguration {
  /** Null while billing is off. */
  readonly service: BillingServiceSettings | null;
  /** When billing is planned to start. A computer that reads "off" asks again at this time. */
  readonly startsAt: string | null;
}

const BillingMode = Schema.Literals(["off", "enabled"]);
const decodeBillingMode = Schema.decodeUnknownEffect(BillingMode);

/** A deployment passes an unset variable as an empty string. */
const nonEmpty = <A>(value: Option.Option<A>, text: (value: A) => string) =>
  Option.filter(value, (present) => text(present).trim().length > 0);

const modeConfig = Config.String("RELAY_BILLING_MODE").pipe(
  Config.withDefault("off"),
  Config.map((value) => value.trim() || "off"),
  Config.mapEffect((value) =>
    decodeBillingMode(value).pipe(Effect.mapError((error) => new Config.ConfigError(error))),
  ),
);

const decodeStartsAt = Schema.decodeUnknownEffect(Schema.DateTimeUtcFromString);

const startsAtConfig = Config.option(Config.String("RELAY_BILLING_STARTS_AT")).pipe(
  Config.mapEffect((value) => {
    const text = Option.getOrNull(nonEmpty(value, (present) => present));
    if (text === null) return Effect.succeed(null);
    return decodeStartsAt(text.trim()).pipe(
      Effect.map(DateTime.formatIso),
      Effect.mapError((error) => new Config.ConfigError(error)),
    );
  }),
);

export const billingConfiguration = Effect.gen(function* () {
  const mode = yield* modeConfig;
  const baseUrl = nonEmpty(yield* Config.option(Config.String("BILLING_URL")), (value) => value);
  const apiSecret = nonEmpty(
    yield* Config.option(Config.Redacted("BILLING_API_SECRET")),
    Redacted.value,
  );
  const linkSecret = nonEmpty(
    yield* Config.option(Config.Redacted("BILLING_LINK_SECRET")),
    Redacted.value,
  );
  const startsAt = yield* startsAtConfig;
  const service =
    mode === "enabled" &&
    Option.isSome(baseUrl) &&
    Option.isSome(apiSecret) &&
    Option.isSome(linkSecret)
      ? { baseUrl: baseUrl.value.trim(), apiSecret: apiSecret.value, linkSecret: linkSecret.value }
      : null;
  return { service, startsAt } satisfies BillingConfiguration;
});
