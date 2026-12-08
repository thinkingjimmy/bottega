/**
 * [INPUT]: accountEmailSwitch.ts, Bottega's hidden-feature registry, and the AccountEmails service contract.
 * [OUTPUT]: Tests of hidden and visible account deletion email layer selection.
 * [POS]: Keeps account deletion independent of the email binding until Bottega owns the notice copy.
 * [PROTOCOL]: Update this header when making changes.
 */
import { describe, expect, it } from "@effect/vitest";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";

import * as AccountEmails from "../accounts/AccountEmails.ts";
import * as AccountEmailSwitch from "./accountEmailSwitch.ts";

describe("accountEmailSwitch", () => {
  it.effect("does not declare email resources while the notice is hidden", () => {
    let declared = false;
    const declare = Effect.sync(() => {
      declared = true;
      return Layer.mock(AccountEmails.AccountEmails, {
        sendDeletionNotice: () => Effect.void,
      });
    });

    return Effect.gen(function* () {
      const layer = yield* AccountEmailSwitch.whenShown(declare, true);
      const sent = yield* Effect.gen(function* () {
        const emails = yield* AccountEmails.AccountEmails;
        return yield* Effect.exit(emails.sendDeletionNotice({ to: "deleted@example.com" }));
      }).pipe(Effect.provide(layer));

      expect(Exit.isSuccess(sent)).toBe(true);
      expect(declared).toBe(false);
    });
  });

  it.effect("returns the declared layer when the notice is shown", () => {
    const produced = Layer.mock(AccountEmails.AccountEmails, {
      sendDeletionNotice: () => Effect.void,
    });

    return Effect.gen(function* () {
      const layer = yield* AccountEmailSwitch.whenShown(Effect.succeed(produced), false);
      expect(layer).toBe(produced);
    });
  });

  it("keeps the notice hidden while it carries upstream contact details", () => {
    expect(
      isHidden(AccountEmailSwitch.ACCOUNT_DELETION_EMAIL_FEATURE) ||
        !AccountEmails.ACCOUNT_EMAIL_REPLY_TO.endsWith("@t3.tools"),
    ).toBe(true);
  });
});
