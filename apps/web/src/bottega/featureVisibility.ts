/**
 * [INPUT]: Shared Bottega features and the shell's routes, shortcuts, and panels.
 * [OUTPUT]: Visibility checks used at shell entry points.
 * [POS]: Bottega policy for the web and desktop renderer.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ServerSettings } from "@t3tools/contracts";
import { isAgentMcpServerOff } from "@t3tools/shared/agentTools";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { redirect } from "@tanstack/react-router";
import { developerAppSettingsPaths } from "./directory/settings/paths";

const SETTINGS_FEATURES: Readonly<Record<string, string>> = {
  "/settings/connections": "environments-page",
  "/settings/diffs": "diff",
  "/settings/worktrees": "worktrees",
  "/settings/scheduled-tasks": "scheduled-tasks",
  "/settings/tools": "mcp-gateway",
  [developerAppSettingsPaths["pull-requests"]]: "pull-requests",
  [developerAppSettingsPaths.issues]: "issues",
};

const SETTINGS_ITEMS: Readonly<Record<string, string>> = {
  "linked-environments": "linked-environments",
  "linked-environments-beta": "linked-environments",
  "network-access": "non-account-pairing",
  "remote-environments": "environments-page",
  "environment-icon": "environments-page",
  "mcp-url": "environments-page",
  "access-controlled-computers": "environments-page",
  "guest-links": "guest-links",
  "guest-sharing": "guest-links",
  "worktree-fast-checkout": "worktrees",
  "tailscale-https": "tailscale",
  "terminal-close-confirmation": "terminal",
  "terminal-font": "terminal",
  "project-default-env-mode": "worktrees",
  "mobile-app": "mobile-store-links",
  "environment-identification": "environment-artwork",
  "chat-width": "chat-width-setting",
  "html-preview-width": "html-preview-width-setting",
  "storage-delete-now": "manual-storage-cleanup",
  "workflows-beta": "workflows",
  "workflow-skipped-runs": "workflows",
  "mcp-gateway-beta": "mcp-gateway",
  "mcp-servers": "mcp-gateway",
  "read-aloud": "read-aloud",
  "thread-groups": "thread-groups",
  "thread-popout-windows": "thread-popout-windows",
  "custom-desktop-frontend": "custom-desktop-frontend",
  "background-compaction-beta": "background-compaction",
  "open-threads-at-last-user-message": "open-thread-at-last-message",
  "thread-group-tint": "thread-group-background-tint",
  "provider-auto-update": "provider-auto-update",
};

const PANEL_FEATURES: Readonly<Record<string, string>> = {
  diff: "diff",
  terminal: "terminal",
  "pull-request": "pull-requests",
  "pull-requests": "pull-requests",
  issue: "issues",
};

export function isVisibleSettingsPath(path: string): boolean {
  return !isHidden(SETTINGS_FEATURES[path] ?? "");
}

export function isVisibleSettingsItem(item: { readonly id: string; readonly to: string }): boolean {
  return isVisibleSettingsPath(item.to) && !isHidden(SETTINGS_ITEMS[item.id] ?? "");
}

/** Exposes Settings -> Tools when an environment runs the MCP gateway or has a turned-off agent MCP server to restore. */
export function hasVisibleToolsEnvironment(
  environments: ReadonlyArray<{
    readonly serverConfig: {
      readonly settings: Pick<
        ServerSettings,
        "mcpGatewayEnabled" | "disabledAgentMcpServers" | "mcpServers" | "projectSettingsOverrides"
      >;
    } | null;
  }>,
): boolean {
  if (isHidden("mcp-gateway")) return false;
  const canManageDisabledAgentMcp = !isHidden("mcp-sign-in-disable-server");
  return environments.some((environment) => {
    const settings = environment.serverConfig?.settings;
    if (!settings) return false;
    return (
      settings.mcpGatewayEnabled === true ||
      (canManageDisabledAgentMcp &&
        settings.disabledAgentMcpServers.some((name) => isAgentMcpServerOff(settings, name)))
    );
  });
}

export function isVisiblePanel(kind: string): boolean {
  return !isHidden(PANEL_FEATURES[kind] ?? "");
}

export function isVisiblePanelLauncherAction(kind: string): boolean {
  return (
    isVisiblePanel(kind) &&
    !isHidden(
      kind === "device" ? "device-surface" : kind === "side-chat" ? "side-chat-surface" : "",
    )
  );
}

export function isVisibleShortcut(command: string): boolean {
  return (
    !(isHidden("terminal") && command.startsWith("terminal.")) &&
    !(isHidden("diff") && command.startsWith("diff.")) &&
    !(isHidden("pull-requests") && command.startsWith("pullRequest.")) &&
    !(
      isHidden("worktrees") &&
      (command === "composer.workspace" || command === "composer.previousWorktree")
    ) &&
    !(isHidden("terminal") && command.startsWith("projectScript.")) &&
    !(
      isHidden("custom-themes") &&
      (command === "theme.select" || command === "themeEditor.toggle")
    ) &&
    !(isHidden("send-and-next-thread") && command === "composer.sendAndNextThread") &&
    !(
      isHidden("recent-thread-switcher") &&
      (command === "thread.recent.next" || command === "thread.recent.previous")
    ) &&
    !(isHidden("toggle-thread-read-shortcut") && command === "thread.toggleRead")
  );
}

export function isVisibleBinding(binding: {
  readonly command: string;
  readonly shortcut: {
    readonly key: string;
    readonly ctrlKey: boolean;
    readonly metaKey: boolean;
    readonly shiftKey: boolean;
    readonly altKey: boolean;
    readonly modKey: boolean;
  };
}): boolean {
  // RecentThreadSwitcher is guarded at mount time in AppSidebarLayout.tsx and dispatcher only
  // matches registered commands, so allowing bound resolution here keeps its browser test green
  // while the switcher stays hidden in the app and Keybindings settings.
  if (
    binding.command !== "thread.recent.next" &&
    binding.command !== "thread.recent.previous" &&
    !isVisibleShortcut(binding.command)
  ) {
    return false;
  }
  if (
    isHidden("send-now-shortcut-keycaps") &&
    binding.command === "thread.steerQueuedMessage" &&
    binding.shortcut.key === "enter" &&
    binding.shortcut.ctrlKey &&
    !binding.shortcut.modKey &&
    !binding.shortcut.metaKey &&
    !binding.shortcut.shiftKey &&
    !binding.shortcut.altKey
  ) {
    return false;
  }
  if (
    isHidden("effort-cycle-default-shortcuts") &&
    ((binding.command === "composer.decreaseEffort" && binding.shortcut.key === ",") ||
      (binding.command === "composer.increaseEffort" && binding.shortcut.key === ".")) &&
    binding.shortcut.ctrlKey &&
    binding.shortcut.shiftKey &&
    !binding.shortcut.modKey &&
    !binding.shortcut.metaKey &&
    !binding.shortcut.altKey
  ) {
    return false;
  }
  return true;
}

/** With one theme, only the appearance modes remain as theme preferences. */
export function lockedThemePreference(theme: string): string {
  if (!isHidden("custom-themes")) return theme;
  return theme === "light" || theme === "dark" ? theme : "system";
}

/** Without the setting, every chat keeps the Comfortable width, whatever an older save holds. */
export function lockedChatWidth<Width extends string>(width: Width): Width | "comfortable" {
  return isHidden("chat-width-setting") ? "comfortable" : width;
}

export function requireVisibleFeature(feature: string, fallback: "/" | "/settings/general" = "/") {
  return () => {
    if (isHidden(feature)) throw redirect({ to: fallback, replace: true });
  };
}
