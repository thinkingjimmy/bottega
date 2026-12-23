/**
 * [INPUT]: Real ProjectMoveProposalCard, ProjectMoveDialog, ProjectMoveHost, ProjectMoveSubscriptions, ProjectMovedOutStaleView, and ProjectMoveTargetNotices controllers wired via zero-mock ProjectMoveTestContext.
 * [OUTPUT]: Browser regression coverage for agent proposal confirmation with running reply & delayed ownership correlation, Step 2 target-disconnection invalidation, single-batch completed+moved_out & reconnect snapshot reconciliation, healthy commit_pending vs recovery modal dismissal, terminal failure handling, independent App window read-only switch, stale Base tab tableId resolution, and pre-connected target origin refresh.
 * [POS]: Zero-mock Chromium controller & subscription regression suite for PR 4 project move UX.
 * [PROTOCOL]: Update this header when making changes.
 */

import "~/index.css";
import {
  EnvironmentId,
  IsoDateTime,
  ProjectId,
  RunId,
  ThreadId,
  TurnItemId,
} from "@t3tools/contracts/baseSchemas";
import {
  BOTTEGA_BASE_APP_ID,
  ProjectMoveError,
  ProjectMoveId,
  baseTableRoute,
  type MovedOutProjectNotice,
  type ProjectMoveOriginMapping,
  type ProjectMovePreflightResult,
  type ProjectMoveStatus,
  type ProjectMoveStreamEvent,
} from "@t3tools/contracts/bottega";
import * as DateTime from "effect/DateTime";
import * as Exit from "effect/Exit";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { ToastProvider } from "~/components/ui/toast";
import { act, render } from "../../../test/render";
import {
  EMPTY_REDUCED_ENV_PROJECT_MOVE_STATE,
  reduceProjectMoveStreamEvent,
  resolveProjectMoveTargets,
  type ProjectMoveTargetEnvironmentInput,
  type ReducedEnvironmentProjectMoveState,
} from "./projectMove.logic";
import { ProjectMoveTargetNotices, ProjectMovedOutStaleView } from "./ProjectMoveBanners";
import { ProjectMoveDialog } from "./ProjectMoveDialog";
import { ProjectMoveHost, ProjectMoveSubscriptions } from "./ProjectMoveHost";
import { ProjectMoveProposalCard, type ProjectMoveRequestItem } from "./ProjectMoveProposalCard";
import { useIsProjectWriteLockedByMove, useProjectMoveStore } from "./projectMoveStore";
import {
  ProjectMoveTestContext,
  type ProjectMoveCommands,
  type ProjectMoveEnvironmentSummary,
  type ProjectMoveTestSnapshot,
  type ProjectMoveTestWorld,
} from "./useProjectMoveTargets";

const ENV_MACBOOK = EnvironmentId.make("env-macbook");
const ENV_MAC_MINI = EnvironmentId.make("env-mac-mini");
const ENV_MAC_STUDIO = EnvironmentId.make("env-mac-studio");
const ENV_OUTSIDE_DIRECT = EnvironmentId.make("env-outside-direct");

const PROJECT_ACCOUNTING = ProjectId.make("proj-accounting");
const PROJECT_ACCOUNTING_TARGET = ProjectId.make("proj-accounting-target");
const THREAD_ACTIVE = ThreadId.make("thread-active");
const MOVE_ID = ProjectMoveId.make("move-1");

const NOW = IsoDateTime.make("2026-12-21T10:00:00.000Z");
const AT = DateTime.makeUnsafe("2026-12-21T10:00:00.000Z");

function makeEnvInput(
  environmentId: EnvironmentId,
  label: string,
  overrides: Partial<ProjectMoveTargetEnvironmentInput> = {},
): ProjectMoveTargetEnvironmentInput {
  return {
    environmentId,
    label,
    entry: { enabled: true },
    connection: { phase: "connected" },
    serverConfig: {
      environment: {
        environmentId,
        label,
        platform: { os: "darwin", arch: "arm64", machine: "laptop" },
        capabilities: { projectMove: true },
      },
    } as unknown as ProjectMoveTargetEnvironmentInput["serverConfig"],
    relayManaged: true,
    ...overrides,
  };
}

function makePreflight(
  overrides: Partial<ProjectMovePreflightResult> = {},
): ProjectMovePreflightResult {
  return {
    projectId: PROJECT_ACCOUNTING,
    sourceEnvironmentId: ENV_MACBOOK,
    sourceLabel: "MacBook",
    projectTitle: "Accounting",
    targetEnvironmentId: ENV_MAC_MINI,
    targetLabel: "Mac mini",
    canProceed: true,
    preflightFingerprint: "fp-ready",
    blockers: [],
    estimatedBytes: 64 * 1024 * 1024,
    maxBytes: 200 * 1024 * 1024,
    entryCount: 42,
    largestEntries: [],
    skippedItems: [],
    sharedAgentConfigPaths: [],
    hasDatabase: true,
    hasGit: true,
    gitAvailable: true,
    requiresGitChoice: false,
    sameTitleOnTarget: false,
    sameRepositoryOnTarget: false,
    affectedScheduledTaskCount: 0,
    publishedAppCount: 1,
    openArtifactCount: 1,
    hadAutoPull: false,
    disabledScriptCount: 0,
    ...overrides,
  };
}

function makeMoveStatus(overrides: Partial<ProjectMoveStatus> = {}): ProjectMoveStatus {
  return {
    moveId: MOVE_ID,
    projectId: PROJECT_ACCOUNTING,
    projectTitle: "Accounting",
    sourceEnvironmentId: ENV_MACBOOK,
    sourceLabel: "MacBook",
    targetEnvironmentId: ENV_MAC_MINI,
    targetLabel: "Mac mini",
    phase: "uploading",
    cancelRequested: false,
    stripGit: false,
    totalBytes: 64 * 1024 * 1024,
    chunkSize: 8 * 1024 * 1024,
    uploadedChunks: 4,
    totalChunks: 8,
    targetProjectId: null,
    lastError: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function makeMovedOutNotice(overrides: Partial<MovedOutProjectNotice> = {}): MovedOutProjectNotice {
  return {
    projectId: PROJECT_ACCOUNTING,
    workspaceRoot: "/Users/me/Accounting",
    moveId: MOVE_ID,
    targetEnvironmentId: ENV_MAC_MINI,
    targetLabel: "Mac mini",
    targetProjectId: PROJECT_ACCOUNTING_TARGET,
    movedAt: NOW,
    ...overrides,
  };
}

function makeProposalItem(overrides: Partial<ProjectMoveRequestItem> = {}): ProjectMoveRequestItem {
  return {
    id: TurnItemId.make("item-move-1"),
    threadId: THREAD_ACTIVE,
    runId: RunId.make("run-1"),
    nodeId: null,
    providerThreadId: null,
    providerTurnId: null,
    nativeItemRef: null,
    parentItemId: null,
    ordinal: 2,
    status: "completed",
    title: null,
    startedAt: AT,
    completedAt: AT,
    updatedAt: AT,
    type: "project_move_request",
    requestId: "req-1",
    projectId: PROJECT_ACCOUNTING,
    projectTitle: "Accounting",
    targetEnvironmentId: ENV_MAC_MINI,
    targetLabel: "Mac mini",
    moveStatus: "pending",
    ...overrides,
  };
}

function createTestWorld() {
  const listeners = new Set<() => void>();
  const emit = () => {
    for (const listener of listeners) listener();
  };
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };

  let environments: ReadonlyArray<ProjectMoveTargetEnvironmentInput> = [
    makeEnvInput(ENV_MACBOOK, "MacBook", { relayManaged: false }),
    makeEnvInput(ENV_MAC_MINI, "Mac mini"),
    makeEnvInput(ENV_MAC_STUDIO, "Mac Studio"),
    makeEnvInput(ENV_OUTSIDE_DIRECT, "Outside Direct", { relayManaged: false }),
  ];
  let sameAccountIds: ReadonlySet<EnvironmentId> = new Set([
    ENV_MACBOOK,
    ENV_MAC_MINI,
    ENV_MAC_STUDIO,
  ]);
  const writableIds = new Set<EnvironmentId>([
    ENV_MACBOOK,
    ENV_MAC_MINI,
    ENV_MAC_STUDIO,
    ENV_OUTSIDE_DIRECT,
  ]);
  const readableIds = new Set<EnvironmentId>([ENV_MACBOOK, ENV_MAC_MINI, ENV_MAC_STUDIO]);
  const originsByEnv = new Map<EnvironmentId, ReadonlyArray<ProjectMoveOriginMapping>>();
  const streamStateByEnv = new Map<
    EnvironmentId,
    AsyncResult.AsyncResult<ReducedEnvironmentProjectMoveState, never>
  >();

  const commands = {
    preflight: vi.fn(),
    start: vi.fn(),
    cancel: vi.fn(),
    recheck: vi.fn(),
    exportArchive: vi.fn(),
    acceptProposal: vi.fn(),
    declineProposal: vi.fn(),
    listTables: vi.fn(),
  };

  const buildSnapshot = (): ProjectMoveTestSnapshot => ({
    getTargets: (sourceEnvironmentId) =>
      resolveProjectMoveTargets({
        sourceEnvironmentId,
        primaryEnvironmentId: ENV_MACBOOK,
        environments,
        writableEnvironmentIds: writableIds,
        sameAccountEnvironmentIds: sameAccountIds,
      }),
    getEnvironmentsState: () => ({
      environments: environments as ReadonlyArray<ProjectMoveEnvironmentSummary>,
      primaryEnvironmentId: ENV_MACBOOK,
      connectedEnvironmentIds: environments
        .filter((env) => env.connection.phase === "connected")
        .map((env) => env.environmentId),
      readableEnvironmentIds: readableIds,
    }),
    getStreamState: (environmentId) =>
      streamStateByEnv.get(environmentId) ??
      AsyncResult.initial<ReducedEnvironmentProjectMoveState, never>(true),
    getOrigins: (environmentId) =>
      environmentId === null ? undefined : originsByEnv.get(environmentId),
    canOperate: () => true,
    commands: commands as unknown as ProjectMoveCommands,
  });

  let snapshot = buildSnapshot();
  const notify = () => {
    snapshot = buildSnapshot();
    emit();
  };

  const worldValue: ProjectMoveTestWorld = {
    subscribe,
    getSnapshot: () => snapshot,
  };

  const resetStore = () => {
    useProjectMoveStore.setState({
      activeMovesByKey: {},
      recentTerminalByKey: {},
      acknowledgedTerminalMoveIds: {},
      cancelRequestedByMoveId: {},
      movedOutByKey: {},
      originsByTargetKey: {},
      dismissedDeferredKeys: {},
      dismissedRecoveryToastKeys: {},
      recoveryToastRevisionByKey: {},
      initiatedMoveById: {},
      pendingProposalByKey: {},
      snapshotTokenByEnv: {},
      dialogRequest: null,
      reopenNotice: null,
    });
  };
  resetStore();

  return {
    commands,
    wrap: (children: ReactNode) => (
      <ProjectMoveTestContext.Provider value={worldValue}>
        {children}
      </ProjectMoveTestContext.Provider>
    ),
    setEnvironments(next: ReadonlyArray<ProjectMoveTargetEnvironmentInput>) {
      environments = next;
      notify();
    },
    setSameAccountIds(next: ReadonlySet<EnvironmentId>) {
      sameAccountIds = next;
      notify();
    },
    setOrigins(environmentId: EnvironmentId, origins: ReadonlyArray<ProjectMoveOriginMapping>) {
      originsByEnv.set(environmentId, origins);
      notify();
    },
    pushStreamEvents(environmentId: EnvironmentId, events: ReadonlyArray<ProjectMoveStreamEvent>) {
      const current = streamStateByEnv.get(environmentId);
      let state =
        current && AsyncResult.isSuccess(current)
          ? current.value
          : EMPTY_REDUCED_ENV_PROJECT_MOVE_STATE;
      // Mirrors Stream.scan reducing every event in a synchronous batch before React sees the atom.
      for (const event of events) {
        state = reduceProjectMoveStreamEvent(state, event);
      }
      streamStateByEnv.set(environmentId, AsyncResult.success(state));
      notify();
    },
    [Symbol.dispose]() {
      resetStore();
    },
  };
}

describe("Project Move PR 4 controller & subscription flows", () => {
  it("reaches acceptProposal during a running reply despite ordinary preflight active_threads and correlates delayed move ownership", async () => {
    using world = createTestWorld();
    world.commands.preflight.mockResolvedValue(
      Exit.succeed(
        makePreflight({
          canProceed: false,
          blockers: [{ code: "active_threads", message: "1 running conversation", count: 1 }],
        }),
      ),
    );
    world.commands.acceptProposal.mockResolvedValue(Exit.succeed({ status: "waiting_turn_end" }));

    const pendingItem = makeProposalItem();
    await using screen = await render(
      world.wrap(
        <ProjectMoveProposalCard
          environmentId={ENV_MACBOOK}
          item={pendingItem}
          visibility="local"
        />,
      ),
    );

    await expect.element(screen.getByText("64.0 MiB")).toBeVisible();

    // If the chosen proposal target disconnects while another eligible computer stays online,
    // clear selection and disable confirmation instead of silently substituting the other computer.
    await act(() => {
      world.setEnvironments([
        makeEnvInput(ENV_MACBOOK, "MacBook", { relayManaged: false }),
        makeEnvInput(ENV_MAC_MINI, "Mac mini", { connection: { phase: "offline" } }),
        makeEnvInput(ENV_MAC_STUDIO, "Mac Studio"),
      ]);
    });
    await expect
      .element(
        screen.getByText("Mac mini is no longer available. Choose another computer to continue."),
      )
      .toBeVisible();
    await expect.element(screen.getByRole("button", { name: "Move project" })).toBeDisabled();
    expect(world.commands.acceptProposal).not.toHaveBeenCalled();

    // Once Mac mini reconnects, confirm reaches acceptProposal despite ordinary preflight active_threads.
    await act(() => {
      world.setEnvironments([
        makeEnvInput(ENV_MACBOOK, "MacBook", { relayManaged: false }),
        makeEnvInput(ENV_MAC_MINI, "Mac mini"),
        makeEnvInput(ENV_MAC_STUDIO, "Mac Studio"),
      ]);
    });
    await expect.element(screen.getByRole("button", { name: "Move to Mac mini" })).toBeEnabled();
    await userEvent.click(screen.getByRole("button", { name: "Move to Mac mini" }));

    expect(world.commands.acceptProposal).toHaveBeenCalledExactlyOnceWith({
      environmentId: ENV_MACBOOK,
      input: {
        threadId: THREAD_ACTIVE,
        turnItemId: pendingItem.id,
        targetEnvironmentId: ENV_MAC_MINI,
      },
    });
    expect(useProjectMoveStore.getState().dialogRequest).toBeNull();
    expect(
      useProjectMoveStore.getState().pendingProposalByKey[`${ENV_MACBOOK}:${PROJECT_ACCOUNTING}`]
        ?.turnItemId,
    ).toBe(pendingItem.id);

    await screen.rerender(
      world.wrap(
        <ProjectMoveProposalCard
          environmentId={ENV_MACBOOK}
          item={makeProposalItem({ moveStatus: "started", moveId: MOVE_ID })}
          visibility="local"
        />,
      ),
    );
    expect(MOVE_ID in useProjectMoveStore.getState().initiatedMoveById).toBe(true);
  });

  it("preserves proposal identity through Git-less Step 2 confirmation in ProjectMoveDialog", async () => {
    using world = createTestWorld();
    world.commands.preflight.mockResolvedValue(
      Exit.succeed(makePreflight({ hasGit: true, gitAvailable: false, requiresGitChoice: true })),
    );
    world.commands.acceptProposal
      .mockResolvedValueOnce(
        Exit.fail(
          new ProjectMoveError({
            code: "preflight_blocked",
            message:
              "Target computer does not have Git installed; confirm stripGit before proceeding.",
          }),
        ),
      )
      .mockResolvedValueOnce(Exit.succeed({ status: "waiting_turn_end" }));

    const pendingItem = makeProposalItem();
    await using screen = await render(
      world.wrap(
        <ToastProvider>
          <ProjectMoveHost />
          <ProjectMoveProposalCard
            environmentId={ENV_MACBOOK}
            item={pendingItem}
            visibility="local"
          />
        </ToastProvider>,
      ),
    );

    await userEvent.click(screen.getByRole("button", { name: "Move to Mac mini" }));
    const dialog = page.getByRole("dialog");
    await expect.element(dialog.getByText("Mac mini does not have Git installed")).toBeVisible();

    await userEvent.click(dialog.getByText(/Continue without commit history \(strip \.git\/\)/));
    await userEvent.click(dialog.getByRole("button", { name: "Move without history to Mac mini" }));

    expect(world.commands.acceptProposal).toHaveBeenNthCalledWith(2, {
      environmentId: ENV_MACBOOK,
      input: {
        threadId: THREAD_ACTIVE,
        turnItemId: pendingItem.id,
        targetEnvironmentId: ENV_MAC_MINI,
        stripGit: true,
      },
    });
    expect(world.commands.start).not.toHaveBeenCalled();
  });

  it("invalidates Step 2 and in-flight strip-Git preflights when a target disconnects, and localizes RPC failures", async () => {
    using world = createTestWorld();
    let resolveStripGitPreflight:
      | ((value: Exit.Exit<ProjectMovePreflightResult, ProjectMoveError>) => void)
      | null = null;
    world.commands.preflight.mockImplementation(
      ({
        input,
      }: {
        readonly input: {
          readonly targetEnvironmentId: EnvironmentId;
          readonly stripGit?: boolean;
        };
      }) => {
        if (input.targetEnvironmentId === ENV_MAC_MINI && input.stripGit === true) {
          return new Promise((resolve) => {
            resolveStripGitPreflight = resolve;
          });
        }
        return Promise.resolve(
          Exit.succeed(
            makePreflight({
              targetEnvironmentId: input.targetEnvironmentId,
              targetLabel: input.targetEnvironmentId === ENV_MAC_MINI ? "Mac mini" : "Mac Studio",
              hasGit: true,
              gitAvailable: input.targetEnvironmentId !== ENV_MAC_MINI,
              requiresGitChoice: input.targetEnvironmentId === ENV_MAC_MINI,
            }),
          ),
        );
      },
    );

    await using _screen = await render(
      world.wrap(
        <ProjectMoveDialog
          request={{
            id: 1,
            sourceEnvironmentId: ENV_MACBOOK,
            projectId: PROJECT_ACCOUNTING,
            projectTitle: "Accounting",
            workspaceRoot: "/Users/me/Accounting",
            initialTargetEnvironmentId: ENV_MAC_MINI,
          }}
          onClose={vi.fn()}
        />,
      ),
    );

    const dialog = page.getByRole("dialog");
    await expect.element(dialog.getByText("Outside Direct")).not.toBeInTheDocument();

    await userEvent.click(dialog.getByRole("button", { name: "Move to Mac mini" }));
    await expect.element(dialog.getByText("Mac mini does not have Git installed")).toBeVisible();
    await userEvent.click(dialog.getByText(/Continue without commit history \(strip \.git\/\)/));
    await userEvent.click(dialog.getByRole("button", { name: "Move without history to Mac mini" }));

    await vi.waitFor(() => {
      expect(resolveStripGitPreflight).not.toBeNull();
    });

    // Target disconnects while the strip-Git preflight is still in flight.
    await act(() => {
      world.setEnvironments([
        makeEnvInput(ENV_MACBOOK, "MacBook", { relayManaged: false }),
        makeEnvInput(ENV_MAC_MINI, "Mac mini", { connection: { phase: "offline" } }),
        makeEnvInput(ENV_MAC_STUDIO, "Mac Studio"),
      ]);
    });

    await act(async () => {
      resolveStripGitPreflight?.(
        Exit.succeed(
          makePreflight({
            targetEnvironmentId: ENV_MAC_MINI,
            targetLabel: "Mac mini",
            hasGit: false,
            gitAvailable: false,
            requiresGitChoice: false,
          }),
        ),
      );
      await Promise.resolve();
    });

    await expect
      .element(
        dialog.getByText("Mac mini is no longer available. Choose another computer to continue."),
      )
      .toBeVisible();
    await expect.element(dialog.getByRole("button", { name: "Choose a computer" })).toBeDisabled();
    expect(world.commands.start).not.toHaveBeenCalled();

    world.commands.start.mockResolvedValueOnce(
      Exit.fail(
        new ProjectMoveError({
          code: "preflight_stale",
          message: "Project contents changed since preflight; please re-run preflight.",
        }),
      ),
    );
    await userEvent.click(dialog.getByText("Mac Studio", { exact: true }));
    await userEvent.click(dialog.getByRole("button", { name: "Move to Mac Studio" }));
    const alert = dialog.getByRole("alert");
    await expect.element(alert).toBeVisible();
    expect(alert.element().textContent?.toLowerCase()).not.toContain("preflight");
  });

  it("handles healthy commit_pending, recovery modal dismissal, single-batch completed+moved_out, and terminal failure without recheck/export", async () => {
    using world = createTestWorld();
    useProjectMoveStore.getState().recordInitiatedMove({
      moveId: MOVE_ID,
      sourceEnvironmentId: ENV_MACBOOK,
      projectId: PROJECT_ACCOUNTING,
      projectTitle: "Accounting",
      sourceLabel: "MacBook",
      targetEnvironmentId: ENV_MAC_MINI,
      targetLabel: "Mac mini",
    });
    useProjectMoveStore.getState().openDialog({
      sourceEnvironmentId: ENV_MACBOOK,
      projectId: PROJECT_ACCOUNTING,
      projectTitle: "Accounting",
      workspaceRoot: "/Users/me/Accounting",
      initialMode: "progress",
    });

    await using _screen = await render(
      world.wrap(
        <ToastProvider>
          <ProjectMoveHost />
        </ToastProvider>,
      ),
    );

    // 1. Healthy commit_pending keeps the progress modal open and never flashes dropped-connection copy.
    await act(() => {
      world.pushStreamEvents(ENV_MACBOOK, [
        { kind: "status", status: makeMoveStatus({ phase: "commit_pending", lastError: null }) },
      ]);
    });
    const progressModal = page.getByRole("dialog", { name: 'Moving "Accounting" to Mac mini' });
    await expect.element(progressModal).toBeVisible();
    await expect.element(page.getByText("Verifying…")).toBeVisible();
    await expect.element(page.getByText(/Connection dropped/)).not.toBeInTheDocument();

    // 2. Genuine error during commit_pending dismisses the modal so the read-only table stays unobstructed.
    await act(() => {
      world.pushStreamEvents(ENV_MACBOOK, [
        {
          kind: "status",
          status: makeMoveStatus({
            phase: "commit_pending",
            lastError: "Connection dropped",
            lastErrorCode: "target_unreachable",
          }),
        },
      ]);
    });
    await expect.element(progressModal).not.toBeInTheDocument();
    expect(useProjectMoveStore.getState().dialogRequest).toBeNull();
    await expect
      .element(page.getByText('Checking if Mac mini received "Accounting"'))
      .toBeVisible();
    await expect.element(page.getByRole("button", { name: "Check again" })).toBeVisible();

    // 3. Single synchronous batch containing status(completed) + moved_out surfaces completion toast cleanly.
    await act(() => {
      world.pushStreamEvents(ENV_MACBOOK, [
        {
          kind: "status",
          status: makeMoveStatus({
            phase: "completed",
            targetProjectId: PROJECT_ACCOUNTING_TARGET,
          }),
        },
        { kind: "moved_out", notice: makeMovedOutNotice() },
      ]);
    });
    await expect.element(page.getByText('"Accounting" moved to Mac mini')).toBeVisible();

    // 4. Terminal permission failure on another project closes its progress modal and reports editing resumed without recheck/export.
    const failedProjectId = ProjectId.make("proj-payroll");
    const failedMoveId = ProjectMoveId.make("move-failed-1");
    const failedProgressModal = page.getByRole("dialog", { name: 'Moving "Payroll" to Mac mini' });
    await act(() => {
      world.pushStreamEvents(ENV_MACBOOK, [
        {
          kind: "status",
          status: makeMoveStatus({
            moveId: failedMoveId,
            projectId: failedProjectId,
            projectTitle: "Payroll",
            phase: "uploading",
          }),
        },
      ]);
      useProjectMoveStore.getState().openDialog({
        sourceEnvironmentId: ENV_MACBOOK,
        projectId: failedProjectId,
        projectTitle: "Payroll",
        workspaceRoot: "/Users/me/Payroll",
        initialMode: "progress",
      });
    });
    await expect.element(failedProgressModal).toBeVisible();
    await expect
      .element(page.getByText("Sent between your computers · never stored on Bottega servers."))
      .toBeVisible();
    await act(() => {
      world.pushStreamEvents(ENV_MACBOOK, [
        {
          kind: "status",
          status: makeMoveStatus({
            moveId: failedMoveId,
            projectId: failedProjectId,
            projectTitle: "Payroll",
            phase: "failed",
            lastError: "Link revoked",
            lastErrorCode: "link_revoked",
          }),
        },
      ]);
    });
    await expect.element(failedProgressModal).not.toBeInTheDocument();
    expect(useProjectMoveStore.getState().dialogRequest).toBeNull();
    await expect
      .element(page.getByText("Move did not finish. MacBook is editable again"))
      .toBeVisible();
    await expect.element(page.getByRole("button", { name: "Check again" })).not.toBeInTheDocument();
    await expect
      .element(page.getByRole("button", { name: "Can't reach Mac mini anymore?" }))
      .not.toBeInTheDocument();

    // 5. Reopening confirmation while the failure toast stays open is never interrupted by unrelated stream events.
    world.commands.preflight.mockResolvedValue(
      Exit.succeed(makePreflight({ projectId: failedProjectId, projectTitle: "Payroll" })),
    );
    await act(() => {
      useProjectMoveStore.getState().openDialog({
        sourceEnvironmentId: ENV_MACBOOK,
        projectId: failedProjectId,
        projectTitle: "Payroll",
        workspaceRoot: "/Users/me/Payroll",
        initialMode: "confirm",
      });
    });
    const confirmModal = page.getByRole("dialog", {
      name: 'Move "Payroll" from MacBook to another computer',
    });
    await expect.element(confirmModal).toBeVisible();
    await act(() => {
      world.pushStreamEvents(ENV_MACBOOK, [
        {
          kind: "status",
          status: makeMoveStatus({
            moveId: ProjectMoveId.make("move-unrelated"),
            projectId: ProjectId.make("proj-unrelated"),
            projectTitle: "Unrelated",
            phase: "uploading",
          }),
        },
      ]);
    });
    await expect.element(confirmModal).toBeVisible();

    // 6. Observer with a progress dialog open across reconnect closes cleanly when movedOut arrives (never falls back to confirmation).
    const observerProjectId = ProjectId.make("proj-observer");
    const observerMoveId = ProjectMoveId.make("move-observer-1");
    const observerModal = page.getByRole("dialog", { name: 'Moving "Design" to Mac mini' });
    await act(() => {
      world.pushStreamEvents(ENV_MACBOOK, [
        {
          kind: "status",
          status: makeMoveStatus({
            moveId: observerMoveId,
            projectId: observerProjectId,
            projectTitle: "Design",
            phase: "uploading",
          }),
        },
      ]);
      useProjectMoveStore.getState().openDialog({
        sourceEnvironmentId: ENV_MACBOOK,
        projectId: observerProjectId,
        projectTitle: "Design",
        workspaceRoot: "/Users/me/Design",
        initialMode: "progress",
      });
    });
    await expect.element(observerModal).toBeVisible();
    await act(() => {
      world.pushStreamEvents(ENV_MACBOOK, [
        {
          kind: "snapshot",
          moves: [],
          movedOut: [
            makeMovedOutNotice({
              projectId: observerProjectId,
              moveId: observerMoveId,
              targetProjectId: ProjectId.make("proj-design-target"),
            }),
          ],
        },
      ]);
    });
    await expect.element(observerModal).not.toBeInTheDocument();
    await expect
      .element(page.getByRole("dialog", { name: 'Move "Design" from MacBook to another computer' }))
      .not.toBeInTheDocument();
    expect(useProjectMoveStore.getState().dialogRequest).toBeNull();
    await expect.element(page.getByText('"Design" moved to Mac mini')).toBeVisible();
  });

  it("switches an independent App window to read-only, resolves stale Base tabs by tableId, and refreshes target origins on first open", async () => {
    using world = createTestWorld();

    function IndependentWindowProbe() {
      const writeLocked = useIsProjectWriteLockedByMove(ENV_MACBOOK, PROJECT_ACCOUNTING);
      return <div data-testid="window-can-write">{writeLocked ? "read-only" : "writable"}</div>;
    }

    await using screen = await render(
      world.wrap(
        <div>
          <ProjectMoveSubscriptions />
          <IndependentWindowProbe />
        </div>,
      ),
    );

    await expect.element(screen.getByTestId("window-can-write")).toHaveTextContent("writable");
    await act(() => {
      world.pushStreamEvents(ENV_MACBOOK, [
        { kind: "status", status: makeMoveStatus({ phase: "uploading" }) },
      ]);
    });
    await expect.element(screen.getByTestId("window-can-write")).toHaveTextContent("read-only");

    // Stale Base tab resolves renamed table by tableId instead of forwarding stale name "Expenses".
    world.commands.listTables.mockResolvedValueOnce(
      Exit.succeed([
        {
          name: "Expenses",
          tableId: "tbl-new-expenses",
          description: "",
          columns: [],
          rowCount: 0,
        },
        {
          name: "2026 Archive",
          tableId: "tbl-original-expenses",
          description: "",
          columns: [],
          rowCount: 5,
        },
      ]),
    );
    await screen.rerender(
      world.wrap(
        <ProjectMovedOutStaleView
          sourceEnvironmentId={ENV_MACBOOK}
          notice={makeMovedOutNotice()}
          projectTitle="Accounting"
          appId={BOTTEGA_BASE_APP_ID}
          route={baseTableRoute("Expenses")}
          sourceTableId="tbl-original-expenses"
        />,
      ),
    );
    await userEvent.click(screen.getByRole("button", { name: "Open on Mac mini" }));
    await vi.waitFor(() => {
      expect(screen.router?.state.location.pathname).toBe(
        `/apps/${PROJECT_ACCOUNTING_TARGET}/${BOTTEGA_BASE_APP_ID}`,
      );
      expect(screen.router?.state.location.search).toMatchObject({
        environmentId: ENV_MAC_MINI,
        route: baseTableRoute("2026 Archive"),
      });
    });

    // Without stable tableId, stale Base tab opens the destination table list (never name-based route).
    await screen.rerender(
      world.wrap(
        <ProjectMovedOutStaleView
          sourceEnvironmentId={ENV_MACBOOK}
          notice={makeMovedOutNotice()}
          projectTitle="Accounting"
          appId={BOTTEGA_BASE_APP_ID}
          route={baseTableRoute("Expenses")}
        />,
      ),
    );
    await userEvent.click(screen.getByRole("button", { name: "Open on Mac mini" }));
    await vi.waitFor(() => {
      expect(screen.router?.state.location.pathname).toBe(
        `/apps/${PROJECT_ACCOUNTING_TARGET}/${BOTTEGA_BASE_APP_ID}`,
      );
      expect(
        (screen.router?.state.location.search as { route?: string } | undefined)?.route,
      ).toBeUndefined();
    });

    // Target first-open refreshes origins even on a pre-connected receiving client with empty store.
    world.setOrigins(ENV_MAC_MINI, [
      {
        projectId: PROJECT_ACCOUNTING_TARGET,
        moveId: MOVE_ID,
        sourceEnvironmentId: ENV_MACBOOK,
        sourceLabel: "MacBook",
        sourceProjectId: PROJECT_ACCOUNTING,
        movedAt: NOW,
        deferredConfirmation: {
          sharedAgentConfigPaths: [".mcp.json"],
          disabledScripts: [],
          hadAutoPull: true,
        },
      },
    ]);
    await screen.rerender(
      world.wrap(
        <ProjectMoveTargetNotices
          environmentId={ENV_MAC_MINI}
          projectId={PROJECT_ACCOUNTING_TARGET}
        />,
      ),
    );
    await expect.element(screen.getByText("Shared config & scripts off")).toBeVisible();
  });
});
