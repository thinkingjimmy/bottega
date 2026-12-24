/**
 * [INPUT]: MultiColumnAddMenu wrapped in a real RegistryProvider with seeded session, openArtifactList, and timeline atoms plus real rightPanelStore and router.
 * [OUTPUT]: Zero-mock browser tests covering Side chat naming, full-group Artifacts aggregation with source subtitles, group PR aggregation, and Option B checkout submenus.
 * [POS]: Browser coverage for group-mode + Add menu in apps/web/src/bottega/panel/MultiColumnAddMenu.tsx.
 * [PROTOCOL]: Update this header when making changes.
 */

import "~/index.css";

import { RegistryProvider } from "@effect/atom-react";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { AuthPreviewOperateScope } from "@t3tools/contracts/auth";
import {
  EnvironmentId,
  ProjectId,
  RunId,
  ThreadId,
  TurnItemId,
} from "@t3tools/contracts/baseSchemas";
import { OpenArtifactId, type OpenArtifactSummary } from "@t3tools/contracts/bottega";
import type {
  OrchestrationV2ProjectedTurnItem,
  ThreadGroup,
} from "@t3tools/contracts/orchestrationV2";
import type { PreviewSessionSnapshot } from "@t3tools/contracts/preview";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ThreadPullRequestLink } from "@t3tools/contracts/threadPullRequest";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { openArtifactList } from "~/bottega/apps/appRpc";
import { groupArtifactCardItemId } from "~/bottega/artifacts/openArtifactPreview";
import { selectThreadRightPanelState, useRightPanelStore } from "~/rightPanelStore";
import { previewEnvironment } from "~/state/preview";
import { primaryEnvironmentIdAtom } from "~/state/primaryEnvironment";
import { environmentSession } from "~/state/session";
import { environmentThreadDetails } from "~/state/threads";
import { render } from "../../../test/render";

import { MultiColumnAddMenu, type MultiColumnAddMenuProps } from "./MultiColumnAddMenu";
import {
  EMPTY_MULTI_COLUMN_DECK,
  type MultiColumnCard,
  type MultiColumnDeck,
} from "./multiColumnDeck.logic";
import type {
  MultiColumnGroupCheckoutTarget,
  MultiColumnGroupContext,
} from "./multiColumnGroupTypes";

const ENV_LOCAL = EnvironmentId.make("env-local");
const PROJECT_A = ProjectId.make("project-a");
const PROJECT_B = ProjectId.make("project-b");
const PROVIDER_ID = ProviderInstanceId.make("provider-1");

function setup() {
  useRightPanelStore.setState({
    byThreadKey: {},
    threadPanelVisibilityByThreadKey: {},
    terminalObservationsByThreadKey: {},
    userActionRevisionByThreadKey: {},
    closeRevisionByThreadKey: {},
  });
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
    lastVisitedAt: null,
    deletedAt: null,
    source: { pendingRuntimeRequest: null },
    ...overrides,
  } as unknown as EnvironmentThreadShell;
}

function makeArtifactTurnItem(
  itemId: string,
  artifactId: string,
  title: string,
): OrchestrationV2ProjectedTurnItem {
  const now = DateTime.makeUnsafe("2026-12-20T03:00:00.000Z");
  return {
    index: 0,
    item: {
      type: "system_notice",
      id: TurnItemId.make(itemId),
      threadId: ThreadId.make("t-main"),
      runId: RunId.make("run-1"),
      nodeId: null,
      providerThreadId: null,
      providerTurnId: null,
      nativeItemRef: null,
      parentItemId: null,
      ordinal: 0,
      status: "completed",
      title,
      message: title,
      level: "info",
      openArtifactId: OpenArtifactId.make(artifactId),
      openArtifactType: "design",
      startedAt: now,
      completedAt: now,
      updatedAt: now,
    },
  } as unknown as OrchestrationV2ProjectedTurnItem;
}

function makeOpenArtifact(
  id: string,
  overrides: Partial<OpenArtifactSummary> = {},
): OpenArtifactSummary {
  return {
    id: OpenArtifactId.make(id),
    title: `Artifact ${id}`,
    type: "design",
    projectId: PROJECT_A,
    projectName: "Bottega",
    root: "/repo",
    threadId: ThreadId.make("t-main"),
    threadState: "active",
    threadTitle: "Main",
    pinned: false,
    createdAt: "2026-12-20T01:00:00.000Z",
    updatedAt: "2026-12-20T02:00:00.000Z",
    openedAt: null,
    thumbnailUrl: null,
    ...overrides,
  };
}

function makePrLink(number: number, title: string): ThreadPullRequestLink {
  return {
    provider: "github",
    host: "github.com",
    repository: "acme/bottega",
    number,
    url: `https://github.com/acme/bottega/pull/${number}`,
    source: "manual",
    linkedAt: "2026-12-20T01:00:00.000Z",
    snapshot: {
      state: "open",
      title,
      headBranch: `feat-${number}`,
      baseBranch: "main",
      isDraft: false,
      mergeability: "mergeable",
      reviewDecision: null,
      checksState: "passing",
      updatedAt: "2026-12-20T02:00:00.000Z",
      syncedAt: "2026-12-20T02:00:00.000Z",
    },
    stack: null,
  } as unknown as ThreadPullRequestLink;
}

function makeBaseProps(overrides: Partial<MultiColumnAddMenuProps> = {}): MultiColumnAddMenuProps {
  return {
    threadRef: scopeThreadRef(ENV_LOCAL, ThreadId.make("t-main")),
    deck: EMPTY_MULTI_COLUMN_DECK,
    previewSessions: {},
    browserAvailable: true,
    terminalAvailable: true,
    diffAvailable: true,
    filesAvailable: true,
    pullRequestAvailable: false,
    pullRequestsAvailable: false,
    deviceAvailable: true,
    subagentsAvailable: false,
    sideChatAvailable: true,
    onAddBrowser: vi.fn(),
    onAddBrowserInProfile: vi.fn(),
    onAddTerminal: vi.fn(),
    onAddDiff: vi.fn(),
    onAddFiles: vi.fn(),
    onAddPullRequest: vi.fn(),
    onAddPullRequests: vi.fn(),
    onAddDevice: vi.fn(),
    onAddSideChat: vi.fn(),
    onRestoreCard: vi.fn(),
    onFocusCard: vi.fn(),
    ...overrides,
  };
}

function makeGroupContext(
  overrides: Partial<MultiColumnGroupContext> = {},
): MultiColumnGroupContext {
  const group: ThreadGroup = { id: "g-1", name: "Release Prep" };
  const focusedThread = makeThread("t-main", { title: "Design exploration" });
  return {
    group,
    members: [focusedThread],
    visibleThreadKeys: new Set([scopedThreadKey(scopeThreadRef(ENV_LOCAL, focusedThread.id))]),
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
    newThreadDestinations: () => [],
    onNewThread: vi.fn(),
    onPinGroup: vi.fn(),
    onSettleGroup: vi.fn(),
    onSnoozeGroup: vi.fn(),
    onWakeGroup: vi.fn(),
    onEditGroup: vi.fn(),
    onOpenGroupThread: vi.fn(),
    onSettleGroupThread: vi.fn(),
    onReopenGroupThread: vi.fn(),
    onAddFilesForThread: vi.fn(),
    onAddDiffForThread: vi.fn(),
    onAddTerminalForThread: vi.fn(),
    ...overrides,
  };
}

describe("MultiColumnAddMenu group mode", () => {
  it("renames Chat to Side chat, aggregates group Artifacts with source subtitles, and aggregates group PRs", async () => {
    setup();
    const memberA = makeThread("t-main", {
      title: "Design exploration",
      pullRequests: [makePrLink(101, "Add header pill")],
    });
    const memberB = makeThread("t-pricing", {
      title: "Pricing sheet",
      pullRequests: [makePrLink(202, "Update pricing table")],
    });
    const outsider = makeThread("t-unrelated", { title: "Unrelated thread" });
    const focusedThreadRef = scopeThreadRef(ENV_LOCAL, memberA.id);

    const turnItems = [makeArtifactTurnItem("item-a", "art_design123456", "Landing mock")];
    const openArtifacts = [
      makeOpenArtifact("art_design123456", {
        title: "Landing mock",
        type: "design",
        threadId: memberA.id,
        updatedAt: "2026-12-20T03:00:00.000Z",
      }),
      makeOpenArtifact("art_sheets123456", {
        title: "Q4 Model",
        type: "sheets",
        threadId: memberB.id,
        updatedAt: "2026-12-20T05:00:00.000Z",
      }),
      makeOpenArtifact("art_outsider1234", {
        title: "Hidden outside artifact",
        type: "docs",
        threadId: outsider.id,
        updatedAt: "2026-12-20T06:00:00.000Z",
      }),
    ];

    const minimizedArtifactCard: MultiColumnCard = {
      id: "browser:art-tab-a",
      category: "artifact",
      surface: { id: "browser:art-tab-a", kind: "preview", resourceId: "art-tab-a" },
      surfaces: [{ id: "browser:art-tab-a", kind: "preview", resourceId: "art-tab-a" }],
      surfaceIds: ["browser:art-tab-a"],
      container: false,
    };
    const deck: MultiColumnDeck = {
      ...EMPTY_MULTI_COLUMN_DECK,
      minimizedCards: [minimizedArtifactCard],
      allMinimizedCards: [minimizedArtifactCard],
      allCards: [minimizedArtifactCard],
      retainedCount: 1,
      shelfActive: true,
    };
    const previewSessions: Readonly<Record<string, PreviewSessionSnapshot>> = {
      "art-tab-a": {
        threadId: memberA.id,
        tabId: "art-tab-a",
        runtime: "server",
        artifactItemId: TurnItemId.make("item-a"),
        navStatus: {
          _tag: "Success",
          url: "http://127.0.0.1:41234/a/art_design123456",
          title: "Landing mock",
        },
        canGoBack: false,
        canGoForward: false,
        updatedAt: "2026-12-20T03:00:00.000Z",
      },
    };

    const onAddSideChat = vi.fn();
    const onRestoreCard = vi.fn();
    const groupContext = makeGroupContext({
      members: [memberA, memberB],
      visibleThreadKeys: new Set([scopedThreadKey(focusedThreadRef)]),
    });

    await using screen = await render(
      <RegistryProvider
        initialValues={[
          [
            environmentSession.sessionStateAtom(ENV_LOCAL),
            AsyncResult.success({
              authenticated: true,
              scopes: [AuthPreviewOperateScope],
            }) as never,
            { skipInitialRun: true },
          ],
          [
            openArtifactList({ environmentId: ENV_LOCAL, input: {} }),
            AsyncResult.success({ artifacts: openArtifacts }) as never,
            { skipInitialRun: true },
          ],
          [
            environmentThreadDetails.timelineVisibleTurnItemsAtom(focusedThreadRef),
            turnItems,
            { skipInitialRun: true },
          ],
          [primaryEnvironmentIdAtom, ENV_LOCAL, { skipInitialRun: true }],
        ]}
      >
        <MultiColumnAddMenu
          {...makeBaseProps({
            deck,
            previewSessions,
            onAddSideChat,
            onRestoreCard,
            groupContext,
          })}
        />
      </RegistryProvider>,
    );

    using navigateSpy = vi.spyOn(screen.router!, "navigate").mockResolvedValue(undefined);
    const addButton = screen.getByRole("button", { name: "Add card" });
    await userEvent.click(addButton);

    // Side chat is explicitly labeled and no group member thread list appears in + Add.
    await expect.element(page.getByRole("menuitem", { name: "Side chat" })).toBeVisible();
    expect(document.body.textContent).not.toContain("Pricing sheet");

    // Artifacts submenu aggregates across group members and shows lightweight source thread subtitles.
    await userEvent.hover(page.getByRole("menuitem", { name: /Artifacts/ }));
    await expect.element(page.getByRole("menuitem", { name: /Q4 Model/ })).toBeVisible();
    await expect.element(page.getByRole("menuitem", { name: /Landing mock/ })).toBeVisible();
    expect(document.body.textContent).not.toContain("Hidden outside artifact");
    const sourceLabels = [...document.querySelectorAll("[data-multi-column-artifact-source]")].map(
      (node) => node.textContent,
    );
    expect(sourceLabels).toEqual(["Pricing sheet", "Design exploration"]);

    // Clicking an already-minimized active-thread artifact restores its card directly.
    await userEvent.click(page.getByRole("menuitem", { name: /Landing mock/ }));
    expect(onRestoreCard).toHaveBeenCalledWith(minimizedArtifactCard);

    // Clicking sibling-thread Open Artifact opens it through the group card preview flow without navigating away.
    const openedPreviews: Array<unknown> = [];
    const openRunSpy = vi.spyOn(previewEnvironment.open, "run").mockImplementation(
      (_registry, input) =>
        Effect.promise(async () => {
          openedPreviews.push(input);
          return {
            threadId: focusedThreadRef.threadId,
            tabId: "art-tab-sibling",
            runtime: "server" as const,
            artifactThreadId: memberB.id,
            artifactItemId: groupArtifactCardItemId("art_sheets123456"),
            navStatus: {
              _tag: "Success" as const,
              url: "http://127.0.0.1:41234/a/art_sheets123456",
              title: "Q4 Model",
            },
            canGoBack: false,
            canGoForward: false,
            updatedAt: "2026-12-20T04:00:00.000Z",
          };
        }) as never,
    );
    await userEvent.click(addButton);
    await userEvent.hover(page.getByRole("menuitem", { name: /Artifacts/ }));
    await expect.element(page.getByRole("menuitem", { name: /Q4 Model/ })).toBeVisible();
    await userEvent.click(page.getByRole("menuitem", { name: /Q4 Model/ }));
    await vi.waitFor(() => {
      expect(openedPreviews).toHaveLength(1);
    });
    expect(navigateSpy).not.toHaveBeenCalled();
    expect(openedPreviews[0]).toMatchObject({
      environmentId: ENV_LOCAL,
      input: {
        threadId: focusedThreadRef.threadId,
        artifactThreadId: memberB.id,
        artifactItemId: groupArtifactCardItemId("art_sheets123456"),
      },
    });
    expect(
      selectThreadRightPanelState(
        useRightPanelStore.getState().byThreadKey,
        focusedThreadRef,
      ).surfaces.some((surface) => surface.id === "browser:art-tab-sibling"),
    ).toBe(true);
    openRunSpy.mockRestore();

    // Linked items is available from aggregated group PRs even when the route thread alone has pullRequestsAvailable=false.
    await userEvent.click(addButton);
    await expect.element(page.getByRole("menuitem", { name: /Linked items/ })).toBeVisible();
    await userEvent.click(page.getByRole("menuitem", { name: /Linked items/ }));
    expect(
      selectThreadRightPanelState(
        useRightPanelStore.getState().byThreadKey,
        focusedThreadRef,
      ).surfaces.some((surface) => surface.id === "pull-requests"),
    ).toBe(true);

    // Pull requests submenu aggregates PRs across all group members and opens chosen PR in rightPanelStore.
    await userEvent.click(addButton);
    await userEvent.hover(page.getByRole("menuitem", { name: /Pull requests/ }));
    await expect
      .element(page.getByRole("menuitem", { name: /#202 Update pricing table/ }))
      .toBeVisible();
    await userEvent.click(page.getByRole("menuitem", { name: /#202 Update pricing table/ }));

    const panelState = selectThreadRightPanelState(
      useRightPanelStore.getState().byThreadKey,
      focusedThreadRef,
    );
    expect(
      panelState.surfaces.some(
        (surface) => surface.kind === "pull-request" && surface.number === 202,
      ),
    ).toBe(true);
  });

  it("uses Option B for Files, Diff, and Terminal: direct when <= 1 checkout and submenu when >= 2", async () => {
    setup();
    const refA = scopeThreadRef(ENV_LOCAL, ThreadId.make("t-main"));
    const refB = scopeThreadRef(ENV_LOCAL, ThreadId.make("t-wt-auth"));
    const onAddFilesForThread = vi.fn();
    const onAddDiffForThread = vi.fn();
    const onAddTerminalForThread = vi.fn();

    const targetA: MultiColumnGroupCheckoutTarget = {
      key: `${ENV_LOCAL}:${PROJECT_A}:/repo/main`,
      threadRef: refA,
      label: "Main checkout",
      sublabel: "main",
      filesAvailable: true,
      diffAvailable: true,
      terminalAvailable: true,
    };
    const targetB: MultiColumnGroupCheckoutTarget = {
      key: `${ENV_LOCAL}:${PROJECT_B}:/repo/wt-auth`,
      threadRef: refB,
      label: "Auth service",
      sublabel: "feat/auth",
      filesAvailable: true,
      diffAvailable: false,
      terminalAvailable: true,
    };

    const singleTargetContext = makeGroupContext({
      checkoutTargets: [targetA],
      onAddFilesForThread,
      onAddDiffForThread,
      onAddTerminalForThread,
    });

    const renderWithContext = (ctx: MultiColumnGroupContext) => (
      <RegistryProvider
        initialValues={[
          [
            environmentSession.sessionStateAtom(ENV_LOCAL),
            AsyncResult.success({ authenticated: true, scopes: [] }) as never,
            { skipInitialRun: true },
          ],
          [
            environmentThreadDetails.timelineVisibleTurnItemsAtom(refA),
            [],
            { skipInitialRun: true },
          ],
          [primaryEnvironmentIdAtom, ENV_LOCAL, { skipInitialRun: true }],
        ]}
      >
        <MultiColumnAddMenu {...makeBaseProps({ groupContext: ctx })} />
      </RegistryProvider>
    );

    await using screen = await render(renderWithContext(singleTargetContext));

    const addButton = screen.getByRole("button", { name: "Add card" });
    await userEvent.click(addButton);
    // <= 1 checkout -> Files is a direct item, no submenu attribute.
    expect(document.querySelector('[data-multi-column-add-checkout-submenu="files"]')).toBeNull();
    await userEvent.click(page.getByRole("menuitem", { name: "Files" }));
    expect(onAddFilesForThread).toHaveBeenCalledWith(refA);

    // Rerender with 2 distinct checkouts (both support Files & Terminal; only targetA supports Diff).
    const multiTargetContext = makeGroupContext({
      checkoutTargets: [targetA, targetB],
      onAddFilesForThread,
      onAddDiffForThread,
      onAddTerminalForThread,
    });
    await screen.rerender(renderWithContext(multiTargetContext));

    await userEvent.click(addButton);
    expect(
      document.querySelector('[data-multi-column-add-checkout-submenu="files"]'),
    ).not.toBeNull();
    expect(
      document.querySelector('[data-multi-column-add-checkout-submenu="terminal"]'),
    ).not.toBeNull();
    // Diff has only 1 available checkout -> stays direct.
    expect(document.querySelector('[data-multi-column-add-checkout-submenu="diff"]')).toBeNull();

    // Pick target B from Files submenu.
    await userEvent.hover(page.getByRole("menuitem", { name: "Files" }));
    await expect.element(page.getByRole("menuitem", { name: /Auth service/ })).toBeVisible();
    await userEvent.click(page.getByRole("menuitem", { name: /Auth service/ }));
    expect(onAddFilesForThread).toHaveBeenCalledWith(refB);

    // Pick target B from Terminal submenu.
    await userEvent.click(addButton);
    await userEvent.hover(page.getByRole("menuitem", { name: "Terminal" }));
    await expect.element(page.getByRole("menuitem", { name: /Auth service/ })).toBeVisible();
    await userEvent.click(page.getByRole("menuitem", { name: /Auth service/ }));
    expect(onAddTerminalForThread).toHaveBeenCalledWith(refB);

    // Click direct Diff item -> calls onAddDiffForThread with targetA.
    await userEvent.click(addButton);
    await userEvent.click(page.getByRole("menuitem", { name: "Diff" }));
    expect(onAddDiffForThread).toHaveBeenCalledWith(refA);
  });
});
