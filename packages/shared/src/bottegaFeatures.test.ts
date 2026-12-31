import { expect, it } from "vite-plus/test";

import { isComposerSkillVisible, isHidden } from "./bottegaFeatures.ts";

const FEATURES_THE_FORK_HIDES = [
  "tailscale",
  "account-link",
  "guest-links",
  "mobile-store-links",
  "ios-thread-open-in-devin",
  "terminal-drawer-toggle",
  "custom-themes",
  "environment-artwork",
  "onboarding-phone",
  "onboarding-cli-path",
  "onboarding-first-app",
  "onboarding-acp-registry",
  "connect-sidebar-account",
  "chat-width-setting",
  "html-preview-width-setting",
  "manual-storage-cleanup",
  "agent-feedback-labs",
  "workflows",
  "locale-pl",
  "environments-page",
  "non-account-pairing",
  "mobile-appearance-previews",
  "mobile-android-navigation-style",
  "mobile-source-control-legacy-rows",
  "connect-host-requests",
  "connect-direct-pairing",
  "sidebar-provider-stack",
  "mobile-ios-chats-tab-return-to-chat",
];

it("reports every feature the fork hides as hidden", () => {
  for (const feature of FEATURES_THE_FORK_HIDES) {
    expect(isHidden(feature), feature).toBe(true);
  }
});

it("keeps a feature outside the hidden list visible", () => {
  for (const feature of [
    "diff",
    "terminal",
    "worktrees",
    "pull-requests",
    "issues",
    "send-and-next-thread",
    "send-now-shortcut-keycaps",
    "read-aloud",
    "connect-auto-add-account-hosts",
    "linked-environments",
    "thread-groups",
    "thread-popout-windows",
    "custom-desktop-frontend",
    "custom-desktop-frontend-palette",
    "mobile-prompt-suggestion-space",
    "mcp-sign-in-disable-server",
    "scheduled-task-gate-scripts",
    "pr-header-approve",
    "background-compaction",
    "labs-warning",
    "desktop-manual-update-notice",
    "mobile-usage-provider-filter",
    "bitbucket-data-center",
    "github-copilot-provider",
    "fold-background-updates",
  ]) {
    expect(isHidden(feature), feature).toBe(false);
  }
});

it("keeps a composer skill visible when its artifact type is not hidden", () => {
  expect(isComposerSkillVisible("bottega.new-app" as never)).toBe(true);
});
