/**
 * [INPUT]: RELAY_ACCOUNT_EMAIL_ENABLED and the AccountEmails service contract.
 * [OUTPUT]: The feature-flagged AccountEmails layer and a deletion-notice service that does nothing.
 * [POS]: Keeps upstream's deletion email resources optional while the notice uses upstream contact details.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as AccountEmails from "./AccountEmails.ts";

const accountEmailEnabled = Config.Boolean("RELAY_ACCOUNT_EMAIL_ENABLED").pipe(
  Config.withDefault(false),
);

// Reporting success clears the stored address instead of keeping it and retrying forever.
const disabledLayer = Layer.succeed(AccountEmails.AccountEmails, {
  sendDeletionNotice: Effect.fnUntraced(function* () {}),
});

export const whenEnabled = <E, R>(
  declare: Effect.Effect<Layer.Layer<AccountEmails.AccountEmails>, E, R>,
) =>
  Effect.flatMap(accountEmailEnabled, (enabled) =>
    enabled ? declare : Effect.succeed(disabledLayer),
  );
