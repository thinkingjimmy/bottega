/**
 * [INPUT]: ProviderDriverKind, ProviderAuthMethod id/name, and MessageResolver from gt-react.
 * [OUTPUT]: resolveProviderAuthMethodName — translates known built-in Claude and Codex auth method IDs and preserves server-provided names for unknown methods.
 * [POS]: Shared Web i18n helper used by GuidedAgentSetup and ProviderAuthenticationSection.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import type { ProviderAuthMethod } from "@t3tools/contracts/providerSetup";
import { msg } from "gt-react";

import type { MessageResolver } from "../../i18n/messages";

const CLAUDE_METHOD_LABELS: Readonly<Record<string, string>> = {
  claudeai: msg("Claude subscription"),
  console: msg("Anthropic Console"),
  sso: msg("Single sign-on"),
};

const CODEX_METHOD_LABELS: Readonly<Record<string, string>> = {
  chatgpt: msg("ChatGPT account"),
  apiKey: msg("API key"),
};

export function resolveProviderAuthMethodName(
  driver: ProviderDriverKind,
  method: Pick<ProviderAuthMethod, "id" | "name">,
  resolve: MessageResolver,
): string {
  const known =
    driver === "claudeAgent"
      ? CLAUDE_METHOD_LABELS[method.id]
      : driver === "codex"
        ? CODEX_METHOD_LABELS[method.id]
        : undefined;
  return (known !== undefined ? resolve(known) : null) ?? method.name;
}
