/**
 * [INPUT]: A signed-in provider's live snapshot.
 * [OUTPUT]: The Account row at the top of its settings: who it is signed in as, or with which plan.
 * [POS]: Account row for CLI providers that sign in outside Bottega; providers with in-app sign-in use ProviderAuthenticationSection or the Codex setup section instead.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ServerProvider } from "@t3tools/contracts/server";
import { T, useGT } from "gt-react";

import { RedactedSensitiveText } from "../../components/settings/RedactedSensitiveText";
import { SettingsRow } from "../../components/settings/settingsLayout";

export function ProviderAccountRow({ provider }: { readonly provider: ServerProvider }) {
  const gt = useGT();
  const email = provider.auth.email?.trim();
  const label = provider.auth.label?.trim();
  return (
    <SettingsRow
      title={gt`Account`}
      description={
        email ? (
          <T>
            Signed in as{" "}
            <RedactedSensitiveText
              value={email}
              ariaLabel={gt`Toggle account email visibility`}
              revealTooltip={gt`Click to reveal email`}
              hideTooltip={gt`Click to hide email`}
              className="break-all"
            />
          </T>
        ) : label ? (
          gt`Signed in · ${{ plan: label }}`
        ) : (
          gt`Signed in.`
        )
      }
    />
  );
}
