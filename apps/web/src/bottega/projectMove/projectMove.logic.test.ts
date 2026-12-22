/**
 * [INPUT]: Pure project move logic helpers and synthetic environment, preflight, status, thread, and error fixtures.
 * [OUTPUT]: Unit tests for target eligibility (Connect non-passthrough), scratch exclusion, Step 2 blocker classification, progress stepper mapping, recovery state classification, skipped path summaries, dangling thread links, and forbidden copy checks.
 * [POS]: Fast unit coverage for `apps/web/src/bottega/projectMove/projectMove.logic.ts` and `projectMoveMenu.ts`.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  EnvironmentId,
  IsoDateTime,
  ProjectId,
  ProjectMoveId,
  ProjectMovedOutError,
  ThreadId,
  type PeerLinkSummary,
  type ProjectMovePreflightResult,
  type ProjectMoveStatus,
} from "@t3tools/contracts";
import * as Option from "effect/Option";
import { mSource } from "gt-react";
import { describe, expect, it } from "vite-plus/test";

import {
  classifyPreflightStep2,
  classifyRecoveryKind,
  extractProjectMovedOutNotice,
  filterMovableProjects,
  findForbiddenCopyTerms,
  formatMiB,
  hasLiveThreadInEnvironment,
  mapProjectMovePhaseToStepper,
  resolveLiveThreadId,
  resolveProjectMoveTargets,
  summarizeSkippedItems,
  type ProjectMoveTargetEnvironmentInput,
} from "./projectMove.logic";
import { buildProjectMoveContextMenuItems } from "./projectMoveMenu";

const ENV_MACBOOK = EnvironmentId.make("env-macbook");
const ENV_MAC_MINI = EnvironmentId.make("env-mac-mini");
const ENV_OFFICE = EnvironmentId.make("env-office");
const ENV_BACKUP = EnvironmentId.make("env-backup");
const ENV_NAS = EnvironmentId.make("env-nas");
const ENV_OLD_AIR = EnvironmentId.make("env-old-air");

function makeEnv(
  overrides: Partial<ProjectMoveTargetEnvironmentInput> & {
    readonly environmentId: EnvironmentId;
    readonly label: string;
    readonly supportsProjectMove?: boolean;
    readonly lanRoute?: boolean;
  },
): ProjectMoveTargetEnvironmentInput {
  const { supportsProjectMove = true, lanRoute = false, ...rest } = overrides;
  return {
    entry: {
      enabled: true,
      alternateRoutes: lanRoute
        ? ([
            {
              target: {
                _tag: "BearerConnectionTarget",
                connectionId: "lan-1",
                label: rest.label,
                httpBaseUrl: "http://192.168.1.20:3773",
                wsBaseUrl: "ws://192.168.1.20:3773",
              },
              profile: Option.none(),
            },
          ] as unknown as NonNullable<
            ProjectMoveTargetEnvironmentInput["entry"]["alternateRoutes"]
          >)
        : [],
    },
    connection: { phase: "connected" },
    serverConfig: {
      environment: {
        environmentId: rest.environmentId,
        label: rest.label,
        platform: { os: "darwin", arch: "arm64", machine: "mac" },
        capabilities: { projectMove: supportsProjectMove },
      },
    } as unknown as ProjectMoveTargetEnvironmentInput["serverConfig"],
    relayManaged: !lanRoute,
    ...rest,
  };
}

describe("resolveProjectMoveTargets", () => {
  it("classifies ready, offline, read-only, disconnected, and update-needed targets without Connect passthrough", () => {
    const environments: ProjectMoveTargetEnvironmentInput[] = [
      makeEnv({ environmentId: ENV_MACBOOK, label: "MacBook", lanRoute: true }),
      makeEnv({ environmentId: ENV_MAC_MINI, label: "Mac mini", lanRoute: true }),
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
      writableEnvironmentIds: new Set([ENV_MACBOOK, ENV_MAC_MINI, ENV_BACKUP, ENV_OLD_AIR]),
      sourcePeerLinks: peerLinks,
    });

    expect(targets.map((t) => [t.environmentId, t.availability, t.selectable])).toEqual([
      [ENV_MAC_MINI, "ready", true],
      [ENV_OFFICE, "offline", false],
      [ENV_BACKUP, "read_only", false],
      [ENV_NAS, "disconnected", false],
      [ENV_OLD_AIR, "unsupported_version", false],
    ]);

    const mini = targets.find((t) => t.environmentId === ENV_MAC_MINI)!;
    expect(mini.routeTransport).toBe("local_network");
    expect(mini.isThisWindow).toBe(true);

    const backup = targets.find((t) => t.environmentId === ENV_BACKUP)!;
    expect(backup.readOnlyBySourceLink).toBe(true);
  });

  it("blocks targets where the initiating client lacks direct write permission even when connected", () => {
    const targets = resolveProjectMoveTargets({
      sourceEnvironmentId: ENV_MACBOOK,
      primaryEnvironmentId: ENV_MACBOOK,
      environments: [
        makeEnv({ environmentId: ENV_MACBOOK, label: "MacBook" }),
        makeEnv({ environmentId: ENV_MAC_MINI, label: "Mac mini" }),
      ],
      writableEnvironmentIds: new Set([ENV_MACBOOK]),
    });

    expect(targets).toHaveLength(1);
    expect(targets[0]?.availability).toBe("read_only");
    expect(targets[0]?.selectable).toBe(false);
    expect(targets[0]?.readOnlyBySourceLink).toBe(false);
  });

  it("keeps discovered Connect machines that are not directly connected disabled instead of traversing", () => {
    const targets = resolveProjectMoveTargets({
      sourceEnvironmentId: ENV_MACBOOK,
      primaryEnvironmentId: ENV_MACBOOK,
      environments: [makeEnv({ environmentId: ENV_MACBOOK, label: "MacBook" })],
      writableEnvironmentIds: new Set([ENV_MACBOOK]),
      discoveredConnectMachines: [
        { environmentId: ENV_MAC_MINI, label: "Mac mini", online: true },
        { environmentId: ENV_OFFICE, label: "Office iMac", online: false },
      ],
    });

    expect(targets.map((t) => [t.environmentId, t.availability, t.selectable])).toEqual([
      [ENV_OFFICE, "offline", false],
      [ENV_MAC_MINI, "disconnected", false],
    ]);
  });
});

describe("filterMovableProjects & buildProjectMoveContextMenuItems", () => {
  it("excludes scratch projects and builds single vs multi-computer source menus", () => {
    const scratchOnly = filterMovableProjects([{ id: "p-scratch", isScratch: true }]);
    expect(scratchOnly).toHaveLength(0);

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
            id: ProjectId.make("p-acct"),
            title: "Accounting",
            workspaceRoot: "/Users/alex/Projects/accounting",
            isScratch: false,
          } as never,
        ],
      },
      resolve: mSource,
    });
    expect(single).toHaveLength(1);
    expect(single[0]?.label).toBe("Move to another computer");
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
    expect(multi).toHaveLength(1);
    expect(multi[0]?.children).toHaveLength(3);
    expect(multi[0]?.children?.[0]?.header).toBe(true);
    expect(multi[0]?.children?.[1]?.label).toBe("MacBook · Travel notes");
    expect(multi[0]?.children?.[2]?.label).toBe("Mac mini · Travel notes");
  });
});

describe("classifyPreflightStep2", () => {
  const basePreflight: Pick<ProjectMovePreflightResult, "blockers" | "requiresGitChoice"> = {
    blockers: [],
    requiresGitChoice: false,
  };

  it("returns null when ready and prioritizes hard blockers before No Git choice", () => {
    expect(classifyPreflightStep2(basePreflight)).toBeNull();
    expect(classifyPreflightStep2({ blockers: [], requiresGitChoice: true })?.kind).toBe("gitless");
    expect(
      classifyPreflightStep2({
        blockers: [
          { code: "too_large", message: "Too big", actualBytes: 300e6, limitBytes: 200e6 },
        ],
        requiresGitChoice: true,
      })?.kind,
    ).toBe("too_large");
    expect(
      classifyPreflightStep2({
        blockers: [{ code: "missing_database", message: "Missing data" }],
        requiresGitChoice: false,
      })?.kind,
    ).toBe("missing_database");
    expect(
      classifyPreflightStep2({
        blockers: [{ code: "active_threads", message: "Running", count: 1 }],
        requiresGitChoice: false,
      })?.kind,
    ).toBe("active_threads");
    expect(
      classifyPreflightStep2({
        blockers: [
          { code: "external_tracked_folders", message: "Ext", paths: ["~/Documents/shared"] },
          { code: "external_open_artifact", message: "OA", paths: ["~/Desktop/budget.artifact"] },
        ],
        requiresGitChoice: false,
      })?.kind,
    ).toBe("structure");
    const conn = classifyPreflightStep2({
      blockers: [{ code: "target_read_only", message: "Read only" }],
      requiresGitChoice: false,
    });
    expect(conn?.kind).toBe("connection");
    expect(conn?.requiresConnectSettings).toBe(true);
  });
});

describe("mapProjectMovePhaseToStepper & classifyRecoveryKind", () => {
  it("maps phases across the 3-step timeline and computes transfer progress", () => {
    const baseStatus: Pick<
      ProjectMoveStatus,
      "phase" | "totalBytes" | "chunkSize" | "uploadedChunks" | "totalChunks"
    > = {
      phase: "fencing",
      totalBytes: 64 * 1024 * 1024,
      chunkSize: 8 * 1024 * 1024,
      uploadedChunks: 0,
      totalChunks: 8,
    };

    expect(mapProjectMovePhaseToStepper({ ...baseStatus, phase: "fencing" }).activeIndex).toBe(0);
    expect(mapProjectMovePhaseToStepper({ ...baseStatus, phase: "staging" }).activeIndex).toBe(0);

    const uploading = mapProjectMovePhaseToStepper({
      ...baseStatus,
      phase: "uploading",
      uploadedChunks: 6,
      totalChunks: 8,
    });
    expect(uploading.activeIndex).toBe(1);
    expect(uploading.percent).toBe(75);
    expect(formatMiB(uploading.uploadedBytes)).toBe("48.0 MiB");

    expect(
      mapProjectMovePhaseToStepper({ ...baseStatus, phase: "commit_pending" }).activeIndex,
    ).toBe(2);
    expect(mapProjectMovePhaseToStepper({ ...baseStatus, phase: "finalizing" }).activeIndex).toBe(
      2,
    );
  });

  it("classifies recovery outcomes accurately", () => {
    expect(
      classifyRecoveryKind({
        phase: "commit_pending",
        cancelRequested: false,
        lastErrorCode: null,
      }),
    ).toBe("unknown");
    expect(
      classifyRecoveryKind({ phase: "cancelling", cancelRequested: true, lastErrorCode: null }),
    ).toBe("cancelling");
    expect(
      classifyRecoveryKind({
        phase: "commit_pending",
        cancelRequested: false,
        lastErrorCode: "link_revoked",
      }),
    ).toBe("revoked");
    expect(
      classifyRecoveryKind({ phase: "cancelled", cancelRequested: true, lastErrorCode: null }),
    ).toBe("aborted");
    expect(
      classifyRecoveryKind({ phase: "completed", cancelRequested: true, lastErrorCode: null }),
    ).toBe("committed");
  });
});

describe("summarizeSkippedItems", () => {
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
});

describe("dangling thread link checks", () => {
  it("accepts only live non-deleted threads on the current environment", () => {
    const threadOnMini = ThreadId.make("thread-mini-1");
    const deletedOnMini = ThreadId.make("thread-mini-deleted");
    const threadOnMacBook = ThreadId.make("thread-macbook-1");

    const shells = [
      { environmentId: ENV_MAC_MINI, id: threadOnMini, deletedAt: null },
      { environmentId: ENV_MAC_MINI, id: deletedOnMini, deletedAt: "2026-12-20T00:00:00.000Z" },
      { environmentId: ENV_MACBOOK, id: threadOnMacBook, deletedAt: null },
    ];

    expect(hasLiveThreadInEnvironment(ENV_MAC_MINI, threadOnMini, shells)).toBe(true);
    expect(resolveLiveThreadId(ENV_MAC_MINI, threadOnMini, shells)).toBe(threadOnMini);
    expect(hasLiveThreadInEnvironment(ENV_MAC_MINI, deletedOnMini, shells)).toBe(false);
    expect(hasLiveThreadInEnvironment(ENV_MAC_MINI, threadOnMacBook, shells)).toBe(false);
    expect(resolveLiveThreadId(ENV_MAC_MINI, ThreadId.make("thread-missing"), shells)).toBeNull();
  });
});

describe("extractProjectMovedOutNotice & copy hygiene", () => {
  it("extracts MovedOutProjectNotice from direct and wrapped ProjectMovedOutError values", () => {
    const notice = {
      projectId: ProjectId.make("p-acct"),
      workspaceRoot: "/Users/alex/Projects/accounting",
      moveId: ProjectMoveId.make("pm_123"),
      targetEnvironmentId: ENV_MAC_MINI,
      targetLabel: "Mac mini",
      targetProjectId: ProjectId.make("p-acct-mini"),
      movedAt: IsoDateTime.make("2026-12-21T10:00:00.000Z"),
    };
    const err = new ProjectMovedOutError({
      notice,
      message: "Project has already moved to Mac mini.",
    });

    expect(extractProjectMovedOutNotice(err)).toEqual(notice);
    expect(extractProjectMovedOutNotice({ cause: err })).toEqual(notice);
    expect(extractProjectMovedOutNotice(new Error("Generic error"))).toBeNull();
  });

  it("detects forbidden internal terms so user-facing copy stays clean", () => {
    expect(findForbiddenCopyTerms('Move "Accounting" from MacBook to Mac mini')).toEqual([]);
    expect(
      findForbiddenCopyTerms("Checking SQLite WAL over PeerLink for moveId and tableId"),
    ).toEqual(["WAL", "PeerLink", "moveId", "tableId", "SQLite"]);
  });
});
