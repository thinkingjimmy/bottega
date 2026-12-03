/**
 * [INPUT]: A user message's input intent, delivery status, and message resolver.
 * [OUTPUT]: The visible and accessible labels for a steer marker.
 * [POS]: Describes user message intent for the native conversation and read-only previews.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { OrchestrationV2UserMessageInputIntent } from "@t3tools/contracts";
import { msg } from "gt-react-native";

import { m, type MessageResolver } from "../../i18n/messages";

export interface UserMessageIntentBadgePresentation {
  readonly label: string;
  readonly accessibilityLabel: string;
}

export function resolveUserMessageIntentBadge(
  intent: OrchestrationV2UserMessageInputIntent | undefined,
  unread = false,
  resolve: MessageResolver = m,
): UserMessageIntentBadgePresentation | null {
  if (intent !== "steer" && intent !== "promoted_queued_to_steer") return null;
  // bottega: Reuse the desktop timeline's short steer label in every locale.
  return {
    label: unread
      ? resolve(msg("Steer · waiting to be read"))
      : resolve(msg("Steer", { $context: "noun, a message that steers the running turn" })),
    accessibilityLabel: unread
      ? resolve(msg("Steer waiting for the agent to read it after the running command finishes"))
      : intent === "promoted_queued_to_steer"
        ? resolve(msg("Originally queued, then promoted to steer the active turn"))
        : resolve(msg("Steered the active turn")),
  };
}
