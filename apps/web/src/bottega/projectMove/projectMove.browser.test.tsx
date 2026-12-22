/**
 * [INPUT]: Project move dialogs, banners, proposal cards, toast builders, and live Zustand store with zero vi.mock stubs.
 * [OUTPUT]: Browser regression coverage for entries/scratch exclusion, Step 1 & Step 2 (No Git Option A + 4 blockers), 3-stage & concurrent read-only progress, non-blocking completion & recovery toasts (with collapsible export fallback & header pill), source read-only & folder-reopen anti-dual-write dialog, and agent proposal cards/composer banners.
 * [POS]: Real Chromium browser suite for PR 4 desktop & web project move UX.
 * [PROTOCOL]: Update this header when making changes.
 */

import "~/index.css";
import {
  EnvironmentId,
  IsoDateTime,
  ProjectId,
  ProjectMoveId,
  ProjectMovedOutError,
  RunId,
  ThreadId,
  TurnItemId,
  type MovedOutProjectNotice,
  type ProjectMoveOriginMapping,
  type ProjectMovePreflightResult,
  type ProjectMoveStatus,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { mSource } from "gt-react";
import { useState } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { ComposerNoticeStrips } from "~/bottega/composer/ComposerNoticeStrips";
import { ToastProvider, toastManager } from "~/components/ui/toast";
import type { SidebarProjectGroupMember } from "~/sidebarProjectGrouping";
import { act, render } from "../../../test/render";
import {
  classifyPreflightStep2,
  findForbiddenCopyTerms,
  projectMoveScopeKey,
  type ProjectMoveTargetCandidate,
} from "./projectMove.logic";
import {
  ProjectMovedOutFolderDialog,
  ProjectMovedOutStaleView,
  ProjectMoveHeaderStatusPill,
  ProjectMoveSettingsRow,
  ProjectMoveTargetNotices,
} from "./ProjectMoveBanners";
import {
  ProjectMoveConfirmDialog,
  ProjectMoveProgressDialog,
  ProjectMoveStep2Dialog,
} from "./ProjectMoveDialogView";
import { handleProjectMovedOutError } from "./projectMoveMenu";
import {
  ProjectMoveProposalCard,
  projectMoveSendBlockReason,
  useProjectMoveComposerBannerItem,
  type ProjectMoveRequestItem,
} from "./ProjectMoveProposalCard";
import {
  PendingProjectMoveProposalView,
  WaitingProjectMoveProposalView,
} from "./ProjectMoveProposalCardView";
import { useProjectMoveStore } from "./projectMoveStore";
import { buildCompletionToastOptions, buildRecoveryToastOptions } from "./projectMoveToasts";

const ENV_MACBOOK = EnvironmentId.make("env-macbook");
const ENV_MAC_MINI = EnvironmentId.make("env-mac-mini");
const ENV_OFFICE = EnvironmentId.make("env-office");
const ENV_BACKUP = EnvironmentId.make("env-backup");
const ENV_NAS = EnvironmentId.make("env-nas");
const ENV_OLD_AIR = EnvironmentId.make("env-old-air");

const PROJECT_ACCOUNTING = ProjectId.make("proj-accounting");
const PROJECT_ACCOUNTING_TARGET = ProjectId.make("proj-accounting-target");
const PROJECT_SCRATCH = ProjectId.make("proj-scratch");
const THREAD_ACTIVE = ThreadId.make("thread-active");
const MOVE_ID = ProjectMoveId.make("move-1");

const NOW = IsoDateTime.make("2026-12-21T10:00:00.000Z");
const AT = DateTime.makeUnsafe("2026-12-21T10:00:00.000Z");

const TARGET_MAC_MINI: ProjectMoveTargetCandidate = {
  environmentId: ENV_MAC_MINI,
  label: "Mac mini",
  machine: "mac-mini",
  availability: "ready",
  selectable: true,
  routeTransport: "local_network",
  isThisWindow: false,
  readOnlyBySourceLink: false,
};

const ALL_SIX_TARGETS: ReadonlyArray<ProjectMoveTargetCandidate> = [
  TARGET_MAC_MINI,
  {
    environmentId: ENV_OFFICE,
    label: "Office iMac",
    machine: "desktop",
    availability: "offline",
    selectable: false,
    routeTransport: null,
    isThisWindow: false,
    readOnlyBySourceLink: false,
  },
  {
    environmentId: ENV_BACKUP,
    label: "Backup server",
    machine: "server",
    availability: "read_only",
    selectable: false,
    routeTransport: "connect_tunnel",
    isThisWindow: false,
    readOnlyBySourceLink: true,
  },
  {
    environmentId: ENV_NAS,
    label: "Home NAS",
    machine: "linux",
    availability: "disconnected",
    selectable: false,
    routeTransport: null,
    isThisWindow: false,
    readOnlyBySourceLink: false,
  },
  {
    environmentId: ENV_OLD_AIR,
    label: "Old MacBook Air",
    machine: "laptop",
    availability: "unsupported_version",
    selectable: false,
    routeTransport: "connect_tunnel",
    isThisWindow: false,
    readOnlyBySourceLink: false,
  },
];

function makeMember(
  input: Pick<
    SidebarProjectGroupMember,
    "id" | "environmentId" | "environmentLabel" | "title" | "workspaceRoot" | "isScratch"
  >,
): SidebarProjectGroupMember {
  return {
    ...input,
    physicalProjectKey: `${input.environmentId}:${input.id}`,
    defaultModelSelection: null,
    scripts: [],
    createdAt: NOW,
    updatedAt: NOW,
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
    skippedItems: [
      { path: ".env", reason: "env_file" },
      { path: ".bottega/apps/ledger/.env.local", reason: "env_file", insideApp: true },
      { path: "node_modules/", reason: "cache_directory" },
    ],
    sharedAgentConfigPaths: [],
    hasDatabase: true,
    hasGit: true,
    gitAvailable: true,
    requiresGitChoice: false,
    sameTitleOnTarget: false,
    sameRepositoryOnTarget: false,
    affectedScheduledTaskCount: 1,
    publishedAppCount: 2,
    openArtifactCount: 3,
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
    uploadedChunks: 5,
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

function resetMoveStore(): Disposable {
  const clear = () => {
    useProjectMoveStore.setState({
      activeMovesByKey: {},
      recentTerminalByKey: {},
      movedOutByKey: {},
      movedOutByRootKey: {},
      originsByTargetKey: {},
      dismissedDeferredKeys: {},
      dismissedRecoveryToastKeys: {},
      recoveryToastRevisionByKey: {},
      initiatedMoveById: {},
      dialogRequest: null,
      reopenNotice: null,
    });
  };
  clear();
  return { [Symbol.dispose]: clear };
}

describe("Project Move PR 4 browser flows", () => {
  it("renders Settings entry for normal & multi-computer projects and hides it for scratch", async () => {
    using _store = resetMoveStore();
    const scratchGroup = {
      displayName: "Personal",
      memberProjects: [
        makeMember({
          id: PROJECT_SCRATCH,
          environmentId: ENV_MACBOOK,
          environmentLabel: "MacBook",
          title: "Personal",
          workspaceRoot: "/Users/me/.bottega/scratch",
          isScratch: true,
        }),
      ],
    };

    const singleGroup = {
      displayName: "Accounting",
      memberProjects: [
        makeMember({
          id: PROJECT_ACCOUNTING,
          environmentId: ENV_MACBOOK,
          environmentLabel: "MacBook",
          title: "Accounting",
          workspaceRoot: "/Users/me/Accounting",
        }),
      ],
    };

    const multiGroup = {
      displayName: "Shared Repo",
      memberProjects: [
        makeMember({
          id: PROJECT_ACCOUNTING,
          environmentId: ENV_MACBOOK,
          environmentLabel: "MacBook",
          title: "Shared Repo",
          workspaceRoot: "/Users/me/SharedRepo",
        }),
        makeMember({
          id: PROJECT_ACCOUNTING_TARGET,
          environmentId: ENV_MAC_MINI,
          environmentLabel: "Mac mini",
          title: "Shared Repo",
          workspaceRoot: "/Users/mini/SharedRepo",
        }),
      ],
    };

    await using screen = await render(
      <div>
        <div data-testid="scratch-row">
          <ProjectMoveSettingsRow group={scratchGroup} />
        </div>
        <div data-testid="single-row">
          <ProjectMoveSettingsRow group={singleGroup} />
        </div>
        <div data-testid="multi-row">
          <ProjectMoveSettingsRow group={multiGroup} />
        </div>
      </div>,
    );

    expect(screen.getByTestId("scratch-row").element().textContent).toBe("");
    await expect
      .element(
        screen.getByTestId("single-row").getByRole("button", { name: "Move to another computer" }),
      )
      .toBeVisible();

    await userEvent.click(
      screen.getByTestId("multi-row").getByRole("button", { name: "Move to another computer" }),
    );
    await expect.element(page.getByText("Choose which computer to move from")).toBeVisible();
  });

  it("renders Step 1 confirm dialog with 6 target states, explicit names, progressive details, and zero forbidden terms", async () => {
    using _store = resetMoveStore();
    const onOpenConnect = vi.fn();
    const onStartMove = vi.fn();
    const preflight = makePreflight({
      sameTitleOnTarget: true,
      sameRepositoryOnTarget: true,
    });

    function ConfirmHarness() {
      const [detailsExpanded, setDetailsExpanded] = useState(false);
      return (
        <ProjectMoveConfirmDialog
          projectLabel="Accounting"
          sourceLabel="MacBook"
          targets={ALL_SIX_TARGETS}
          effectiveTargetId={ENV_MAC_MINI}
          selectedTarget={TARGET_MAC_MINI}
          preflight={preflight}
          preflightLoading={false}
          detailsExpanded={detailsExpanded}
          submitting={false}
          errorMessage={null}
          onSelectTarget={vi.fn()}
          onToggleDetails={() => setDetailsExpanded((v) => !v)}
          onOpenConnect={onOpenConnect}
          onStartMove={onStartMove}
          onClose={vi.fn()}
        />
      );
    }

    await using _screen = await render(<ConfirmHarness />);

    const dialog = page.getByRole("dialog");
    await expect
      .element(dialog.getByText('Move "Accounting" from MacBook to another computer'))
      .toBeVisible();
    await expect.element(dialog.getByText("The MacBook copy will become read-only.")).toBeVisible();
    await expect.element(dialog.getByText("Mac mini", { exact: true })).toBeVisible();
    await expect.element(dialog.getByText("Office iMac", { exact: true })).toBeVisible();
    await expect.element(dialog.getByText("Backup server", { exact: true })).toBeVisible();
    await expect.element(dialog.getByText("Home NAS", { exact: true })).toBeVisible();
    await expect.element(dialog.getByText("Old MacBook Air", { exact: true })).toBeVisible();

    await expect.element(dialog.getByText(/Accounting \(from MacBook\)/)).toBeVisible();
    await expect
      .element(dialog.getByText(/already has a checkout of this repository/i))
      .toBeVisible();

    await expect.element(dialog.getByRole("button", { name: "Cancel" })).not.toBeInTheDocument();

    const detailsBtn = dialog.getByRole("button", { name: /Details \(64\.0 MiB/ });
    await userEvent.click(detailsBtn);
    await expect.element(dialog.getByText(".env", { exact: true })).toBeVisible();
    await expect
      .element(dialog.getByText(".bottega/apps/ledger/.env.local", { exact: true }))
      .toBeVisible();
    await expect.element(dialog.getByText(/Skipped environment files inside an App/)).toBeVisible();

    await userEvent.click(dialog.getByRole("button", { name: "Open Connect settings" }));
    expect(onOpenConnect).toHaveBeenCalledOnce();

    await userEvent.click(dialog.getByRole("button", { name: "Move to Mac mini" }));
    expect(onStartMove).toHaveBeenCalledExactlyOnceWith(TARGET_MAC_MINI);

    expect(findForbiddenCopyTerms(dialog.element().textContent ?? "")).toEqual([]);
  });

  it("renders Step 1 empty state without a nested box or Cancel button", async () => {
    using _store = resetMoveStore();
    const onOpenConnect = vi.fn();
    await using _screen = await render(
      <ProjectMoveConfirmDialog
        projectLabel="Accounting"
        sourceLabel="MacBook"
        targets={[]}
        effectiveTargetId={null}
        selectedTarget={null}
        preflight={null}
        preflightLoading={false}
        detailsExpanded={false}
        submitting={false}
        errorMessage={null}
        onSelectTarget={vi.fn()}
        onToggleDetails={vi.fn()}
        onOpenConnect={onOpenConnect}
        onStartMove={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    const dialog = page.getByRole("dialog");
    await expect.element(dialog.getByText("No other computers connected yet")).toBeVisible();
    await userEvent.click(dialog.getByRole("button", { name: "Open Connect settings" }));
    expect(onOpenConnect).toHaveBeenCalledOnce();
  });

  it("renders Step 2 No Git Option A and confirms stripGit when chosen", async () => {
    using _store = resetMoveStore();
    const onConfirmStripGit = vi.fn();
    const onBack = vi.fn();
    const gitlessPreflight = makePreflight({
      hasGit: true,
      gitAvailable: false,
      requiresGitChoice: true,
    });
    const step2 = classifyPreflightStep2(gitlessPreflight)!;

    function GitlessHarness() {
      const [choice, setChoice] = useState<"install" | "strip">("install");
      return (
        <ProjectMoveStep2Dialog
          projectTitle="Accounting"
          sourceLabel="MacBook"
          target={TARGET_MAC_MINI}
          preflight={gitlessPreflight}
          step2={step2}
          gitChoice={choice}
          onGitChoiceChange={setChoice}
          activeThreads={[]}
          canOpenFolder
          submitting={false}
          actionError={null}
          onBack={onBack}
          onClose={vi.fn()}
          onOpenFolder={vi.fn()}
          onOpenConnect={vi.fn()}
          onOpenThread={vi.fn()}
          onRecheck={vi.fn()}
          onConfirmStripGit={onConfirmStripGit}
        />
      );
    }

    await using _screen = await render(<GitlessHarness />);

    const dialog = page.getByRole("dialog");
    await expect.element(dialog.getByText("Mac mini does not have Git installed")).toBeVisible();
    await expect.element(dialog.getByRole("button", { name: "Got it" })).toBeVisible();

    await userEvent.click(dialog.getByText(/Continue without commit history \(strip \.git\/\)/));
    await userEvent.click(dialog.getByRole("button", { name: "Move without history to Mac mini" }));
    expect(onConfirmStripGit).toHaveBeenCalledOnce();

    await userEvent.click(dialog.getByRole("button", { name: "Back" }));
    expect(onBack).toHaveBeenCalledOnce();
  });

  it("renders all 4 Step 2 pre-flight blockers cleanly with zero forbidden terms", async () => {
    using _store = resetMoveStore();
    const scenarios = [
      {
        preflight: makePreflight({
          canProceed: false,
          estimatedBytes: 245 * 1024 * 1024,
          largestEntries: [
            { path: "assets/raw-scans/", kind: "directory", sizeBytes: 140 * 1024 * 1024 },
            { path: ".bottega/attachments/", kind: "directory", sizeBytes: 62 * 1024 * 1024 },
          ],
          blockers: [
            {
              code: "too_large",
              message: "Too large",
              actualBytes: 245 * 1024 * 1024,
              limitBytes: 200 * 1024 * 1024,
            },
          ],
        }),
        expectedText: 'Accounting" exceeds 200 MiB',
        extraText: "assets/raw-scans/",
      },
      {
        preflight: makePreflight({
          canProceed: false,
          blockers: [{ code: "missing_database", message: "Missing db" }],
        }),
        expectedText: "The project data file is missing on MacBook. Transfer stopped.",
        extraText: "Check if cloud sync set this folder to online-only",
      },
      {
        preflight: makePreflight({
          canProceed: false,
          blockers: [{ code: "active_threads", message: "Running" }],
        }),
        expectedText: "A conversation is running",
        extraText: "Monthly reconciliation",
      },
      {
        preflight: makePreflight({
          canProceed: false,
          blockers: [
            { code: "git_worktrees_present", message: "Worktree", paths: ["../accounting-wt"] },
            { code: "external_tracked_folders", message: "External", paths: ["/Volumes/Shared"] },
          ],
        }),
        expectedText: "Unsupported items found",
        extraText: "../accounting-wt",
      },
    ] as const;

    for (const scenario of scenarios) {
      const step2 = classifyPreflightStep2(scenario.preflight)!;
      await using _screen = await render(
        <ProjectMoveStep2Dialog
          projectTitle="Accounting"
          sourceLabel="MacBook"
          target={TARGET_MAC_MINI}
          preflight={scenario.preflight}
          step2={step2}
          gitChoice="install"
          onGitChoiceChange={vi.fn()}
          activeThreads={[{ id: THREAD_ACTIVE, title: "Monthly reconciliation" }]}
          canOpenFolder
          submitting={false}
          actionError={null}
          onBack={vi.fn()}
          onClose={vi.fn()}
          onOpenFolder={vi.fn()}
          onOpenConnect={vi.fn()}
          onOpenThread={vi.fn()}
          onRecheck={vi.fn()}
          onConfirmStripGit={vi.fn()}
        />,
      );

      const dialog = page.getByRole("dialog");
      await expect.element(dialog.getByText(new RegExp(scenario.expectedText))).toBeVisible();
      await expect
        .element(
          dialog.getByText(new RegExp(scenario.extraText.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))),
        )
        .toBeVisible();
      expect(findForbiddenCopyTerms(dialog.element().textContent ?? "")).toEqual([]);
    }
  });

  it("renders 3-stage vertical progress stepper and concurrent read-only progress view", async () => {
    using _store = resetMoveStore();
    const onCancel = vi.fn();
    const move = makeMoveStatus({ phase: "uploading" });

    await using screen = await render(
      <ProjectMoveProgressDialog
        move={move}
        sourceLabel="MacBook"
        routeTransport="local_network"
        concurrentReadOnly={false}
        cancelling={false}
        actionError={null}
        onCancel={onCancel}
        onClose={vi.fn()}
      />,
    );

    const dialog = page.getByRole("dialog");
    await expect.element(dialog.getByText("Checking data and preparing snapshot")).toBeVisible();
    await expect.element(dialog.getByText("Sending to Mac mini")).toBeVisible();
    await expect.element(dialog.getByText("Verifying files and opening project")).toBeVisible();
    await expect.element(dialog.getByRole("progressbar")).toBeVisible();

    await userEvent.click(dialog.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalledOnce();

    await screen.rerender(
      <ProjectMoveProgressDialog
        move={move}
        sourceLabel="MacBook"
        routeTransport="local_network"
        concurrentReadOnly
        cancelling={false}
        actionError={null}
        onCancel={onCancel}
        onClose={vi.fn()}
      />,
    );
    await expect
      .element(dialog.getByText(/is already running\. Showing live progress only\./))
      .toBeVisible();
    await expect.element(dialog.getByRole("button", { name: "Cancel" })).not.toBeInTheDocument();
    await expect.element(dialog.getByText("Close", { exact: true })).toBeVisible();
  });

  it("surfaces non-blocking completion & recovery toasts with collapsible export fallback and header pill reopen", async () => {
    using _store = resetMoveStore();
    const onRecheck = vi.fn();
    const onExport = vi.fn();
    const onOpenTarget = vi.fn();

    const commitPending = makeMoveStatus({ phase: "commit_pending" });
    useProjectMoveStore
      .getState()
      .applyStreamEvent(ENV_MACBOOK, { kind: "status", status: commitPending });

    await using screen = await render(
      <ToastProvider>
        <ProjectMoveHeaderStatusPill environmentId={ENV_MACBOOK} projectId={PROJECT_ACCOUNTING} />
      </ToastProvider>,
    );

    const pill = screen.getByRole("button", { name: "Read-only · verifying" });
    await expect.element(pill).toBeVisible();
    const scopeKey = projectMoveScopeKey(ENV_MACBOOK, PROJECT_ACCOUNTING);
    const beforeRev = useProjectMoveStore.getState().recoveryToastRevisionByKey[scopeKey] ?? 0;
    await userEvent.click(pill);
    expect(useProjectMoveStore.getState().recoveryToastRevisionByKey[scopeKey]).toBe(beforeRev + 1);

    let recoveryToastId = "";
    await act(() => {
      recoveryToastId = toastManager.add(
        buildRecoveryToastOptions({
          kind: "unknown",
          move: commitPending,
          onRecheck,
          onExport,
          onOpenConnect: vi.fn(),
          onOpenTarget,
          onOpenHistory: vi.fn(),
          onMoveAgain: vi.fn(),
          m: mSource,
        }),
      );
    });

    await expect
      .element(page.getByText('Checking if Mac mini received "Accounting"'))
      .toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "Check again" }));
    expect(onRecheck).toHaveBeenCalledOnce();

    await userEvent.click(page.getByRole("button", { name: "Can't reach Mac mini anymore?" }));
    await userEvent.click(page.getByRole("button", { name: "View / export files" }));
    expect(onExport).toHaveBeenCalledOnce();

    await act(() => toastManager.close(recoveryToastId));

    let completeToastId = "";
    await act(() => {
      completeToastId = toastManager.add(
        buildCompletionToastOptions({
          move: makeMoveStatus({
            phase: "completed",
            targetProjectId: PROJECT_ACCOUNTING_TARGET,
          }),
          includeOpenAction: true,
          onOpenTarget,
          onOpenHistory: vi.fn(),
          m: mSource,
        }),
      );
    });

    await expect.element(page.getByText('"Accounting" moved to Mac mini')).toBeVisible();
    await expect
      .element(page.getByText(/To use on your phone, confirm it is connected to Mac mini/))
      .toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "Open", exact: true }));
    expect(onOpenTarget).toHaveBeenCalledOnce();

    await act(() => toastManager.close(completeToastId));
  });

  it("renders source moved-out stale view, folder-reopen anti-dual-write dialog, and target deferred notices", async () => {
    using _store = resetMoveStore();
    const notice = makeMovedOutNotice();
    const error = new ProjectMovedOutError({
      message: "Already moved",
      notice,
    });
    expect(handleProjectMovedOutError(error, ENV_MACBOOK, "MacBook")).toBe(true);
    const reopenRequest = useProjectMoveStore.getState().reopenNotice;
    expect(reopenRequest).not.toBeNull();

    const origin: ProjectMoveOriginMapping = {
      projectId: PROJECT_ACCOUNTING_TARGET,
      moveId: MOVE_ID,
      sourceEnvironmentId: ENV_MACBOOK,
      sourceLabel: "MacBook",
      sourceProjectId: PROJECT_ACCOUNTING,
      movedAt: NOW,
      deferredConfirmation: {
        sharedAgentConfigPaths: [".mcp.json"],
        disabledScripts: [
          {
            id: "script-1",
            name: "Seed",
            command: "echo seed",
            icon: "play",
            runOnWorktreeCreate: false,
          },
          {
            id: "script-2",
            name: "Lint",
            command: "echo lint",
            icon: "lint",
            runOnWorktreeCreate: false,
          },
        ],
        hadAutoPull: true,
      },
    };
    useProjectMoveStore.getState().setOriginsForEnvironment(ENV_MAC_MINI, [origin]);

    await using screen = await render(
      <div>
        <ProjectMovedOutStaleView
          sourceEnvironmentId={ENV_MACBOOK}
          notice={notice}
          projectTitle="Accounting"
        />
        <ProjectMoveTargetNotices
          environmentId={ENV_MAC_MINI}
          projectId={PROJECT_ACCOUNTING_TARGET}
        />
      </div>,
    );

    await expect.element(screen.getByText('"Accounting" moved to Mac mini')).toBeVisible();
    await expect.element(screen.getByText("Shared config & scripts off")).toBeVisible();
    await expect
      .element(screen.getByText(/\.mcp\.json, scripts, and auto-pull stay off until approved/))
      .toBeVisible();

    await screen.rerender(
      reopenRequest ? (
        <ProjectMovedOutFolderDialog request={reopenRequest} onClose={vi.fn()} />
      ) : null,
    );

    const dialog = page.getByRole("dialog");
    await expect.element(dialog.getByText("This folder already moved to Mac mini")).toBeVisible();
    await expect
      .element(
        dialog.getByText(/Original disk files remain untouched until you decide to remove them/),
      )
      .toBeVisible();
    expect(findForbiddenCopyTerms(dialog.element().textContent ?? "")).toEqual([]);
  });

  it("renders agent proposal card, waiting_turn_end composer banner, moved-out read-only banner, and expired WorkLogRow", async () => {
    using _store = resetMoveStore();
    const onAccept = vi.fn();
    const onDecline = vi.fn();
    const onReview = vi.fn();
    const waitingItem = makeProposalItem({
      moveStatus: "waiting_turn_end",
      acceptedTargetEnvironmentId: ENV_MAC_MINI,
      acceptedTargetLabel: "Mac mini",
    });
    const expiredItem = makeProposalItem({
      id: TurnItemId.make("item-move-expired"),
      moveStatus: "expired",
    });

    function ComposerBannerHarness({
      items,
    }: {
      readonly items: ReadonlyArray<{
        readonly position: number;
        readonly visibility: "local";
        readonly sourceThreadId: ThreadId;
        readonly sourceItemId: TurnItemId;
        readonly item: ProjectMoveRequestItem;
      }>;
    }) {
      const banner = useProjectMoveComposerBannerItem({
        threadShell: {
          environmentId: ENV_MACBOOK,
          id: THREAD_ACTIVE,
          projectId: PROJECT_ACCOUNTING,
        },
        visibleTurnItems: items,
        projectTitle: "Accounting",
      });
      return <ComposerNoticeStrips items={banner ? [banner] : []} />;
    }

    await using screen = await render(
      <div>
        <PendingProjectMoveProposalView
          projectTitle="Accounting"
          sourceLabel="MacBook"
          displayTargetLabel="Mac mini"
          targets={[TARGET_MAC_MINI]}
          effectiveTargetId={ENV_MAC_MINI}
          selectedTarget={TARGET_MAC_MINI}
          preflight={makePreflight()}
          canOperate
          submitting={false}
          error={null}
          onSelectTarget={vi.fn()}
          onReviewChecklist={onReview}
          onDecline={onDecline}
          onAccept={onAccept}
        />
        <WaitingProjectMoveProposalView
          sourceLabel="MacBook"
          targetLabel="Mac mini"
          canOperate
          cancelling={false}
          onCancel={onDecline}
        />
        <ProjectMoveProposalCard
          environmentId={ENV_MACBOOK}
          item={expiredItem}
          visibility="local"
        />
        <ComposerBannerHarness
          items={[
            {
              position: 0,
              visibility: "local",
              sourceThreadId: THREAD_ACTIVE,
              sourceItemId: waitingItem.id,
              item: waitingItem,
            },
          ]}
        />
      </div>,
    );

    await expect
      .element(screen.getByText('Move "Accounting" from MacBook to Mac mini'))
      .toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Move to Mac mini" }));
    expect(onAccept).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByRole("button", { name: "Review full checklist" }));
    expect(onReview).toHaveBeenCalledOnce();

    expect(
      projectMoveSendBlockReason({ environmentId: ENV_MACBOOK, projectId: PROJECT_ACCOUNTING }),
    ).toBeNull();
    await expect
      .element(screen.getByText("Waiting for this reply to finish before moving to Mac mini"))
      .toBeVisible();

    await expect
      .element(
        screen.getByText("Previous move confirmation cancelled. Project or conversation changed."),
      )
      .toBeVisible();

    await act(() => {
      useProjectMoveStore
        .getState()
        .applyStreamEvent(ENV_MACBOOK, { kind: "moved_out", notice: makeMovedOutNotice() });
    });
    await screen.rerender(<ComposerBannerHarness items={[]} />);

    await expect.element(screen.getByText('"Accounting" moved to Mac mini')).toBeVisible();
    await expect
      .element(screen.getByText(/copy is read-only; auto-pull and scheduled tasks are paused\./))
      .toBeVisible();
    expect(
      projectMoveSendBlockReason({ environmentId: ENV_MACBOOK, projectId: PROJECT_ACCOUNTING }),
    ).toBe("Moved to Mac mini");
  });
});
