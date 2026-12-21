/**
 * [INPUT]: The Worker configuration values of billing, as a deployment passes them.
 * [OUTPUT]: Checks when billing is on: only with the exact mode `enabled` and the address and both secrets set; a mode or a start time that cannot be read is unset and fails nothing; a retry interval that cannot be read keeps its default.
 * [POS]: Unit tests for the billing switch (config.ts).
 * [PROTOCOL]: Update this header when making changes.
 */
import { describe, expect, it } from "@effect/vitest";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";

import { billingConfiguration, DEFAULT_BILLING_RETRY } from "./config.ts";

const COMPLETE = {
  RELAY_BILLING_MODE: "enabled",
  BILLING_URL: "https://billing.example.test",
  BILLING_API_SECRET: "api-secret",
  BILLING_LINK_SECRET: "link-secret",
};

const load = (values: Record<string, string>) =>
  billingConfiguration.pipe(
    Effect.provide(ConfigProvider.layer(ConfigProvider.fromUnknown(values))),
  );

describe("the billing switch", () => {
  it.effect("is off unless the mode is enabled and the service is fully configured", () =>
    Effect.gen(function* () {
      expect(yield* load({})).toEqual({
        service: null,
        startsAt: null,
        retry: DEFAULT_BILLING_RETRY,
      });

      const on = yield* load(COMPLETE);
      expect(on.service?.baseUrl).toBe("https://billing.example.test");
      expect(on.service && Redacted.value(on.service.apiSecret)).toBe("api-secret");
      expect(on.service && Redacted.value(on.service.linkSecret)).toBe("link-secret");

      // The mode alone turns nothing on. A deployment passes an unset value as an empty string.
      for (const missing of ["BILLING_URL", "BILLING_API_SECRET", "BILLING_LINK_SECRET"]) {
        expect((yield* load({ ...COMPLETE, [missing]: "" })).service).toBeNull();
        const { [missing]: _unset, ...rest } = COMPLETE as Record<string, string>;
        expect((yield* load(rest)).service).toBeNull();
      }
      // The service alone turns nothing on either.
      expect((yield* load({ ...COMPLETE, RELAY_BILLING_MODE: "off" })).service).toBeNull();
      expect((yield* load({ ...COMPLETE, RELAY_BILLING_MODE: "" })).service).toBeNull();
    }),
  );

  it.effect(
    "reads a mode or a start time it does not know as unset, so a typo deploys with billing off",
    () =>
      Effect.gen(function* () {
        for (const mode of ["on", "Enabled", "true", "enabled,"]) {
          expect((yield* load({ ...COMPLETE, RELAY_BILLING_MODE: mode })).service).toBeNull();
        }
        expect(yield* load({ RELAY_BILLING_STARTS_AT: "next month" })).toEqual({
          service: null,
          startsAt: null,
          retry: DEFAULT_BILLING_RETRY,
        });

        // The start time is independent of the mode: it is what an "off" relay tells computers.
        expect(yield* load({ RELAY_BILLING_STARTS_AT: "2027-01-15T08:00:00+08:00" })).toEqual({
          service: null,
          startsAt: "2027-01-15T00:00:00.000Z",
          retry: DEFAULT_BILLING_RETRY,
        });
      }),
  );

  it.effect("reads each retry interval by itself and keeps the default of one it cannot read", () =>
    Effect.gen(function* () {
      const configured = yield* load({
        RELAY_BILLING_RETRY_FIRST_WEEK_SECONDS: "120",
        RELAY_BILLING_RETRY_FIRST_MONTH_SECONDS: "",
        RELAY_BILLING_RETRY_LATER_SECONDS: "43200",
      });
      expect(configured.retry).toEqual({
        firstWeekSeconds: 120,
        firstMonthSeconds: DEFAULT_BILLING_RETRY.firstMonthSeconds,
        laterSeconds: 43_200,
      });
      // An interval of nothing would make every refused computer ask without a pause.
      for (const unreadable of ["0", "-5", "1.5", "5 minutes"]) {
        const loaded = yield* load({ RELAY_BILLING_RETRY_FIRST_WEEK_SECONDS: unreadable });
        expect(loaded.retry).toEqual(DEFAULT_BILLING_RETRY);
      }
    }),
  );
});
