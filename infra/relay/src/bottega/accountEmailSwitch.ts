/**
 * [INPUT]: Bottega's hidden-feature registry and the AccountEmails service contract.
 * [OUTPUT]: The AccountEmails layer selected by account deletion email visibility.
 * [POS]: Keeps upstream's deletion email resources hidden while the notice uses upstream contact details.
 * [PROTOCOL]: Update this header when making changes.
 */
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as AccountEmails from "../accounts/AccountEmails.ts";

export const ACCOUNT_DELETION_EMAIL_FEATURE = "account-deletion-email";

// Reporting success clears the stored address instead of keeping it and retrying forever.
const disabledLayer = Layer.succeed(AccountEmails.AccountEmails, {
  sendDeletionNotice: Effect.fnUntraced(function* () {}),
});

export const whenShown = <E, R>(
  declare: Effect.Effect<Layer.Layer<AccountEmails.AccountEmails>, E, R>,
  hidden: boolean = isHidden(ACCOUNT_DELETION_EMAIL_FEATURE),
) => (hidden ? Effect.succeed(disabledLayer) : declare);
