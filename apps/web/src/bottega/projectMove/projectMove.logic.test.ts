/**
 * [INPUT]: Pure project move logic helpers, stream reducer, Zustand store, and synthetic environment/preflight/status/error fixtures.
 * [OUTPUT]: Unit tests for strict same-account target eligibility, scratch exclusion, Step 2 blocker classification, chunk-accurate progress, healthy vs recovery classification, single-batch stream reduction & reconnect reconciliation, and localized error hygiene.
 * [POS]: Fast unit coverage for `apps/web/src/bottega/projectMove/projectMove.logic.ts`, `projectMoveStore.ts`, and `projectMoveMenu.ts`.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  EnvironmentId,
  IsoDateTime,
  ProjectId,
  ThreadId,
  TurnItemId,
} from "@t3tools/contracts/baseSchemas";
import {
  ProjectMoveError,
  ProjectMoveId,
  ProjectMovedOutError,
  type ProjectMoveErrorCode,
  type ProjectMovePreflightResult,
  type ProjectMoveStatus,
  type ProjectMoveStreamEvent,
} from "@t3tools/contracts/bottega";
import type { PeerLinkSummary } from "@t3tools/contracts/peerLink";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import { mSource } from "gt-react";
import { describe, expect, it } from "@effect/vitest";

import {
  EMPTY_REDUCED_ENV_PROJECT_MOVE_STATE,
  classifyPreflightStep2,
  classifyRecoveryKind,
  extractProjectMovedOutNotice,
  filterMovableProjects,
  formatMiB,
  formatProjectMoveErrorCode,
  formatProjectMoveErrorMessage,
  isMoveInRecovery,
  mapProjectMovePhaseToStepper,
  reduceProjectMoveStreamEvent,
  resolveProjectMoveTargets,
  summarizeSkippedItems,
  type ProjectMoveTargetEnvironmentInput,
} from "./projectMove.logic";
import { buildProjectMoveContextMenuItems } from "./projectMoveMenu";
import { useProjectMoveStore } from "./projectMoveStore";

const ENV_MACBOOK = EnvironmentId.make("env-macbook");
const ENV_MAC_MINI = EnvironmentId.make("env-mac-mini");
const ENV_OFFICE = EnvironmentId.make("env-office");
const ENV_BACKUP = EnvironmentId.make("env-backup");
const ENV_NAS = EnvironmentId.make("env-nas");
const ENV_OLD_AIR = EnvironmentId.make("env-old-air");
const ENV_OUTSIDE_DIRECT = EnvironmentId.make("env-outside-direct");
const ENV_LOADING_CONFIG = EnvironmentId.make("env-loading-config");
const PROJECT_ACCOUNTING = ProjectId.make("p-acct");
const PROJECT_TARGET = ProjectId.make("p-acct-mini");
const MOVE_ID = ProjectMoveId.make("pm_123");
const NOW = IsoDateTime.make("2026-12-21T10:00:00.000Z");

const FORBIDDEN_COPY_TERMS = [
  "WAL",
  "PeerLink",
  "moveId",
  "tableId",
  "workspaceRoot",
  "SQLite",
  "repositoryIdentity",
  "canonicalKey",
  "preflight",
] as const;

function findForbiddenCopyTerms(text: string): ReadonlyArray<string> {
  return FORBIDDEN_COPY_TERMS.filter((term) => new RegExp(`\\b${term}\\b`, "i").test(text));
}

function makeEnv(
  overrides: Partial<ProjectMoveTargetEnvironmentInput> & {
    readonly environmentId: EnvironmentId;
    readonly label: string;
    readonly supportsProjectMove?: boolean;
  },
): ProjectMoveTargetEnvironmentInput {
  const { supportsProjectMove = true, ...rest } = overrides;
  return {
    entry: { enabled: true },
    connection: { phase: "connected" },
    serverConfig: {
      environment: {
        environmentId: rest.environmentId,
        label: rest.label,
        platform: { os: "darwin", arch: "arm64", machine: "mac" },
        capabilities: { projectMove: supportsProjectMove },
      },
    } as unknown as ProjectMoveTargetEnvironmentInput["serverConfig"],
    relayManaged: true,
    ...rest,
  };
}

function makeStatus(overrides: Partial<ProjectMoveStatus> = {}): ProjectMoveStatus {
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
    uploadedChunks: 0,
    totalChunks: 8,
    targetProjectId: null,
    lastError: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

describe("resolveProjectMoveTargets", () => {
  it("classifies verified same-account targets, excludes outside direct-only hosts, and requires confirmed serverConfig", () => {
    const environments: ProjectMoveTargetEnvironmentInput[] = [
      makeEnv({ environmentId: ENV_MACBOOK, label: "MacBook", relayManaged: false }),
      makeEnv({ environmentId: ENV_MAC_MINI, label: "Mac mini", relayManaged: false }),
      makeEnv({
        environmentId: ENV_OFFICE,
        label: "Office iMac",
        connection: { phase: "offline" },
      }),
      makeEnv({ environmentId: ENV_BACKUP, label: "Backup server" }),
      makeEnv({
        environmentId: ENV_NAS,
        label: "Home NAS",
        entry: { enabled: false },
        connection: { phase: "offline" },
      }),
      makeEnv({
        environmentId: ENV_OLD_AIR,
        label: "Old MacBook Air",
        supportsProjectMove: false,
      }),
      makeEnv({
        environmentId: ENV_LOADING_CONFIG,
        label: "Initializing Mac",
        serverConfig: null,
      }),
      // Saved direct-only computer outside the signed-in Connect account must never appear.
      makeEnv({
        environmentId: ENV_OUTSIDE_DIRECT,
        label: "Teammate Direct Host",
        relayManaged: false,
      }),
    ];

    const peerLinks: PeerLinkSummary[] = [
      {
        environmentId: ENV_BACKUP,
        label: "Backup server",
        access: "read-only",
      } as PeerLinkSummary,
    ];

    const targets = resolveProjectMoveTargets({
      sourceEnvironmentId: ENV_MACBOOK,
      primaryEnvironmentId: ENV_MAC_MINI,
      environments,
      writableEnvironmentIds: new Set([
        ENV_MACBOOK,
        ENV_MAC_MINI,
        ENV_BACKUP,
        ENV_OLD_AIR,
        ENV_LOADING_CONFIG,
        ENV_OUTSIDE_DIRECT,
      ]),
      sameAccountEnvironmentIds: new Set([
        ENV_MACBOOK,
        ENV_MAC_MINI,
        ENV_OFFICE,
        ENV_BACKUP,
        ENV_NAS,
        ENV_OLD_AIR,
        ENV_LOADING_CONFIG,
      ]),
      sourcePeerLinks: peerLinks,
    });

    expect(targets.map((t) => [t.environmentId, t.availability, t.selectable])).toEqual([
      [ENV_MAC_MINI, "ready", true],
      [ENV_LOADING_CONFIG, "offline", false],
      [ENV_OFFICE, "offline", false],
      [ENV_BACKUP, "read_only", false],
      [ENV_NAS, "disconnected", false],
      [ENV_OLD_AIR, "unsupported_version", false],
    ]);

    expect(targets.some((t) => t.environmentId === ENV_OUTSIDE_DIRECT)).toBe(false);
    expect(targets.find((t) => t.environmentId === ENV_MAC_MINI)?.isThisWindow).toBe(true);
    expect(targets.find((t) => t.environmentId === ENV_BACKUP)?.readOnlyBySourceLink).toBe(true);
  });

  it("admits no targets when Connect same-account discovery is empty or unresolved", () => {
    const targets = resolveProjectMoveTargets({
      sourceEnvironmentId: ENV_MACBOOK,
      primaryEnvironmentId: ENV_MACBOOK,
      environments: [
        makeEnv({ environmentId: ENV_MACBOOK, label: "MacBook", relayManaged: false }),
        makeEnv({ environmentId: ENV_MAC_MINI, label: "Mac mini", relayManaged: false }),
        makeEnv({ environmentId: ENV_OUTSIDE_DIRECT, label: "Other Direct", relayManaged: false }),
      ],
      writableEnvironmentIds: new Set([ENV_MACBOOK, ENV_MAC_MINI, ENV_OUTSIDE_DIRECT]),
      sameAccountEnvironmentIds: new Set(),
    });

    expect(targets).toEqual([]);
  });

  it("blocks targets lacking direct write permission and keeps non-connected discovered machines disabled", () => {
    const readOnlyTargets = resolveProjectMoveTargets({
      sourceEnvironmentId: ENV_MACBOOK,
      primaryEnvironmentId: ENV_MACBOOK,
      environments: [
        makeEnv({ environmentId: ENV_MACBOOK, label: "MacBook" }),
        makeEnv({ environmentId: ENV_MAC_MINI, label: "Mac mini" }),
      ],
      writableEnvironmentIds: new Set([ENV_MACBOOK]),
      sameAccountEnvironmentIds: new Set([ENV_MACBOOK, ENV_MAC_MINI]),
    });

    expect(readOnlyTargets).toHaveLength(1);
    expect(readOnlyTargets[0]?.availability).toBe("read_only");
    expect(readOnlyTargets[0]?.selectable).toBe(false);
    expect(readOnlyTargets[0]?.readOnlyBySourceLink).toBe(false);

    const discoveredTargets = resolveProjectMoveTargets({
      sourceEnvironmentId: ENV_MACBOOK,
      primaryEnvironmentId: ENV_MACBOOK,
      environments: [makeEnv({ environmentId: ENV_MACBOOK, label: "MacBook" })],
      writableEnvironmentIds: new Set([ENV_MACBOOK]),
      sameAccountEnvironmentIds: new Set([ENV_MACBOOK, ENV_MAC_MINI, ENV_OFFICE]),
      discoveredConnectMachines: [
        { environmentId: ENV_MAC_MINI, label: "Mac mini", online: true },
        { environmentId: ENV_OFFICE, label: "Office iMac", online: false },
      ],
    });

    expect(discoveredTargets.map((t) => [t.environmentId, t.availability, t.selectable])).toEqual([
      [ENV_OFFICE, "offline", false],
      [ENV_MAC_MINI, "disconnected", false],
    ]);
  });
});

describe("filterMovableProjects & buildProjectMoveContextMenuItems", () => {
  it("excludes scratch projects and builds single vs multi-computer source menus", () => {
    expect(filterMovableProjects([{ id: "p-scratch", isScratch: true }])).toHaveLength(0);

    expect(
      buildProjectMoveContextMenuItems({
        group: {
          displayName: "Personal",
          memberProjects: [
            {
              environmentId: ENV_MACBOOK,
              id: ProjectId.make("p-scratch"),
              title: "Personal",
              workspaceRoot: "/tmp/scratch",
              isScratch: true,
            } as never,
          ],
        },
        resolve: mSource,
      }),
    ).toEqual([]);

    const single = buildProjectMoveContextMenuItems({
      group: {
        displayName: "Accounting",
        memberProjects: [
          {
            environmentId: ENV_MACBOOK,
            id: PROJECT_ACCOUNTING,
            title: "Accounting",
            workspaceRoot: "/Users/alex/Projects/accounting",
            isScratch: false,
          } as never,
        ],
      },
      resolve: mSource,
    });
    expect(single).toHaveLength(1);
    expect(single[0]?.children).toBeUndefined();

    const multi = buildProjectMoveContextMenuItems({
      group: {
        displayName: "Travel notes",
        memberProjects: [
          {
            environmentId: ENV_MACBOOK,
            id: ProjectId.make("p-travel-1"),
            title: "Travel notes",
            workspaceRoot: "/Users/alex/Projects/travel-guide",
            isScratch: false,
          } as never,
          {
            environmentId: ENV_MAC_MINI,
            id: ProjectId.make("p-travel-2"),
            title: "Travel notes",
            workspaceRoot: "/Users/alex/work/travel-guide",
            isScratch: false,
          } as never,
        ],
      },
      resolve: mSource,
      environmentLabelById: new Map([
        [ENV_MACBOOK, "MacBook"],
        [ENV_MAC_MINI, "Mac mini"],
      ]),
    });
    expect(multi[0]?.children).toHaveLength(3);
    expect(multi[0]?.children?.[1]?.label).toBe("MacBook · Travel notes");
    expect(multi[0]?.children?.[2]?.label).toBe("Mac mini · Travel notes");
  });
});

describe("classifyPreflightStep2", () => {
  const cases: ReadonlyArray<{
    readonly name: string;
    readonly input: Pick<ProjectMovePreflightResult, "blockers" | "requiresGitChoice">;
    readonly expectedKind: string | null;
    readonly expectedConnect?: boolean;
  }> = [
    {
      name: "ready",
      input: { blockers: [], requiresGitChoice: false },
      expectedKind: null,
    },
    {
      name: "gitless",
      input: { blockers: [], requiresGitChoice: true },
      expectedKind: "gitless",
    },
    {
      name: "too_large overrides gitless",
      input: {
        blockers: [
          { code: "too_large", message: "Too big", actualBytes: 300e6, limitBytes: 200e6 },
        ],
        requiresGitChoice: true,
      },
      expectedKind: "too_large",
    },
    {
      name: "too_many_entries separates from byte size limit",
      input: {
        blockers: [{ code: "too_many_entries", message: "Too many files", count: 120_000 }],
        requiresGitChoice: false,
      },
      expectedKind: "too_many_entries",
    },
    {
      name: "workspace_not_found classifies as source_unavailable, not connection",
      input: {
        blockers: [{ code: "workspace_not_found", message: "Missing workspace" }],
        requiresGitChoice: false,
      },
      expectedKind: "source_unavailable",
      expectedConnect: false,
    },
    {
      name: "already_moved_out classifies as source_unavailable",
      input: {
        blockers: [{ code: "already_moved_out", message: "Moved" }],
        requiresGitChoice: false,
      },
      expectedKind: "source_unavailable",
    },
    {
      name: "missing_database",
      input: {
        blockers: [{ code: "missing_database", message: "Missing data" }],
        requiresGitChoice: false,
      },
      expectedKind: "missing_database",
    },
    {
      name: "active_threads",
      input: {
        blockers: [{ code: "active_threads", message: "Running", count: 1 }],
        requiresGitChoice: false,
      },
      expectedKind: "active_threads",
    },
    {
      name: "structure",
      input: {
        blockers: [
          { code: "external_tracked_folders", message: "Ext", paths: ["~/Documents/shared"] },
          { code: "external_open_artifact", message: "OA", paths: ["~/Desktop/budget.artifact"] },
        ],
        requiresGitChoice: false,
      },
      expectedKind: "structure",
    },
    {
      name: "target_read_only requires connect settings",
      input: {
        blockers: [{ code: "target_read_only", message: "Read only" }],
        requiresGitChoice: false,
      },
      expectedKind: "connection",
      expectedConnect: true,
    },
  ];

  it("classifies every blocker category accurately", () => {
    for (const testCase of cases) {
      const result = classifyPreflightStep2(testCase.input);
      expect(result?.kind ?? null, testCase.name).toBe(testCase.expectedKind);
      if (testCase.expectedConnect !== undefined) {
        expect(result?.requiresConnectSettings, testCase.name).toBe(testCase.expectedConnect);
      }
    }
  });
});

describe("mapProjectMovePhaseToStepper, isMoveInRecovery & classifyRecoveryKind", () => {
  it("calculates uploaded bytes from chunkSize clamped to totalBytes", () => {
    const nineMiB = 9 * 1024 * 1024;
    const eightMiB = 8 * 1024 * 1024;

    const afterFirstChunk = mapProjectMovePhaseToStepper({
      phase: "uploading",
      totalBytes: nineMiB,
      chunkSize: eightMiB,
      uploadedChunks: 1,
      totalChunks: 2,
    });
    expect(afterFirstChunk.activeIndex).toBe(1);
    expect(afterFirstChunk.uploadedBytes).toBe(eightMiB);
    expect(formatMiB(afterFirstChunk.uploadedBytes)).toBe("8.0 MiB");
    expect(afterFirstChunk.percent).toBe(89);

    const afterFinalChunk = mapProjectMovePhaseToStepper({
      phase: "uploading",
      totalBytes: nineMiB,
      chunkSize: eightMiB,
      uploadedChunks: 2,
      totalChunks: 2,
    });
    expect(afterFinalChunk.uploadedBytes).toBe(nineMiB);
    expect(afterFinalChunk.percent).toBe(99);
  });

  it("distinguishes healthy commit_pending from genuine recovery and keeps terminal failed unlocked", () => {
    const healthyCommitPending = {
      phase: "commit_pending" as const,
      cancelRequested: false,
      lastError: null,
      lastErrorCode: null,
    };
    expect(isMoveInRecovery(healthyCommitPending)).toBe(false);
    expect(classifyRecoveryKind(healthyCommitPending)).toBeNull();

    const droppedCommitPending = {
      phase: "commit_pending" as const,
      cancelRequested: false,
      lastError: "Connection dropped",
      lastErrorCode: "target_unreachable" as const,
    };
    expect(isMoveInRecovery(droppedCommitPending)).toBe(true);
    expect(classifyRecoveryKind(droppedCommitPending)).toBe("unknown");

    const revokedLocked = {
      phase: "commit_pending" as const,
      cancelRequested: false,
      lastError: "Link revoked",
      lastErrorCode: "link_revoked" as const,
    };
    expect(isMoveInRecovery(revokedLocked)).toBe(true);
    expect(classifyRecoveryKind(revokedLocked)).toBe("revoked");

    const cancelling = {
      phase: "cancelling" as const,
      cancelRequested: true,
      lastError: null,
      lastErrorCode: null,
    };
    expect(isMoveInRecovery(cancelling)).toBe(true);
    expect(classifyRecoveryKind(cancelling)).toBe("cancelling");

    // Terminal failure with a permission error already released the server lock; never classify as locked "revoked".
    const terminalPermissionFailure = {
      phase: "failed" as const,
      cancelRequested: false,
      lastError: "Link revoked",
      lastErrorCode: "link_revoked" as const,
    };
    expect(isMoveInRecovery(terminalPermissionFailure)).toBe(false);
    expect(classifyRecoveryKind(terminalPermissionFailure)).toBe("failed");

    expect(
      classifyRecoveryKind({
        phase: "cancelled",
        cancelRequested: true,
        lastError: null,
        lastErrorCode: null,
      }),
    ).toBe("aborted");
    expect(
      classifyRecoveryKind({
        phase: "completed",
        cancelRequested: true,
        lastError: null,
        lastErrorCode: null,
      }),
    ).toBe("committed");
    expect(
      classifyRecoveryKind({
        phase: "completed",
        cancelRequested: false,
        lastError: null,
        lastErrorCode: null,
      }),
    ).toBeNull();
  });
});

describe("stream reduction & reconnect snapshot reconciliation", () => {
  it.effect(
    "retains completed status when emitted in the same batch as moved_out and reconciles reconnect snapshots",
    () =>
      Effect.gen(function* () {
        const completedStatus = makeStatus({
          phase: "completed",
          targetProjectId: PROJECT_TARGET,
        });
        const notice = {
          projectId: PROJECT_ACCOUNTING,
          workspaceRoot: "/Users/alex/Projects/accounting",
          moveId: MOVE_ID,
          targetEnvironmentId: ENV_MAC_MINI,
          targetLabel: "Mac mini",
          targetProjectId: PROJECT_TARGET,
          movedAt: NOW,
        };

        const batch: ReadonlyArray<ProjectMoveStreamEvent> = [
          { kind: "status", status: completedStatus },
          { kind: "moved_out", notice },
        ];
        const reducedOpt = yield* Stream.fromIterable(batch).pipe(
          Stream.scan(() => EMPTY_REDUCED_ENV_PROJECT_MOVE_STATE, reduceProjectMoveStreamEvent),
          Stream.drop(1),
          Stream.runLast,
        );
        expect(reducedOpt._tag).toBe("Some");
        if (reducedOpt._tag !== "Some") return;

        expect(reducedOpt.value.movedOutByProject[PROJECT_ACCOUNTING]).toEqual(notice);
        expect(reducedOpt.value.terminalByMoveId[MOVE_ID]).toEqual(completedStatus);

        const resetMoveStore = () =>
          useProjectMoveStore.setState({
            activeMovesByKey: {},
            recentTerminalByKey: {},
            acknowledgedTerminalMoveIds: {},
            cancelRequestedByMoveId: {},
            movedOutByKey: {},
            originsByTargetKey: {},
            initiatedMoveById: {},
            pendingProposalByKey: {},
            snapshotTokenByEnv: {},
          });

        resetMoveStore();
        useProjectMoveStore.getState().syncEnvironmentStreamState(ENV_MACBOOK, reducedOpt.value);
        const scopeKey = `${ENV_MACBOOK}:${PROJECT_ACCOUNTING}`;
        expect(useProjectMoveStore.getState().movedOutByKey[scopeKey]).toEqual(notice);
        expect(useProjectMoveStore.getState().recentTerminalByKey[scopeKey]?.phase).toBe(
          "completed",
        );

        // Simulate reconnect snapshot arriving after a waiting proposal started and completed while disconnected.
        const proposalMoveId = ProjectMoveId.make("pm_proposal_reconnect");
        const proposalNotice = { ...notice, moveId: proposalMoveId };
        resetMoveStore();
        useProjectMoveStore.getState().recordPendingProposal({
          sourceEnvironmentId: ENV_MACBOOK,
          projectId: PROJECT_ACCOUNTING,
          threadId: ThreadId.make("thread-1"),
          turnItemId: TurnItemId.make("item-1"),
          targetEnvironmentId: ENV_MAC_MINI,
          targetLabel: "Mac mini",
          projectTitle: "Accounting",
          sourceLabel: "MacBook",
        });
        const proposalReconnect = reduceProjectMoveStreamEvent(
          EMPTY_REDUCED_ENV_PROJECT_MOVE_STATE,
          {
            kind: "snapshot",
            moves: [],
            movedOut: [proposalNotice],
          },
        );
        useProjectMoveStore.getState().syncEnvironmentStreamState(ENV_MACBOOK, proposalReconnect);
        expect(proposalMoveId in useProjectMoveStore.getState().initiatedMoveById).toBe(true);
        expect(useProjectMoveStore.getState().recentTerminalByKey[scopeKey]?.moveId).toBe(
          proposalMoveId,
        );
        expect(useProjectMoveStore.getState().recentTerminalByKey[scopeKey]?.phase).toBe(
          "completed",
        );

        // Late proposal card update after movedOut already arrived also reconciles completion.
        const lateProposalMoveId = ProjectMoveId.make("pm_proposal_late");
        const lateProposalNotice = { ...notice, moveId: lateProposalMoveId };
        resetMoveStore();
        useProjectMoveStore.setState({ movedOutByKey: { [scopeKey]: lateProposalNotice } });
        useProjectMoveStore.getState().recordPendingProposal({
          sourceEnvironmentId: ENV_MACBOOK,
          projectId: PROJECT_ACCOUNTING,
          threadId: ThreadId.make("thread-2"),
          turnItemId: TurnItemId.make("item-2"),
          targetEnvironmentId: ENV_MAC_MINI,
          targetLabel: "Mac mini",
          projectTitle: "Accounting",
          sourceLabel: "MacBook",
        });
        useProjectMoveStore.getState().correlateProposalMove({
          environmentId: ENV_MACBOOK,
          projectId: PROJECT_ACCOUNTING,
          turnItemId: TurnItemId.make("item-2"),
          moveId: lateProposalMoveId,
          targetEnvironmentId: ENV_MAC_MINI,
          targetLabel: "Mac mini",
          projectTitle: "Accounting",
          sourceLabel: "MacBook",
        });
        expect(useProjectMoveStore.getState().recentTerminalByKey[scopeKey]?.moveId).toBe(
          lateProposalMoveId,
        );

        // Observer (not in initiatedMoveById) watching an active move reconciles movedOut on reconnect.
        const observerMoveId = ProjectMoveId.make("pm_observer_1");
        resetMoveStore();
        const observerActive = reduceProjectMoveStreamEvent(EMPTY_REDUCED_ENV_PROJECT_MOVE_STATE, {
          kind: "status",
          status: makeStatus({ moveId: observerMoveId, phase: "uploading" }),
        });
        useProjectMoveStore.getState().syncEnvironmentStreamState(ENV_MACBOOK, observerActive);
        const observerReconnect = reduceProjectMoveStreamEvent(observerActive, {
          kind: "snapshot",
          moves: [],
          movedOut: [{ ...notice, moveId: observerMoveId }],
        });
        useProjectMoveStore.getState().syncEnvironmentStreamState(ENV_MACBOOK, observerReconnect);
        expect(useProjectMoveStore.getState().recentTerminalByKey[scopeKey]?.moveId).toBe(
          observerMoveId,
        );
        expect(useProjectMoveStore.getState().recentTerminalByKey[scopeKey]?.phase).toBe(
          "completed",
        );

        // Cancelling move followed by movedOut snapshot preserves cancelRequested=true (no auto-nav);
        // followed by empty snapshot reconciles as cancelled (aborted), not a fabricated failure.
        const cancelCommitId = ProjectMoveId.make("pm_cancel_commit");
        resetMoveStore();
        useProjectMoveStore.getState().recordInitiatedMove({
          moveId: cancelCommitId,
          sourceEnvironmentId: ENV_MACBOOK,
          projectId: PROJECT_ACCOUNTING,
          projectTitle: "Accounting",
          sourceLabel: "MacBook",
          targetEnvironmentId: ENV_MAC_MINI,
          targetLabel: "Mac mini",
        });
        const cancellingState = reduceProjectMoveStreamEvent(EMPTY_REDUCED_ENV_PROJECT_MOVE_STATE, {
          kind: "status",
          status: makeStatus({
            moveId: cancelCommitId,
            phase: "cancelling",
            cancelRequested: true,
          }),
        });
        useProjectMoveStore.getState().syncEnvironmentStreamState(ENV_MACBOOK, cancellingState);
        const cancelCommitReconnect = reduceProjectMoveStreamEvent(cancellingState, {
          kind: "snapshot",
          moves: [],
          movedOut: [{ ...notice, moveId: cancelCommitId }],
        });
        useProjectMoveStore
          .getState()
          .syncEnvironmentStreamState(ENV_MACBOOK, cancelCommitReconnect);
        expect(useProjectMoveStore.getState().recentTerminalByKey[scopeKey]?.cancelRequested).toBe(
          true,
        );
        expect(
          classifyRecoveryKind(useProjectMoveStore.getState().recentTerminalByKey[scopeKey]!),
        ).toBe("committed");

        const cancelEmptyId = ProjectMoveId.make("pm_cancel_empty");
        resetMoveStore();
        useProjectMoveStore.getState().recordInitiatedMove({
          moveId: cancelEmptyId,
          sourceEnvironmentId: ENV_MACBOOK,
          projectId: PROJECT_ACCOUNTING,
          projectTitle: "Accounting",
          sourceLabel: "MacBook",
          targetEnvironmentId: ENV_MAC_MINI,
          targetLabel: "Mac mini",
        });
        const cancellingEmptyState = reduceProjectMoveStreamEvent(
          EMPTY_REDUCED_ENV_PROJECT_MOVE_STATE,
          {
            kind: "status",
            status: makeStatus({
              moveId: cancelEmptyId,
              phase: "cancelling",
              cancelRequested: true,
            }),
          },
        );
        useProjectMoveStore
          .getState()
          .syncEnvironmentStreamState(ENV_MACBOOK, cancellingEmptyState);
        const cancelEmptyReconnect = reduceProjectMoveStreamEvent(cancellingEmptyState, {
          kind: "snapshot",
          moves: [],
          movedOut: [],
        });
        useProjectMoveStore
          .getState()
          .syncEnvironmentStreamState(ENV_MACBOOK, cancelEmptyReconnect);
        expect(useProjectMoveStore.getState().recentTerminalByKey[scopeKey]?.phase).toBe(
          "cancelled",
        );
        expect(useProjectMoveStore.getState().recentTerminalByKey[scopeKey]?.cancelRequested).toBe(
          true,
        );

        // Same-batch reduction: status(cancelling) + reconnect snapshot reduced BEFORE a single
        // store sync preserves cancelRequested for both movedOut and empty snapshots.
        const batchedCancelMoveId = ProjectMoveId.make("pm_batched_cancel_moved_out");
        resetMoveStore();
        useProjectMoveStore.getState().recordInitiatedMove({
          moveId: batchedCancelMoveId,
          sourceEnvironmentId: ENV_MACBOOK,
          projectId: PROJECT_ACCOUNTING,
          projectTitle: "Accounting",
          sourceLabel: "MacBook",
          targetEnvironmentId: ENV_MAC_MINI,
          targetLabel: "Mac mini",
        });
        const batchedMovedOut = [
          {
            kind: "status" as const,
            status: makeStatus({
              moveId: batchedCancelMoveId,
              phase: "cancelling",
              cancelRequested: true,
            }),
          },
          {
            kind: "snapshot" as const,
            moves: [],
            movedOut: [{ ...notice, moveId: batchedCancelMoveId }],
          },
        ].reduce(reduceProjectMoveStreamEvent, EMPTY_REDUCED_ENV_PROJECT_MOVE_STATE);
        useProjectMoveStore.getState().syncEnvironmentStreamState(ENV_MACBOOK, batchedMovedOut);
        expect(useProjectMoveStore.getState().recentTerminalByKey[scopeKey]?.cancelRequested).toBe(
          true,
        );
        expect(
          classifyRecoveryKind(useProjectMoveStore.getState().recentTerminalByKey[scopeKey]!),
        ).toBe("committed");

        const batchedCancelEmptyId = ProjectMoveId.make("pm_batched_cancel_empty");
        resetMoveStore();
        useProjectMoveStore.getState().recordInitiatedMove({
          moveId: batchedCancelEmptyId,
          sourceEnvironmentId: ENV_MACBOOK,
          projectId: PROJECT_ACCOUNTING,
          projectTitle: "Accounting",
          sourceLabel: "MacBook",
          targetEnvironmentId: ENV_MAC_MINI,
          targetLabel: "Mac mini",
        });
        const batchedEmpty = [
          {
            kind: "status" as const,
            status: makeStatus({
              moveId: batchedCancelEmptyId,
              phase: "cancelling",
              cancelRequested: true,
            }),
          },
          {
            kind: "snapshot" as const,
            moves: [],
            movedOut: [],
          },
        ].reduce(reduceProjectMoveStreamEvent, EMPTY_REDUCED_ENV_PROJECT_MOVE_STATE);
        useProjectMoveStore.getState().syncEnvironmentStreamState(ENV_MACBOOK, batchedEmpty);
        expect(useProjectMoveStore.getState().recentTerminalByKey[scopeKey]?.phase).toBe(
          "cancelled",
        );
        expect(useProjectMoveStore.getState().recentTerminalByKey[scopeKey]?.cancelRequested).toBe(
          true,
        );

        // Previously observed M1 + reconnect batch completing newer M2 must NOT overwrite M2 with M1 failure.
        const olderObservedId = ProjectMoveId.make("pm_older_observed_m1");
        const newerCompletedId = ProjectMoveId.make("pm_newer_completed_m2");
        resetMoveStore();
        const olderActiveState = reduceProjectMoveStreamEvent(
          EMPTY_REDUCED_ENV_PROJECT_MOVE_STATE,
          {
            kind: "status",
            status: makeStatus({ moveId: olderObservedId, phase: "uploading" }),
          },
        );
        useProjectMoveStore.getState().syncEnvironmentStreamState(ENV_MACBOOK, olderActiveState);
        const reconnectWithNewerM2 = [
          {
            kind: "snapshot" as const,
            moves: [],
            movedOut: [{ ...notice, moveId: newerCompletedId }],
          },
          {
            kind: "status" as const,
            status: makeStatus({
              moveId: newerCompletedId,
              phase: "completed",
              targetProjectId: PROJECT_TARGET,
            }),
          },
        ].reduce(reduceProjectMoveStreamEvent, olderActiveState);
        useProjectMoveStore
          .getState()
          .syncEnvironmentStreamState(ENV_MACBOOK, reconnectWithNewerM2);
        expect(useProjectMoveStore.getState().recentTerminalByKey[scopeKey]?.moveId).toBe(
          newerCompletedId,
        );
        expect(useProjectMoveStore.getState().recentTerminalByKey[scopeKey]?.phase).toBe(
          "completed",
        );
        expect(olderObservedId in useProjectMoveStore.getState().acknowledgedTerminalMoveIds).toBe(
          true,
        );
        expect(newerCompletedId in useProjectMoveStore.getState().acknowledgedTerminalMoveIds).toBe(
          false,
        );

        // Retiring superseded terminal IDs: failed M1 -> retry M2 (without dismissing M1 toast) ->
        // M2 completes & clears -> unrelated stream update never resurrects M1.
        const failedId = ProjectMoveId.make("pm_failed_old");
        const retryId = ProjectMoveId.make("pm_retry_new");
        const otherProjectId = ProjectId.make("proj-other");
        resetMoveStore();
        let streamState = reduceProjectMoveStreamEvent(EMPTY_REDUCED_ENV_PROJECT_MOVE_STATE, {
          kind: "status",
          status: makeStatus({ moveId: failedId, phase: "failed", lastError: "Link revoked" }),
        });
        useProjectMoveStore.getState().syncEnvironmentStreamState(ENV_MACBOOK, streamState);
        expect(useProjectMoveStore.getState().recentTerminalByKey[scopeKey]?.moveId).toBe(failedId);

        streamState = reduceProjectMoveStreamEvent(streamState, {
          kind: "status",
          status: makeStatus({ moveId: retryId, phase: "uploading" }),
        });
        useProjectMoveStore.getState().syncEnvironmentStreamState(ENV_MACBOOK, streamState);
        expect(failedId in streamState.terminalByMoveId).toBe(false);
        expect(failedId in useProjectMoveStore.getState().acknowledgedTerminalMoveIds).toBe(true);

        streamState = reduceProjectMoveStreamEvent(streamState, {
          kind: "status",
          status: makeStatus({
            moveId: retryId,
            phase: "completed",
            targetProjectId: PROJECT_TARGET,
          }),
        });
        streamState = reduceProjectMoveStreamEvent(streamState, {
          kind: "moved_out",
          notice: { ...notice, moveId: retryId },
        });
        useProjectMoveStore.getState().syncEnvironmentStreamState(ENV_MACBOOK, streamState);
        useProjectMoveStore.getState().clearRecentTerminal(scopeKey);

        streamState = reduceProjectMoveStreamEvent(streamState, {
          kind: "status",
          status: makeStatus({
            moveId: ProjectMoveId.make("pm_other"),
            projectId: otherProjectId,
            phase: "uploading",
          }),
        });
        useProjectMoveStore.getState().syncEnvironmentStreamState(ENV_MACBOOK, streamState);
        expect(useProjectMoveStore.getState().recentTerminalByKey[scopeKey]).toBeUndefined();
      }),
  );
});

describe("summarizeSkippedItems, extractProjectMovedOutNotice & error localization", () => {
  it("keeps relative paths only, counts caches separately, and flags App .env files", () => {
    const summary = summarizeSkippedItems([
      { path: "node_modules", reason: "cache_directory" },
      { path: ".bottega/data.db-wal", reason: "runtime_temp" },
      { path: ".env", reason: "env_file" },
      { path: ".bottega/apps/ledger/.env", reason: "env_file", insideApp: true },
      { path: ".claude/settings.local.json", reason: "local_agent_config" },
    ]);

    expect(summary.cacheDirectoryCount).toBe(1);
    expect(summary.hasAppEnvWarning).toBe(true);
    expect(summary.localConfigPaths.map((item) => item.path)).toEqual([
      ".env",
      ".bottega/apps/ledger/.env",
      ".claude/settings.local.json",
    ]);
  });

  it("extracts MovedOutProjectNotice and maps every RPC error code without raw server strings or forbidden terms", () => {
    const notice = {
      projectId: PROJECT_ACCOUNTING,
      workspaceRoot: "/Users/alex/Projects/accounting",
      moveId: MOVE_ID,
      targetEnvironmentId: ENV_MAC_MINI,
      targetLabel: "Mac mini",
      targetProjectId: PROJECT_TARGET,
      movedAt: NOW,
    };
    const movedOutErr = new ProjectMovedOutError({
      notice,
      message: "Project has already moved to Mac mini.",
    });
    expect(extractProjectMovedOutNotice(movedOutErr)).toEqual(notice);
    expect(extractProjectMovedOutNotice({ cause: movedOutErr })).toEqual(notice);
    expect(extractProjectMovedOutNotice(new Error("Generic error"))).toBeNull();

    const allCodes: ReadonlyArray<ProjectMoveErrorCode> = [
      "origin_not_allowed",
      "unauthorized",
      "link_revoked",
      "read_only_link",
      "move_tombstoned",
      "incomplete_chunks",
      "commit_in_progress",
      "move_in_progress",
      "chunk_hash_mismatch",
      "too_large",
      "insufficient_space",
      "invalid_archive",
      "invalid_manifest",
      "not_found",
      "project_not_found",
      "project_move_in_progress",
      "project_moved_out",
      "preflight_stale",
      "preflight_blocked",
      "mcp_forbidden",
      "workspace_modified",
      "target_unsupported_version",
      "target_unreachable",
      "invalid_state",
      "invalid_request",
      "internal_error",
    ];
    for (const code of allCodes) {
      const formatted = formatProjectMoveErrorCode(code, mSource);
      expect(findForbiddenCopyTerms(formatted), code).toEqual([]);
    }

    const rawServerError = new ProjectMoveError({
      code: "preflight_stale",
      message: "Project state changed since preflight; please re-run preflight.",
    });
    const localized = formatProjectMoveErrorMessage(
      { cause: rawServerError },
      mSource,
      "Fallback error.",
    );
    expect(localized).not.toContain("preflight");
    expect(findForbiddenCopyTerms(localized)).toEqual([]);

    const unknownRaw = new Error("SQLite WAL failed over PeerLink during preflight");
    expect(formatProjectMoveErrorMessage(unknownRaw, mSource, "Localized fallback.")).toBe(
      "Localized fallback.",
    );
  });
});
