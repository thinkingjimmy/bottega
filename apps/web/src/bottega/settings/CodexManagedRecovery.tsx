/**
 * [INPUT]: resolveCodexSettingsPolicy output, BOTTEGA_HIDDEN_FEATURES ("codex-chatgpt-managed"), SettingsRow, SignInStatus, ChatGptConnectionButton, and Button primitives.
 * [OUTPUT]: CodexManagedPreparingRow, CodexManagedSignedOutAction, and CodexManagedCliRecoveryButton — Bottega-owned recovery and gated-action controls for legacy managed Codex instances in Settings.
 * [POS]: apps/web/src/bottega/settings recovery UI extracted from inherited CodexSetupSection.tsx so upstream provider settings keep only minimal one-call hooks.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { resolveCodexSettingsPolicy } from "@t3tools/client-runtime/bottega/codex-managed-visibility";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { T, useGT } from "gt-react";

import { ChatGptConnectionButton } from "../../components/settings/ChatGptConnectionButton";
import { SignInStatus } from "../../components/settings/ProviderAuthenticationSection";
import { SettingsRow } from "../../components/settings/settingsLayout";
import { Button } from "../../components/ui/button";

type CodexSettingsPolicy = ReturnType<typeof resolveCodexSettingsPolicy>;

/** Preparing-state Settings row that keeps Codex CLI recovery available when managed Codex is hidden. */
export function CodexManagedPreparingRow({
  readOnly,
  onUseExistingCli,
}: {
  readonly readOnly: boolean;
  readonly onUseExistingCli: () => void;
}) {
  const gt = useGT();
  return (
    <SettingsRow
      title={gt`ChatGPT account`}
      description={<SignInStatus busy>{gt`Preparing sign-in…`}</SignInStatus>}
      control={
        isHidden("codex-chatgpt-managed") ? (
          <Button size="sm" variant="outline" disabled={readOnly} onClick={onUseExistingCli}>
            <T>Use existing CLI</T>
          </Button>
        ) : undefined
      }
    />
  );
}

/** Signed-out Settings primary action: hides Continue with ChatGPT while retaining saved-account reconnect. */
export function CodexManagedSignedOutAction({
  policy,
  disabled,
  onClick,
}: {
  readonly policy: CodexSettingsPolicy;
  readonly disabled: boolean;
  readonly onClick: () => void;
}) {
  const gt = useGT();
  if (!policy.showChatGptButton) return null;
  return (
    <ChatGptConnectionButton size="sm" disabled={disabled} onClick={onClick}>
      {policy.hasSavedAccount ? gt`Reconnect account` : gt`Continue with ChatGPT`}
    </ChatGptConnectionButton>
  );
}

/** Settings CLI recovery action rendered for legacy managed Codex across signed-in, signed-out, and query-error states. */
export function CodexManagedCliRecoveryButton({
  policy,
  disabled,
  onClick,
}: {
  readonly policy: CodexSettingsPolicy;
  readonly disabled: boolean;
  readonly onClick: () => void;
}) {
  if (!policy.showUseExistingCli) return null;
  return (
    <Button size="sm" variant={policy.useExistingCliVariant} disabled={disabled} onClick={onClick}>
      <T>Use existing CLI</T>
    </Button>
  );
}
