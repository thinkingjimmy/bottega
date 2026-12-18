/**
 * [INPUT]: Bottega's product scope, composer skills, and conversation items.
 * [OUTPUT]: Feature visibility for settings, the composer, chat, and relay capabilities.
 * [POS]: Shared feature visibility for web, desktop, mobile, and the relay.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  openArtifactCreationKey,
  openArtifactTypeForComposerSkill,
  type BottegaComposerSkillId,
  type OrchestrationV2TurnItem,
} from "@t3tools/contracts";

// Developer features (worktrees, diff, pull requests, issues, terminal, scheduled tasks, history
// import, linked environments, the device and side chat panels) stay visible: Bottega keeps them
// and simplifies their UI instead. Their entry points still call isHidden, so one line here hides
// one again.
const BOTTEGA_HIDDEN_FEATURES: ReadonlySet<string> = new Set([
  "tailscale",
  "account-link",
  "guest-links",
  "mobile-store-links",
  "ios-thread-open-in-devin",
  "terminal-drawer-toggle",
  // Bottega ships one theme; only its light and dark appearance can change.
  "custom-themes",
  // The Dev and Nightly sidebar artwork.
  "environment-artwork",
  // Setup covers agents and projects only; the phone and `bottega` on PATH live in Settings.
  "onboarding-phone",
  "onboarding-cli-path",
  // Setup ends with Start; the first App is made from the Apps page.
  "onboarding-first-app",
  // Setup lists the agents Bottega knows; the ACP Registry is browsed from Settings → Providers.
  "onboarding-acp-registry",
  // The Bottega Connect account (avatar and sign-in) lives in Settings → Sharing & access, not the sidebar.
  "connect-sidebar-account",
  // The chat column keeps the Comfortable width; the width mechanism stays, the setting does not.
  "chat-width-setting",
  "thread-details-reordering",
  "same-model-context-recovery",
  // Inline HTML previews follow the chat column width.
  "html-preview-width-setting",
  // Sidebar thread row customization lives inside SidebarAppearanceSection instead of a separate Interface dialog row.
  "sidebar-row-layout-dialog",
  "manual-storage-cleanup",
  // Agent feedback has one switch in Settings → About. Upstream's select of modes in Labs stays out.
  "agent-feedback-labs",
  // Durable workflows are in the engine and stay Off. The Labs setting and the command palette
  // entry appear when the Workflows page has Bottega's design; the page's route stays reachable.
  "workflows",
  // Polish ships its catalogs but stays out of the pickers and detection until Bottega's own
  // strings are translated; upstream's pl.json covers only upstream's text.
  "locale-pl",
  // Connect redesign: account-only Connect replaces the separate Environments page
  // and non-account pairing/routing/permissions UI; linked environments are surfaced inside Connect.
  "environments-page",
  "non-account-pairing",
  // Mobile Settings Option C replaces bulky phone/code/terminal preview cards with compact
  // segmented color scheme and unified mobile-native typography controls.
  "mobile-appearance-previews",
  // Android uses a single navigation layout without a One UI / Material switcher in Appearance.
  "mobile-android-navigation-style",
  // Mobile Source control & issues uses the C1 overview, per-computer directory, and unified L3 detail page.
  "mobile-source-control-legacy-rows",
  // Upstream Sync 10 features waiting for a product decision before exposing entry points.
  "connect-host-requests",
  // The relay's deletion notice still carries upstream's reply address and links; it stays hidden until Bottega has its own.
  "account-deletion-email",
  // Upstream Sync 11 feature kept hidden by product decision.
  "connect-direct-pairing",
  // Desktop Rosetta and host resource warnings move from the PC sidebar into bottom-right toasts.
  "sidebar-architecture-warning",
  "sidebar-host-pressure",
  // Standalone provider update bar and legacy expanding capsule are unified into the sidebar update anchor and popover hub.
  "sidebar-provider-update-pill",
  "sidebar-legacy-update-pill",
  // Compact single-column iOS layouts always open the home thread list when switching to Chats.
  "mobile-ios-chats-tab-return-to-chat",
  // Upstream Sync 14 features kept hidden by product decision.
  // Thread group icon and color picker are open; whole-group sidebar background tint stays hidden for a calm sidebar.
  "thread-group-background-tint",
  "home-screen-widgets",
  // Upstream Sync 15 features waiting for a product decision before exposing entry points.
  "composer-colon-skill-expansion",
  "thread-turn-jump-shortcuts",
  "mobile-thread-title-pin",
  "git-actions-hidden-default-and-stop-push",
  "pr-github-artifacts",
  "composer-pasted-api-key-review",
  "host-pressure-move-heavy-threads",
  "shared-right-panel-width-setting",
  "screen-share-mask-sensitive-details",
  "cohere-transcribe-2-models",
  "composer-fork-slash-command",
  "source-control-account-rules",
]);

export function isHidden(feature: string): boolean {
  return BOTTEGA_HIDDEN_FEATURES.has(feature);
}

export function isHiddenContextRecovery(item: OrchestrationV2TurnItem): boolean {
  if (item.type !== "handoff" || item.status !== "completed") return false;
  const sources = item.fromModelSelections;
  // Recovery reuses the provider thread. A fork can use the same model in a different thread.
  return (
    item.strategy === "full_thread_summary" &&
    item.fromProviderThreadIds.length === 1 &&
    item.fromProviderThreadIds[0] === item.toProviderThreadId &&
    sources?.length === 1 &&
    sources[0]!.instanceId === item.toProviderInstanceId &&
    sources[0]!.model === item.toModel &&
    isHidden("same-model-context-recovery")
  );
}

export function isComposerSkillVisible(skillId: BottegaComposerSkillId): boolean {
  const type = openArtifactTypeForComposerSkill(skillId);
  return type === undefined || !isHidden(openArtifactCreationKey(type));
}
