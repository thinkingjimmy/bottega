/**
 * [INPUT]: MultiColumnTopShelf, MultiColumnGroupHeaderPill, MultiColumnGroupStatusChips, and real customSnoozeDialogStore / uiStateStore.
 * [OUTPUT]: Browser tests for shelf overflow, group management, single and aggregate status chips, and thread actions.
 * [POS]: Browser coverage for group-mode TopShelf components in apps/web/src/bottega/panel.
 * [PROTOCOL]: Update this header when making changes.
 */

import "~/index.css";

import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import type { ThreadGroupDestination } from "@t3tools/client-runtime/state/thread-groups";
import { EnvironmentId, ProjectId, RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ThreadGroup } from "@t3tools/contracts/orchestrationV2";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { useClosedViewStore } from "~/closedViewStore";
import { finishCustomSnooze, useCustomSnoozeRequest } from "~/components/customSnoozeDialogStore";
import { useUiStateStore } from "~/uiStateStore";
import { render } from "../../../test/render";

import { MultiColumnClosedMenu } from "./MultiColumnClosedMenu";
import { useMultiColumnClosedTerminalStore } from "./multiColumnClosed.logic";
import {
  EMPTY_MULTI_COLUMN_DECK,
  type MultiColumnCard,
  type MultiColumnDeck,
} from "./multiColumnDeck.logic";
import { MultiColumnGroupStatusChips } from "./MultiColumnGroupStatusChips";
import type { MultiColumnGroupContext } from "./multiColumnGroupTypes";
import { MultiColumnTopShelf } from "./MultiColumnTopShelf";

const ENV_LOCAL = EnvironmentId.make("env-local");
const ENV_REMOTE = EnvironmentId.make("env-remote");
const PROJECT_A = ProjectId.make("project-a");
const PROJECT_B = ProjectId.make("project-b");
const PROVIDER_ID = ProviderInstanceId.make("provider-1");

const TEST_GROUP: ThreadGroup = {
  id: "group-1",
  name: "Checkout Redesign",
  icon: { kind: "emoji", emoji: "🚀" },
};

function setup() {
  finishCustomSnooze(null);
  useUiStateStore.setState({ threadLastVisitedAtById: {} });
}

function makeThread(
  id: string,
  overrides: Partial<EnvironmentThreadShell> = {},
): EnvironmentThreadShell {
  return {
    environmentId: ENV_LOCAL,
    id: ThreadId.make(id),
    projectId: PROJECT_A,
    title: `Thread ${id}`,
    providerInstanceId: PROVIDER_ID,
    modelSelection: { instanceId: PROVIDER_ID, model: "gpt-5" },
    runtimeMode: "full-access",
    interactionMode: "default",
    branch: "main",
    worktreePath: null,
    lineage: { parentThreadId: null, sideChat: false },
    forkedFrom: null,
    linkOrigin: null,
    delegatedFrom: null,
    handoff: null,
    workflowRun: null,
    activeProviderThreadId: null,
    latestRun: null,
    runtime: null,
    latestUserMessageAt: null,
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    pendingSubagentRequest: null,
    pendingGuestMessageCount: 0,
    hasActionableProposedPlan: false,
    pendingBackgroundTasks: [],
    providerInstanceHistory: [PROVIDER_ID],
    goal: null,
    itemCount: 1,
    visibleItemCount: 1,
    createdAt: "2026-12-20T00:00:00.000Z",
    updatedAt: "2026-12-20T01:00:00.000Z",
    archivedAt: null,
    settledOverride: null,
    settledAt: null,
    unsettledAt: null,
    snoozedUntil: null,
    snoozedAt: null,
    pinnedAt: null,
    pinOrderKey: null,
    activeOrderKey: null,
    pullRequests: [],
    lastVisitedAt: "2026-12-20T00:30:00.000Z",
    deletedAt: null,
    source: { pendingRuntimeRequest: null },
    ...overrides,
  } as unknown as EnvironmentThreadShell;
}

function makeRuntime(
  status: NonNullable<EnvironmentThreadShell["runtime"]>["status"],
): NonNullable<EnvironmentThreadShell["runtime"]> {
  return {
    status,
    activeRunId: RunId.make("run-1"),
    providerInstanceId: PROVIDER_ID,
    providerName: "codex",
    lastError: null,
    updatedAt: "2026-12-20T02:00:00.000Z",
  };
}

function makeGroupContext(
  overrides: Partial<MultiColumnGroupContext> = {},
): MultiColumnGroupContext {
  const focusedThread = makeThread("t-main", { title: "Design review" });
  return {
    group: TEST_GROUP,
    members: [focusedThread],
    visibleThreadKeys: new Set([scopedThreadKey(scopeThreadRef(ENV_LOCAL, focusedThread.id))]),
    closedMemberKeys: [],
    focusedThreadRef: scopeThreadRef(ENV_LOCAL, focusedThread.id),
    canEdit: true,
    canPin: true,
    canSettle: true,
    isPinned: false,
    isSettled: false,
    isSnoozed: false,
    timestampFormat: "24-hour",
    snoozeNow: "2026-12-21T08:00:00.000Z",
    checkoutTargets: [],
    newThreadDestinations: () =>
      [
        {
          projectRef: { environmentId: ENV_LOCAL, projectId: PROJECT_A },
          projectLabel: "Bottega Web",
          environmentLabel: "Local",
        },
        {
          projectRef: { environmentId: ENV_REMOTE, projectId: PROJECT_B },
          projectLabel: "API Server",
          environmentLabel: "Cloud VM",
        },
      ] satisfies readonly ThreadGroupDestination[],
    onNewThread: vi.fn(),
    onPinGroup: vi.fn(),
    onSettleGroup: vi.fn(),
    onSnoozeGroup: vi.fn(),
    onWakeGroup: vi.fn(),
    onEditGroup: vi.fn(),
    onOpenGroupThread: vi.fn(),
    onCloseGroupThread: vi.fn(),
    onSettleGroupThread: vi.fn(),
    onReopenGroupThread: vi.fn(),
    onRemoveGroupThread: vi.fn(),
    onAddFilesForThread: vi.fn(),
    onAddDiffForThread: vi.fn(),
    onAddTerminalForThread: vi.fn(),
    ...overrides,
  };
}

function makeDeckWithMinimized(cards: readonly MultiColumnCard[]): MultiColumnDeck {
  return {
    ...EMPTY_MULTI_COLUMN_DECK,
    minimizedCards: cards,
    allMinimizedCards: cards,
    allCards: cards,
    retainedCount: cards.length,
    shelfActive: true,
  };
}

describe("MultiColumnTopShelf group mode", () => {
  it("renders two-zone shelf, filters minimized group threads out of right dock, and wires group pill menu actions", async () => {
    setup();
    const focusedThread = makeThread("t-main", { title: "Design review" });
    const memberThread = makeThread("t-member", { title: "Backend migration" });
    const onNewThread = vi.fn();
    const onPinGroup = vi.fn();
    const onSettleGroup = vi.fn();
    const onSnoozeGroup = vi.fn();
    const onWakeGroup = vi.fn();
    const onEditGroup = vi.fn();

    const groupContext = makeGroupContext({
      members: [focusedThread, memberThread],
      visibleThreadKeys: new Set([scopedThreadKey(scopeThreadRef(ENV_LOCAL, focusedThread.id))]),
      onNewThread,
      onPinGroup,
      onSettleGroup,
      onSnoozeGroup,
      onWakeGroup,
      onEditGroup,
    });

    const minimizedMemberCard: MultiColumnCard = {
      id: `thread:${memberThread.id}`,
      category: "chat",
      surface: { id: `thread:${memberThread.id}`, kind: "thread", threadId: memberThread.id },
      surfaces: [{ id: `thread:${memberThread.id}`, kind: "thread", threadId: memberThread.id }],
      surfaceIds: [`thread:${memberThread.id}`],
      container: false,
    };
    const minimizedBrowserCard: MultiColumnCard = {
      id: "browser:tab-1",
      category: "browser",
      surface: { id: "browser:tab-1", kind: "preview", resourceId: "tab-1" },
      surfaces: [{ id: "browser:tab-1", kind: "preview", resourceId: "tab-1" }],
      surfaceIds: ["browser:tab-1"],
      container: false,
    };
    const onRestoreCard = vi.fn();
    const onCloseCard = vi.fn();
    const renderShelf = (
      ctx: MultiColumnGroupContext | undefined,
      width = 960,
      cards = [minimizedMemberCard, minimizedBrowserCard],
      onRestoreThread?: () => void,
      previewSessions: Record<string, never> | Record<string, unknown> = {},
    ) => (
      <div className="h-11" style={{ width }}>
        <MultiColumnTopShelf
          threadRef={scopeThreadRef(ENV_LOCAL, focusedThread.id)}
          deck={makeDeckWithMinimized(cards)}
          threadTitle="Design review"
          onRestoreThread={onRestoreThread}
          previewSessions={previewSessions as never}
          desktopByTabId={{}}
          terminalLabelsById={new Map()}
          onRestoreCard={onRestoreCard}
          onCloseCard={onCloseCard}
          groupContext={ctx}
        />
      </div>
    );

    await using screen = await render(renderShelf(groupContext));

    // Left zone shows group pill + off-canvas member chip; right dock excludes minimized member thread card.
    await expect.element(screen.getByText("Checkout Redesign")).toBeVisible();
    expect(document.querySelector('[data-multi-column-group-chip="other"]')).not.toBeNull();
    expect(
      document.querySelector(`[data-multi-column-minimized-chip="thread:${memberThread.id}"]`),
    ).toBeNull();
    const browserChip = document.querySelector<HTMLElement>(
      '[data-multi-column-minimized-chip="browser:tab-1"]',
    );
    expect(browserChip).not.toBeNull();

    // Right-clicking a minimized tool chip opens its context menu with Restore and Close.
    browserChip!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    await expect
      .element(page.getByRole("menuitem", { name: "Restore", exact: true }))
      .toBeVisible();
    await userEvent.click(page.getByRole("menuitem", { name: "Close", exact: true }));
    expect(onCloseCard).toHaveBeenCalledWith(minimizedBrowserCard);

    // Open group management menu -> New thread submenu -> pick second destination.
    const pillButton = screen.getByRole("button", { name: "Group actions for Checkout Redesign" });
    await userEvent.click(pillButton);
    await userEvent.hover(page.getByRole("menuitem", { name: "New thread in group" }));
    await expect.element(page.getByRole("menuitem", { name: /API Server/ })).toBeVisible();
    await userEvent.click(page.getByRole("menuitem", { name: /API Server/ }));
    expect(onNewThread).toHaveBeenCalledWith({ environmentId: ENV_REMOTE, projectId: PROJECT_B });

    // Pin group
    await userEvent.click(pillButton);
    await userEvent.click(page.getByRole("menuitem", { name: "Pin group" }));
    expect(onPinGroup).toHaveBeenCalledTimes(1);

    // Settle group
    await userEvent.click(pillButton);
    await userEvent.click(page.getByRole("menuitem", { name: "Settle group" }));
    expect(onSettleGroup).toHaveBeenCalledTimes(1);

    // Custom snooze driven through the real customSnoozeDialogStore.
    await userEvent.click(pillButton);
    await userEvent.hover(page.getByRole("menuitem", { name: "Snooze group" }));
    await expect.element(page.getByRole("menuitem", { name: "Custom…" })).toBeVisible();
    await userEvent.click(page.getByRole("menuitem", { name: "Custom…" }));
    await vi.waitFor(() => {
      expect(useCustomSnoozeRequest.getState().request).not.toBeNull();
    });
    finishCustomSnooze({ snoozedUntil: "2026-12-25T09:00:00.000Z" });
    await vi.waitFor(() => {
      expect(onSnoozeGroup).toHaveBeenCalledWith({ snoozedUntil: "2026-12-25T09:00:00.000Z" });
    });

    // Rename & dissolve
    await userEvent.click(pillButton);
    await userEvent.click(page.getByRole("menuitem", { name: /Rename group|Edit group/ }));
    expect(onEditGroup).toHaveBeenCalledWith("rename");

    await userEvent.click(pillButton);
    await userEvent.click(page.getByRole("menuitem", { name: "Ungroup threads" }));
    expect(onEditGroup).toHaveBeenCalledWith("dissolve");

    // Pinned + Settled + Snoozed labels
    await screen.rerender(
      renderShelf({
        ...groupContext,
        isPinned: true,
        isSettled: true,
        isSnoozed: true,
      }),
    );
    await userEvent.click(pillButton);
    await expect.element(page.getByRole("menuitem", { name: "Unpin group" })).toBeVisible();
    await expect.element(page.getByRole("menuitem", { name: "Reopen group" })).toBeVisible();
    await userEvent.click(page.getByRole("menuitem", { name: "Wake group" }));
    expect(onWakeGroup).toHaveBeenCalledTimes(1);

    // Three long single-bucket thread chips in a crowded group shelf shrink instead of overflowing past the dock.
    const crowdedAttention = makeThread("t-crowd-1", {
      title: "Approve production database migration rollout",
      hasPendingApprovals: true,
    });
    const crowdedWorking = makeThread("t-crowd-2", {
      title: "Streaming verification across browser suites",
      runtime: makeRuntime("running"),
    });
    const crowdedOther = makeThread("t-crowd-3", {
      title: "Refactor multi-column top shelf layout tokens",
    });
    await screen.rerender(
      renderShelf(
        {
          ...groupContext,
          members: [focusedThread, crowdedAttention, crowdedWorking, crowdedOther],
        },
        480,
      ),
    );
    const groupShelf = document.querySelector<HTMLElement>("[data-multi-column-top-shelf]")!;
    const groupLeft = document.querySelector<HTMLElement>("[data-multi-column-group-shelf-left]")!;
    const groupAddSpacer = document.querySelector<HTMLElement>("[data-multi-column-add-spacer]")!;
    expect(groupLeft.getBoundingClientRect().right).toBeLessThanOrEqual(
      groupAddSpacer.getBoundingClientRect().left + 1,
    );
    expect(groupShelf.scrollWidth).toBeLessThanOrEqual(groupShelf.clientWidth + 1);

    // Minimized main conversation chip in single-thread mode exposes the same read-only glass preview.
    const onRestoreMain = vi.fn();
    await screen.rerender(renderShelf(undefined, 640, [minimizedBrowserCard], onRestoreMain));
    const restoreMainButton = screen.getByRole("button", { name: "Restore Design review" });
    await userEvent.hover(restoreMainButton);
    await vi.waitFor(() => {
      const preview = document.querySelector('[data-multi-column-shelf-preview="thread"]');
      expect(preview).not.toBeNull();
      expect(preview?.textContent).toContain("Design review");
      expect(preview?.querySelectorAll("button").length).toBe(0);
    });
    await userEvent.click(restoreMainButton);
    expect(onRestoreMain).toHaveBeenCalledTimes(1);

    // Minimizing a new card into a crowded shelf should bring its restore button into view.
    await screen.rerender(renderShelf(undefined, 360, [minimizedMemberCard]));
    await screen.rerender(renderShelf(undefined, 360));
    expect(document.querySelector("[data-multi-column-group-header-pill]")).toBeNull();
    await expect.element(screen.getByText("Design review")).toBeVisible();
    const dock = document.querySelector<HTMLElement>("[data-multi-column-minimized-dock]")!;
    const last = dock.querySelector('[data-multi-column-minimized-chip="browser:tab-1"]')!;
    expect(dock.scrollWidth).toBeGreaterThan(dock.clientWidth);
    // Scroll positions round to whole pixels, while layout can use fractional widths.
    expect(last.getBoundingClientRect().right).toBeLessThanOrEqual(
      dock.getBoundingClientRect().right + 1,
    );
    // The oldest card stays reachable by scrolling back, and title/preview updates on existing
    // chips do not force a user-scrolled shelf back to the last minimized card.
    const first = dock.querySelector(
      `[data-multi-column-minimized-chip="thread:${memberThread.id}"]`,
    )!;
    first.scrollIntoView({ inline: "start" });
    expect(first.getBoundingClientRect().left).toBeGreaterThanOrEqual(
      dock.getBoundingClientRect().left - 1,
    );
    await screen.rerender(
      renderShelf(undefined, 360, [minimizedMemberCard, minimizedBrowserCard], undefined, {
        "tab-1": {
          tabId: "tab-1",
          mode: "web",
          navStatus: {
            kind: "ready",
            url: "https://example.com/updated",
            title: "Updated preview",
            faviconUrl: null,
          },
          viewport: { width: 1280, height: 800, deviceScaleFactor: 1 },
          loading: false,
          canGoBack: false,
          canGoForward: false,
          recording: { state: "idle" },
          owner: null,
        },
      }),
    );
    expect(last.textContent).toContain("example.com");
    expect(first.getBoundingClientRect().left).toBeGreaterThanOrEqual(
      dock.getBoundingClientRect().left - 1,
    );
  });

  it("renders purified active status chips, routes hover X to close, and exposes settled and closed cards in MultiColumnClosedMenu", async () => {
    setup();
    useClosedViewStore.setState({ entries: [] });
    useMultiColumnClosedTerminalStore.setState({ terminals: [] });

    const visibleMember = makeThread("t-main", { title: "Design review" });
    const approvalThread = makeThread("t-approval", {
      title: "Approve schema",
      hasPendingApprovals: true,
    });
    const workingA = makeThread("t-work-a", {
      title: "Build server",
      runtime: makeRuntime("running"),
    });
    const workingB = makeThread("t-work-b", {
      title: "Prepare sandbox",
      runtime: makeRuntime("preparing"),
    });
    const otherActive = makeThread("t-other-active", { title: "Release checklist" });
    const closedIdle = makeThread("t-closed-idle", { title: "Archived notes" });
    const otherSettled = makeThread("t-other-settled", {
      title: "Initial RFC",
      settledOverride: "settled",
      settledAt: "2026-12-20T04:00:00.000Z",
    });

    const onOpenGroupThread = vi.fn();
    const onCloseGroupThread = vi.fn();
    const onSettleGroupThread = vi.fn();
    const onReopenGroupThread = vi.fn();
    const onRemoveGroupThread = vi.fn();

    const closedKey = scopedThreadKey(scopeThreadRef(ENV_LOCAL, closedIdle.id));
    const groupContext = makeGroupContext({
      members: [
        visibleMember,
        otherSettled,
        workingB,
        otherActive,
        closedIdle,
        approvalThread,
        workingA,
      ],
      visibleThreadKeys: new Set([scopedThreadKey(scopeThreadRef(ENV_LOCAL, visibleMember.id))]),
      closedMemberKeys: [closedKey],
      onOpenGroupThread,
      onCloseGroupThread,
      onSettleGroupThread,
      onReopenGroupThread,
      onRemoveGroupThread,
    });

    await using screen = await render(<MultiColumnGroupStatusChips groupContext={groupContext} />);

    // Verify strict 3-bucket order: settled and closed-idle threads stay out of the top shelf,
    // so the other bucket has only the 1 active off-canvas thread (single mode).
    const chips = [...document.querySelectorAll<HTMLElement>("[data-multi-column-group-chip]")];
    expect(
      chips.map((el) => [el.dataset.multiColumnGroupChip, el.dataset.multiColumnGroupChipMode]),
    ).toEqual([
      ["attention", "single"],
      ["working", "aggregate"],
      ["other", "single"],
    ]);

    // Hovering a single thread chip opens a pure read-only preview popup with no action buttons.
    const approvalButton = screen.getByRole("button", { name: "Approve schema" });
    await userEvent.hover(approvalButton);
    await vi.waitFor(() => {
      const preview = document.querySelector('[data-multi-column-shelf-preview="thread"]');
      expect(preview).not.toBeNull();
      expect(preview?.textContent).toContain("Approve schema");
      expect(preview?.querySelectorAll("button").length).toBe(0);
    });

    // Single attention chip opens directly in 1 click, suppresses no-op Close (must stay surfaced),
    // and exposes Open / Settle / Remove from group on right-click.
    await userEvent.click(approvalButton);
    expect(onOpenGroupThread).toHaveBeenCalledWith(approvalThread);
    expect(document.querySelector('button[aria-label="Close Approve schema"]')).toBeNull();

    const approvalChip = document.querySelector<HTMLElement>(
      '[data-multi-column-group-chip="attention"]',
    )!;
    approvalChip.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    await expect.element(page.getByRole("menuitem", { name: "Open", exact: true })).toBeVisible();
    await userEvent.click(page.getByRole("menuitem", { name: "Settle", exact: true }));
    expect(onSettleGroupThread).toHaveBeenCalledWith(approvalThread);

    approvalChip.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    await userEvent.click(page.getByRole("menuitem", { name: "Remove from group", exact: true }));
    expect(onRemoveGroupThread).toHaveBeenCalledWith(approvalThread);

    // Replacing a single bucket's member while its context menu is open closes the stale menu.
    approvalChip.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    await expect
      .element(page.getByRole("menuitem", { name: "Remove from group", exact: true }))
      .toBeVisible();
    const replacementApproval = makeThread("t-approval-2", {
      title: "Approve deploy",
      hasPendingApprovals: true,
    });
    await screen.rerender(
      <MultiColumnGroupStatusChips
        groupContext={{
          ...groupContext,
          members: [
            visibleMember,
            otherSettled,
            workingB,
            otherActive,
            closedIdle,
            replacementApproval,
            workingA,
          ],
        }}
      />,
    );
    await vi.waitFor(() => {
      expect(document.querySelector('[data-slot="menu-popup"]')).toBeNull();
    });
    await screen.rerender(<MultiColumnGroupStatusChips groupContext={groupContext} />);

    // Aggregate working chip opens popover without a no-op Close button on running rows.
    await userEvent.click(screen.getByRole("button", { name: "Working (2)" }));
    await expect.element(page.getByText("Build server")).toBeVisible();
    await expect.element(page.getByText("Prepare sandbox")).toBeVisible();
    expect(document.querySelector('button[aria-label="Close Build server"]')).toBeNull();
    await userEvent.keyboard("{Escape}");

    // Single idle `other` chip opens directly and exposes quick Close (×) via its left-slot swap.
    await userEvent.click(screen.getByRole("button", { name: "Release checklist" }));
    expect(onOpenGroupThread).toHaveBeenCalledWith(otherActive);
    await userEvent.click(screen.getByRole("button", { name: "Close Release checklist" }));
    expect(onCloseGroupThread).toHaveBeenCalledWith(otherActive);

    // Closed & settled threads plus closed non-thread tools live in MultiColumnClosedMenu.
    const mainRef = scopeThreadRef(ENV_LOCAL, visibleMember.id);
    useClosedViewStore.getState().remember({
      kind: "panel-tab",
      threadRef: mainRef,
      surface: { id: "files", kind: "files" },
    });
    await screen.rerender(
      <MultiColumnClosedMenu
        threadRef={mainRef}
        groupContext={groupContext}
        previewSessions={{}}
      />,
    );

    const closedTrigger = document.querySelector<HTMLButtonElement>(
      "[data-multi-column-closed-trigger]",
    )!;
    expect(closedTrigger).not.toBeNull();
    expect(closedTrigger.textContent).toContain("3");
    await userEvent.click(closedTrigger);

    const closedPopover = document.querySelector("[data-multi-column-closed-popover]");
    expect(closedPopover).not.toBeNull();
    const closedSections = [
      ...closedPopover!.querySelectorAll<HTMLElement>("[data-multi-column-closed-section]"),
    ].map((node) => node.dataset.multiColumnClosedSection);
    expect(closedSections).toEqual(["threads", "settled", "tools"]);

    // Clicking a closed thread opens it back onto the canvas.
    await userEvent.click(page.getByRole("button", { name: /Archived notes/i }));
    expect(onOpenGroupThread).toHaveBeenCalledWith(closedIdle);

    // Reopen popover and click unsettle/reopen on the settled thread.
    await userEvent.click(closedTrigger);
    await userEvent.click(page.getByRole("button", { name: "Reopen Initial RFC" }));
    expect(onReopenGroupThread).toHaveBeenCalledWith(otherSettled);
  });
});
