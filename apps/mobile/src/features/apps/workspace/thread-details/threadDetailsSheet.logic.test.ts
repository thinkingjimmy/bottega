/**
 * [INPUT]: Synthetic workspace metadata, VCS status snapshots, terminal/server actions, and sheet dismiss callbacks.
 * [OUTPUT]: Unit tests for ThreadDetailsSheet path compaction, diff selection, terminal/server projection, and dismiss coordination.
 * [POS]: Covers pure projection and lifecycle helpers in threadDetailsSheet.logic.ts without mounting native views.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { VcsStatusResult } from "@t3tools/contracts/git";
import { describe, expect, it, vi } from "vite-plus/test";

import type { AppBarMenuItem } from "../../../../components/ui/AppBar.types";
import type { ThreadMenuAction } from "../../../threads/ThreadGitControls";
import {
  createSheetDismissCoordinator,
  extractSheetServerActions,
  filterSheetTerminalActions,
  formatCompactWorkspacePath,
  resolveThreadDetailsChanges,
  resolveWorkspaceSummary,
  shouldShowGitQuickActionRow,
} from "./threadDetailsSheet.logic";

function makeVcsStatus(overrides: Partial<VcsStatusResult> = {}): VcsStatusResult {
  return {
    isRepo: true,
    refName: "feat/mobile-thread-details-sheet",
    isDefaultRef: false,
    hasPrimaryRemote: true,
    hasWorkingTreeChanges: false,
    aheadCount: 0,
    behindCount: 0,
    workingTree: { files: [], insertions: 0, deletions: 0 },
    branchChanges: { baseRef: "origin/main", insertions: 0, deletions: 0 },
    pr: null,
    ...overrides,
  } as VcsStatusResult;
}

describe("threadDetailsSheet.logic", () => {
  it("compacts home, deep, non-home, and Windows workspace paths", () => {
    expect(formatCompactWorkspacePath(null)).toBeNull();
    expect(formatCompactWorkspacePath("   ")).toBeNull();
    expect(formatCompactWorkspacePath("/")).toBe("/");
    expect(formatCompactWorkspacePath("/Users/alice")).toBe("~");
    expect(formatCompactWorkspacePath("/Users/alice/Projects/bottega/")).toBe("~/Projects/bottega");
    expect(formatCompactWorkspacePath("/Users/alice/Documents/GitHub/Projects/bottega")).toBe(
      "~/…/Projects/bottega",
    );
    expect(formatCompactWorkspacePath("/mnt/work/Projects/bottega")).toBe("Projects/bottega");
    expect(formatCompactWorkspacePath("/tmp/demo")).toBe("/tmp/demo");
    expect(formatCompactWorkspacePath("C:\\Users\\alice\\Projects\\bottega")).toBe(
      "Projects/bottega",
    );
  });

  it("builds workspace summaries without duplicating environment, project, or path labels", () => {
    expect(
      resolveWorkspaceSummary({
        environmentLabel: "Mac mini",
        projectLabel: "bottega",
        cwd: "/mnt/work/Projects/bottega",
        hasThreadCwd: true,
        fallbackLabel: "Workspace",
      }),
    ).toEqual({
      title: "Mac mini",
      subtitle: "bottega · Projects/bottega",
    });

    expect(
      resolveWorkspaceSummary({
        environmentLabel: "Mac mini",
        projectLabel: "bottega",
        cwd: "/bottega",
        hasThreadCwd: true,
        fallbackLabel: "Workspace",
      }),
    ).toEqual({
      title: "Mac mini",
      subtitle: "bottega",
    });

    expect(
      resolveWorkspaceSummary({
        environmentLabel: null,
        projectLabel: "bottega",
        cwd: "/mnt/work/Projects/bottega",
        hasThreadCwd: true,
        fallbackLabel: "Workspace",
      }),
    ).toEqual({
      title: "bottega",
      subtitle: "Projects/bottega",
    });

    expect(
      resolveWorkspaceSummary({
        environmentLabel: null,
        projectLabel: null,
        cwd: "/tmp/scratch",
        hasThreadCwd: true,
        fallbackLabel: "Workspace",
      }),
    ).toEqual({
      title: "Workspace",
      subtitle: "/tmp/scratch",
    });

    expect(
      resolveWorkspaceSummary({
        environmentLabel: null,
        projectLabel: null,
        cwd: null,
        hasThreadCwd: false,
        fallbackLabel: "Workspace",
      }),
    ).toBeNull();
  });

  it("selects branch vs working-tree diff counts accurately", () => {
    expect(resolveThreadDetailsChanges(null)).toBeNull();
    expect(resolveThreadDetailsChanges(makeVcsStatus({ isRepo: false }))).toBeNull();

    expect(resolveThreadDetailsChanges(makeVcsStatus())).toEqual({
      insertions: 0,
      deletions: 0,
      baseRef: "origin/main",
    });

    expect(
      resolveThreadDetailsChanges(
        makeVcsStatus({
          hasWorkingTreeChanges: true,
          workingTree: { files: [], insertions: 14, deletions: 3 },
          branchChanges: { baseRef: "origin/main", insertions: 0, deletions: 0 },
        }),
      ),
    ).toEqual({
      insertions: 14,
      deletions: 3,
      baseRef: null,
    });

    expect(
      resolveThreadDetailsChanges(
        makeVcsStatus({
          hasWorkingTreeChanges: true,
          workingTree: { files: [], insertions: 14, deletions: 3 },
          branchChanges: { baseRef: "origin/main", insertions: 48, deletions: 12 },
        }),
      ),
    ).toEqual({
      insertions: 48,
      deletions: 12,
      baseRef: "origin/main",
    });
  });

  it("strips the synthetic no-project-scripts placeholder without dropping a saved script named none", () => {
    const newTerminal: ThreadMenuAction = {
      id: "terminal-new",
      title: "Open new terminal",
      icon: "plus",
      onPress: () => {},
    };
    const noScripts: ThreadMenuAction = {
      id: "script-none",
      title: "No project scripts",
      icon: "play",
      disabled: true,
      onPress: () => {},
    };
    const savedNoneScript: ThreadMenuAction = {
      id: "script-none",
      title: "None",
      icon: "play",
      subtitle: "vp run none",
      onPress: () => {},
    };
    const devScript: ThreadMenuAction = {
      id: "script-dev",
      title: "Dev",
      icon: "play",
      subtitle: "vp run dev",
      onPress: () => {},
    };

    expect(filterSheetTerminalActions([noScripts, newTerminal], false)).toEqual([newTerminal]);
    expect(filterSheetTerminalActions([savedNoneScript, newTerminal], true)).toEqual([
      savedNoneScript,
      newTerminal,
    ]);
    expect(filterSheetTerminalActions([devScript, newTerminal], true)).toEqual([
      devScript,
      newTerminal,
    ]);
  });

  it("extracts destructive stop-server actions from useThreadServersMenu groups", () => {
    expect(extractSheetServerActions(null)).toEqual([]);
    expect(extractSheetServerActions(undefined)).toEqual([]);

    const onStopVite = vi.fn();
    const onStopApi = vi.fn();
    const serversMenu: AppBarMenuItem = {
      id: "thread-servers",
      inline: true,
      items: [
        {
          id: "stop-server-123:5173",
          title: "Stop localhost:5173",
          subtitle: "node",
          icon: "stop.fill",
          destructive: true,
          disabled: false,
          onPress: onStopVite,
        },
        {
          id: "stop-server-456:8080",
          title: "Stop localhost:8080",
          icon: "stop.fill",
          destructive: true,
          disabled: true,
          onPress: onStopApi,
        },
      ],
    };

    const rows = extractSheetServerActions(serversMenu);
    expect(rows).toEqual([
      {
        id: "stop-server-123:5173",
        title: "Stop localhost:5173",
        subtitle: "node",
        icon: "stop.fill",
        destructive: true,
        disabled: false,
        onPress: onStopVite,
      },
      {
        id: "stop-server-456:8080",
        title: "Stop localhost:8080",
        icon: "stop.fill",
        destructive: true,
        disabled: true,
        onPress: onStopApi,
      },
    ]);

    rows[0]?.onPress();
    expect(onStopVite).toHaveBeenCalledTimes(1);
    expect(onStopApi).not.toHaveBeenCalled();
  });

  it("hides disabled Git quick actions only in live threads while preserving draft visibility", () => {
    expect(
      shouldShowGitQuickActionRow({ isRepo: false, live: true, quickActionDisabled: false }),
    ).toBe(false);
    expect(
      shouldShowGitQuickActionRow({ isRepo: true, live: true, quickActionDisabled: true }),
    ).toBe(false);
    expect(
      shouldShowGitQuickActionRow({ isRepo: true, live: true, quickActionDisabled: false }),
    ).toBe(true);
    expect(
      shouldShowGitQuickActionRow({ isRepo: true, live: false, quickActionDisabled: true }),
    ).toBe(true);
  });

  it("defers follow-up actions until native sheet dismissal settles and ignores duplicate taps or dismiss events", () => {
    const events: string[] = [];
    const coordinator = createSheetDismissCoordinator();
    const onClose = () => events.push("close");
    const beginDismiss = vi.fn(() => events.push("beginDismiss"));
    const firstAction = vi.fn(() => events.push("firstAction"));
    const secondAction = vi.fn(() => events.push("secondAction"));

    expect(coordinator.schedule(firstAction, beginDismiss)).toBe(true);
    expect(coordinator.schedule(secondAction, beginDismiss)).toBe(false);
    expect(events).toEqual(["beginDismiss"]);

    coordinator.settle(onClose);
    coordinator.settle(onClose);
    expect(events).toEqual(["beginDismiss", "close", "firstAction"]);
    expect(secondAction).not.toHaveBeenCalled();

    const passiveClose = vi.fn();
    const passiveCoordinator = createSheetDismissCoordinator();
    passiveCoordinator.settle(passiveClose);
    passiveCoordinator.settle(passiveClose);
    expect(passiveClose).toHaveBeenCalledTimes(1);
  });
});
