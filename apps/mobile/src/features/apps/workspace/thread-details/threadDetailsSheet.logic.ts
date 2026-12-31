/**
 * [INPUT]: Thread workspace labels, working directory, Git status/action flags, terminal actions, and discovered thread server actions.
 * [OUTPUT]: Pure workspace summaries, diff change selection, terminal/server action projection, and deferred-dismiss helpers.
 * [POS]: Pure projection and lifecycle logic behind the mobile native ThreadDetailsSheet.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { VcsStatusResult } from "@t3tools/contracts/git";

import type { AppBarMenuItem } from "../../../../components/ui/AppBar.types";
import type { ThreadMenuAction } from "../../../threads/ThreadGitControls";

const SYNTHETIC_NO_SCRIPTS_ACTION_ID = "script-none";

export interface ThreadDetailsWorkspaceSummary {
  readonly title: string;
  readonly subtitle: string | undefined;
}

export interface ThreadDetailsChangesSummary {
  readonly insertions: number;
  readonly deletions: number;
  readonly baseRef: string | null;
}

/** Formats a workspace path into a compact, single-line tail suited for mobile sheet rows. */
export function formatCompactWorkspacePath(cwd: string | null | undefined): string | null {
  const trimmed = cwd?.trim() ?? "";
  if (trimmed.length === 0) return null;

  const normalized = trimmed.replaceAll("\\", "/").replace(/\/+$/, "");
  if (normalized.length === 0) return "/";

  const homeMatch = /^\/(?:Users|home)\/[^/]+(?:\/(.*))?$/.exec(normalized);
  if (homeMatch) {
    const rest = homeMatch[1];
    if (!rest) return "~";
    const segments = rest.split("/").filter((segment) => segment.length > 0);
    if (segments.length <= 2) return `~/${segments.join("/")}`;
    return `~/…/${segments.slice(-2).join("/")}`;
  }

  const segments = normalized.split("/").filter((segment) => segment.length > 0);
  if (segments.length <= 2) return normalized;
  return segments.slice(-2).join("/");
}

/** Builds the Workspace row title and deduplicated project/path subtitle. */
export function resolveWorkspaceSummary(input: {
  readonly environmentLabel?: string | null | undefined;
  readonly projectLabel?: string | null | undefined;
  readonly cwd?: string | null | undefined;
  readonly hasThreadCwd: boolean;
  readonly fallbackLabel: string;
}): ThreadDetailsWorkspaceSummary | null {
  const env = input.environmentLabel?.trim() || null;
  const project = input.projectLabel?.trim() || null;
  const title = env ?? project ?? (input.hasThreadCwd ? input.fallbackLabel : null);
  if (title === null) return null;

  const compactPath = formatCompactWorkspacePath(input.cwd);
  const subtitleParts: string[] = [];

  if (env !== null && project !== null && project !== env) {
    subtitleParts.push(project);
  }
  if (compactPath !== null) {
    const normalizedPath = compactPath.replace(/^\/+/, "");
    const duplicatesShownLabel =
      normalizedPath === title || (project !== null && normalizedPath === project);
    if (!duplicatesShownLabel) {
      subtitleParts.push(compactPath);
    }
  }

  return {
    title,
    subtitle: subtitleParts.length > 0 ? subtitleParts.join(" · ") : undefined,
  };
}

/** Selects branch-vs-base diff stats when relevant, otherwise working-tree diff stats. */
export function resolveThreadDetailsChanges(
  status: VcsStatusResult | null,
): ThreadDetailsChangesSummary | null {
  if (!status?.isRepo) return null;
  const branchChanges = status.branchChanges;
  const workingTree = status.workingTree;
  const usesBranchChanges =
    branchChanges != null &&
    (branchChanges.insertions > 0 ||
      branchChanges.deletions > 0 ||
      (workingTree?.insertions === 0 && workingTree.deletions === 0));
  const selected = usesBranchChanges ? branchChanges : workingTree;
  if (!selected) return null;
  return {
    insertions: selected.insertions,
    deletions: selected.deletions,
    baseRef: usesBranchChanges ? (branchChanges.baseRef ?? null) : null,
  };
}

/**
 * Removes the synthetic disabled "No project scripts" placeholder when the project has no saved
 * scripts, while preserving any real saved script (even one whose id happens to be "none").
 */
export function filterSheetTerminalActions(
  actions: ReadonlyArray<ThreadMenuAction>,
  hasProjectScripts: boolean,
): ReadonlyArray<ThreadMenuAction> {
  return hasProjectScripts
    ? actions
    : actions.filter((action) => action.id !== SYNTHETIC_NO_SCRIPTS_ACTION_ID);
}

/**
 * Flattens `useThreadServersMenu`'s inline group into destructive rows for `ThreadDetailsSheet`.
 */
export function extractSheetServerActions(
  serversMenu: AppBarMenuItem | null | undefined,
): ReadonlyArray<ThreadMenuAction> {
  if (!serversMenu) return [];
  const items = "items" in serversMenu ? serversMenu.items : [serversMenu];
  const actions: ThreadMenuAction[] = [];
  for (const item of items) {
    if ("items" in item) {
      actions.push(...extractSheetServerActions(item));
    } else {
      actions.push({
        ...item,
        icon: "stop.fill",
        destructive: item.destructive ?? true,
      });
    }
  }
  return actions;
}

/**
 * In live threads, hide disabled quick Git actions (clean repos / read-only) because the user can
 * already read branch status and open Git controls in one tap. In drafts, keep the row when in a
 * repo because Git controls (GitOverview) is unavailable before the first message.
 */
export function shouldShowGitQuickActionRow(input: {
  readonly isRepo: boolean;
  readonly live: boolean;
  readonly quickActionDisabled: boolean;
}): boolean {
  if (!input.isRepo) return false;
  return input.live ? !input.quickActionDisabled : true;
}

/**
 * Coordinates closing a native FormSheet before running an action that presents another sheet or
 * route, guarding against double taps and duplicate native dismiss callbacks.
 */
export function createSheetDismissCoordinator() {
  let closing = false;
  let settled = false;
  let pendingAction: (() => void) | null = null;

  return {
    schedule(action: () => void, beginDismiss: () => void): boolean {
      if (closing || settled) return false;
      closing = true;
      pendingAction = action;
      beginDismiss();
      return true;
    },
    settle(onClose: () => void): void {
      if (settled) return;
      settled = true;
      const action = pendingAction;
      pendingAction = null;
      onClose();
      action?.();
    },
  };
}
