/**
 * [INPUT]: AccountEmailSwitch.ts, relay configuration, and the AccountEmails service contract.
 * [OUTPUT]: Tests of feature-flagged account email layer selection.
 * [POS]: Keeps account deletion independent of the email binding until Bottega owns the notice copy.
 * [PROTOCOL]: Update this header when making changes.
 */
import { describe, expect, it } from "@effect/vitest";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";

import * as AccountEmails from "./AccountEmails.ts";
import * as AccountEmailSwitch from "./AccountEmailSwitch.ts";

const config = (values: Record<string, string>) =>
  ConfigProvider.layer(ConfigProvider.fromUnknown(values));

describe("AccountEmailSwitch", () => {
  it.effect("does not declare email resources while the flag is unset", () => {
    let declared = false;
    const declare = Effect.sync(() => {
      declared = true;
      return Layer.mock(AccountEmails.AccountEmails, {
        sendDeletionNotice: () => Effect.void,
      });
    });

    return Effect.gen(function* () {
      const layer = yield* AccountEmailSwitch.whenEnabled(declare);
      const sent = yield* Effect.gen(function* () {
        const emails = yield* AccountEmails.AccountEmails;
        return yield* Effect.exit(emails.sendDeletionNotice({ to: "deleted@example.com" }));
      }).pipe(Effect.provide(layer));

      expect(Exit.isSuccess(sent)).toBe(true);
      expect(declared).toBe(false);
    }).pipe(Effect.provide(config({})));
  });

  it.effect("declares and uses the email layer when the flag is true", () => {
    let declared = false;
    const sentTo: Array<string> = [];
    const declare = Effect.sync(() => {
      declared = true;
      return Layer.mock(AccountEmails.AccountEmails, {
        sendDeletionNotice: ({ to }) => Effect.sync(() => void sentTo.push(to)),
      });
    });

    return Effect.gen(function* () {
      const layer = yield* AccountEmailSwitch.whenEnabled(declare);
      yield* Effect.gen(function* () {
        const emails = yield* AccountEmails.AccountEmails;
        yield* emails.sendDeletionNotice({ to: "deleted@example.com" });
      }).pipe(Effect.provide(layer));

      expect(declared).toBe(true);
      expect(sentTo).toEqual(["deleted@example.com"]);
    }).pipe(Effect.provide(config({ RELAY_ACCOUNT_EMAIL_ENABLED: "true" })));
  });
});
