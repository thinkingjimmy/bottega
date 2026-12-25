/**
 * [INPUT]: Synthetic turn items (artifact notices, Base tool calls, Base table notices), Base table indices, and device service state.
 * [OUTPUT]: Unit tests for shared thread resources and artifact link targets on desktop and mobile.
 * [POS]: Covers deduplication, cross-project isolation, dropped/CTE/running filtering, and device matching in threadPanelResources.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { ProjectId, RunId, ThreadId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import {
  BOTTEGA_BASE_APP_ID,
  BOTTEGA_BASE_TOOLS,
  OpenArtifactId,
} from "@t3tools/contracts/bottega";
import type { DeviceServiceState } from "@t3tools/contracts/device";
import type {
  OrchestrationV2ThreadShell,
  OrchestrationV2TurnItem,
} from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import type { ThreadSubagentOverviewRow } from "../state/threadSubagents.ts";
import { describe, expect, it } from "vite-plus/test";
import { v2Now, v2ThreadId } from "../state/orchestrationV2TestFixtures.ts";
import {
  artifactLinkTarget,
  deriveThreadArtifacts,
  deriveThreadBaseTables,
  deriveThreadDeviceResources,
  deriveThreadSideChats,
  indexKnownBaseTables,
  selectLauncherSubagentRows,
} from "./threadPanelResources.ts";

const runId = RunId.make("run-1");
const baseItem = {
  id: TurnItemId.make("item-1"),
  threadId: v2ThreadId,
  runId,
  nodeId: null,
  providerThreadId: null,
  providerTurnId: null,
  nativeItemRef: null,
  parentItemId: null,
  ordinal: 0,
  status: "completed",
  title: null,
  startedAt: v2Now,
  completedAt: v2Now,
  updatedAt: v2Now,
} as const;

const resolveMessage = ((value: unknown) => (typeof value === "string" ? value : "")) as Parameters<
  typeof deriveThreadArtifacts
>[1];

describe("threadPanelResources", () => {
  it("extracts unique thread artifacts newest-first and collapses repeated artifact ids", () => {
    const rows: ReadonlyArray<{ readonly item: OrchestrationV2TurnItem }> = [
      {
        item: {
          ...baseItem,
          id: TurnItemId.make("art-old"),
          type: "system_notice",
          title: "Third-column redesign v1",
          message: "Published artifact",
          openArtifactId: OpenArtifactId.make("art_design000001"),
          openArtifactType: "design",
        },
      },
      {
        item: {
          ...baseItem,
          id: TurnItemId.make("art-doc"),
          type: "system_notice",
          title: null,
          message: "Published doc",
          openArtifactId: OpenArtifactId.make("art_doc000000001"),
          openArtifactType: "docs",
        },
      },
      {
        item: {
          ...baseItem,
          id: TurnItemId.make("art-new"),
          threadId: ThreadId.make("original-thread"),
          type: "system_notice",
          title: "Third-column redesign v2",
          message: "Updated artifact",
          openArtifactId: OpenArtifactId.make("art_design000001"),
          openArtifactType: "design",
        },
      },
    ];

    expect(artifactLinkTarget(rows, "art_design000001")).toEqual({
      threadId: "original-thread",
      itemId: "art-new",
      type: "design",
      title: "Third-column redesign v2",
    });
    expect(artifactLinkTarget(rows, "art_other000001").itemId).toBe(
      "group-artifact-art_other000001",
    );
    expect(deriveThreadArtifacts(rows, resolveMessage)).toEqual([
      {
        key: "art_design000001",
        itemId: TurnItemId.make("art-new"),
        artifactId: OpenArtifactId.make("art_design000001"),
        artifactType: "design",
        title: "Third-column redesign v2",
      },
      {
        key: "art_doc000000001",
        itemId: TurnItemId.make("art-doc"),
        artifactId: OpenArtifactId.make("art_doc000000001"),
        artifactType: "docs",
        title: "Untitled document",
      },
    ]);
  });

  it("isolates Base tables by project, requires completed calls, and validates against the Base table index", () => {
    const oldProject = ProjectId.make("proj-old");
    const currentProject = ProjectId.make("proj-new");
    const knownTablesByProject = indexKnownBaseTables(
      [
        {
          appId: BOTTEGA_BASE_APP_ID,
          projectId: currentProject,
          baseTables: [
            { name: "Tasks", description: "", pinned: false },
            { name: "release_roadmap", description: "", pinned: false },
          ],
        },
      ],
      currentProject,
    );

    const rows: ReadonlyArray<{ readonly item: OrchestrationV2TurnItem }> = [
      {
        item: {
          ...baseItem,
          id: TurnItemId.make("notice-old-tasks"),
          type: "system_notice",
          message: "Created Tasks",
          baseTable: { projectId: oldProject, name: "Tasks" },
        },
      },
      {
        item: {
          ...baseItem,
          id: TurnItemId.make("tool-internal"),
          type: "dynamic_tool",
          toolName: BOTTEGA_BASE_TOOLS.query,
          input: { sql: "SELECT * FROM _base_views" },
          output: null,
        },
      },
      {
        item: {
          ...baseItem,
          id: TurnItemId.make("tool-running"),
          type: "dynamic_tool",
          status: "running",
          toolName: BOTTEGA_BASE_TOOLS.query,
          input: { sql: "SELECT * FROM pending_table" },
          output: null,
        },
      },
      {
        item: {
          ...baseItem,
          id: TurnItemId.make("tool-failed"),
          type: "dynamic_tool",
          status: "failed",
          toolName: BOTTEGA_BASE_TOOLS.exec,
          input: { sql: "INSERT INTO broken_table VALUES (1)" },
          output: null,
        },
      },
      {
        item: {
          ...baseItem,
          id: TurnItemId.make("tool-cte"),
          type: "dynamic_tool",
          toolName: BOTTEGA_BASE_TOOLS.query,
          input: { sql: "WITH recent AS (SELECT 1) SELECT * FROM recent" },
          output: null,
        },
      },
      {
        item: {
          ...baseItem,
          id: TurnItemId.make("tool-cte-shadow"),
          type: "dynamic_tool",
          toolName: BOTTEGA_BASE_TOOLS.query,
          input: { sql: "WITH Tasks AS (SELECT 1) SELECT * FROM Tasks" },
          output: null,
        },
      },
      {
        item: {
          ...baseItem,
          id: TurnItemId.make("tool-drop"),
          type: "dynamic_tool",
          toolName: BOTTEGA_BASE_TOOLS.exec,
          input: { sql: "DROP TABLE obsolete_table" },
          output: null,
        },
      },
      {
        item: {
          ...baseItem,
          id: TurnItemId.make("tool-roadmap"),
          type: "dynamic_tool",
          toolName: BOTTEGA_BASE_TOOLS.query,
          input: { sql: "SELECT * FROM release_roadmap LIMIT 10" },
          output: null,
        },
      },
      {
        item: {
          ...baseItem,
          id: TurnItemId.make("tool-new-tasks-lower"),
          type: "dynamic_tool",
          toolName: BOTTEGA_BASE_TOOLS.query,
          input: { sql: "SELECT * FROM tasks" },
          output: null,
        },
      },
    ];

    // Newer lowercase query against currentProject's Tasks matches the catalog spelling (`Tasks`)
    // without inheriting oldProject, while `WITH Tasks AS (...)` is ignored as a CTE alias.
    expect(
      deriveThreadBaseTables(rows, {
        projectId: currentProject,
        knownTablesByProject,
      }),
    ).toEqual([
      {
        key: `${currentProject}:tasks`,
        projectId: currentProject,
        tableName: "Tasks",
        route: "table/Tasks",
      },
      {
        key: `${currentProject}:release_roadmap`,
        projectId: currentProject,
        tableName: "release_roadmap",
        route: "table/release_roadmap",
      },
      {
        key: `${oldProject}:tasks`,
        projectId: oldProject,
        tableName: "Tasks",
        route: "table/Tasks",
      },
    ]);

    // A standalone CTE shadowing a real table must not emit a tile.
    expect(
      deriveThreadBaseTables(
        [
          {
            item: {
              ...baseItem,
              id: TurnItemId.make("tool-cte-only"),
              type: "dynamic_tool",
              toolName: BOTTEGA_BASE_TOOLS.query,
              input: { sql: "WITH Tasks AS (SELECT 1) SELECT * FROM Tasks" },
              output: null,
            },
          },
        ],
        {
          projectId: currentProject,
          knownTablesByProject,
        },
      ),
    ).toEqual([]);

    // Structured Base attachment and rowUpdate tools surface their tables; attach_file does not.
    expect(
      deriveThreadBaseTables(
        [
          {
            item: {
              ...baseItem,
              id: TurnItemId.make("tool-attach-file"),
              type: "dynamic_tool",
              toolName: BOTTEGA_BASE_TOOLS.attachFile,
              input: { path: "renders/shot.png" },
              output: {
                id: `${"a".repeat(64)}.png`,
                name: "shot.png",
                type: "image/png",
                size: 64,
              },
            },
          },
          {
            item: {
              ...baseItem,
              id: TurnItemId.make("tool-update-attachments"),
              type: "dynamic_tool",
              toolName: BOTTEGA_BASE_TOOLS.updateAttachments,
              input: { table: "release_roadmap", tableId: "tbl-road", column: "media" },
              output: {
                status: "updated",
                record: {
                  table: "release_roadmap",
                  key: [{ column: "id", storage: "integer", value: 1 }],
                },
              },
            },
          },
          {
            item: {
              ...baseItem,
              id: TurnItemId.make("tool-row-update"),
              type: "dynamic_tool",
              toolName: BOTTEGA_BASE_TOOLS.exec,
              input: { rowUpdate: { table: "tasks", tableId: "tbl-tasks" } },
              output: { status: "conflict" },
            },
          },
        ],
        {
          projectId: currentProject,
          knownTablesByProject,
        },
      ),
    ).toEqual([
      {
        key: `${currentProject}:tasks`,
        projectId: currentProject,
        tableName: "Tasks",
        route: "table/Tasks",
      },
      {
        key: `${currentProject}:release_roadmap`,
        projectId: currentProject,
        tableName: "release_roadmap",
        route: "table/release_roadmap",
      },
    ]);
  });

  it("extracts deduplicated running devices attached to the target thread", () => {
    const state: DeviceServiceState = {
      hosts: [
        {
          id: "local",
          label: "MacBook Pro",
          kind: "local",
          hubInstalled: true,
          agentDeviceInstalled: true,
          platforms: [
            { platform: "ios", available: true },
            { platform: "android", available: true },
          ],
        },
      ],
      hostStatus: "ready",
      hostStatuses: {},
      devices: [
        {
          id: "sim-1",
          hostId: "local",
          platform: "ios",
          name: "iPhone 16 Pro",
          version: "iOS 18.2",
          booted: true,
          physical: false,
        },
      ],
      sessions: [
        {
          hostId: "local",
          deviceId: "sim-1",
          platform: "ios",
          threadId: v2ThreadId,
          openedAt: "2026-12-11T00:00:00Z",
        },
        {
          hostId: "local",
          deviceId: "sim-1",
          platform: "ios",
          threadId: v2ThreadId,
          openedAt: "2026-12-11T00:01:00Z",
        },
        {
          hostId: "local",
          deviceId: "emu-2",
          platform: "android",
          threadId: "other-thread" as typeof v2ThreadId,
          openedAt: "2026-12-11T00:02:00Z",
        },
        {
          hostId: "local",
          deviceId: "emu-3",
          platform: "android",
          threadId: v2ThreadId,
          openedAt: "2026-12-11T00:03:00Z",
        },
      ],
      onboardingCompleted: true,
      agentAccessEnabled: true,
      hubBasePath: "/api/device-hub",
      revision: 1,
    };

    expect(deriveThreadDeviceResources(state, v2ThreadId)).toEqual([
      {
        key: JSON.stringify(["local", "sim-1"]),
        hostId: "local",
        deviceId: "sim-1",
        platform: "ios",
        name: "iPhone 16 Pro",
        version: "iOS 18.2",
        hostLabel: "MacBook Pro",
      },
      {
        key: JSON.stringify(["local", "emu-3"]),
        hostId: "local",
        deviceId: "emu-3",
        platform: "android",
        name: "Android Emulator",
        version: null,
        hostLabel: "MacBook Pro",
      },
    ]);
  });

  it("prioritizes attention-needing and active top-level subagents when capping launcher cards", () => {
    const makeRow = (
      key: string,
      options: {
        depth?: number;
        active?: boolean;
        pendingApproval?: boolean;
      } = {},
    ): ThreadSubagentOverviewRow =>
      ({
        key,
        depth: options.depth ?? 0,
        parentThreadId: v2ThreadId,
        childThreadId: ThreadId.make(key),
        subagent: null,
        rawSubagent: null,
        childShell: options.pendingApproval
          ? ({
              id: ThreadId.make(key),
              status: "running",
              activityRunStatus: "running",
              lineage: { relationshipToParent: "subagent", parentThreadId: v2ThreadId },
              creationSource: "web",
              pendingRuntimeRequest: {
                kind: "approval",
                requestId: "req-1",
                userOnly: false,
              },
              pendingBackgroundTasks: [],
            } as unknown as ThreadSubagentOverviewRow["childShell"])
          : null,
        workflowGroup: null,
        status: options.active ? "running" : "completed",
        active: options.active ?? false,
        subtreeActive: options.active ?? false,
        childCount: 0,
        startedAt: null,
        completedAt: null,
        updatedAt: null,
      }) as ThreadSubagentOverviewRow;

    const rows = [
      makeRow("done-1"),
      makeRow("nested-child", { depth: 1, active: true }),
      makeRow("done-2"),
      makeRow("running-1", { active: true }),
      makeRow("approval-1", { active: true, pendingApproval: true }),
      makeRow("done-3"),
    ];

    expect(selectLauncherSubagentRows(rows, 3).map((row) => row.key)).toEqual([
      "approval-1",
      "running-1",
      "done-1",
    ]);
  });

  it("derives deduplicated side chats ordered by attention, active status, and newest first", () => {
    const makeShell = (
      id: string,
      options: {
        title?: string;
        sideChat?: boolean;
        parentThreadId?: ThreadId | null;
        forkedFromParent?: ThreadId;
        status?: OrchestrationV2ThreadShell["status"];
        activityRunStatus?: OrchestrationV2ThreadShell["activityRunStatus"];
        createdAt?: string;
        pendingRuntimeRequestKind?: "command" | "user_input";
        holdsBackgroundCompletion?: boolean;
      } = {},
    ): OrchestrationV2ThreadShell =>
      ({
        id: ThreadId.make(id),
        title: options.title ?? id,
        status: options.status ?? "completed",
        latestRunId: runId,
        activeRunId: null,
        activityRunStatus: options.activityRunStatus ?? null,
        createdAt: DateTime.makeUnsafe(options.createdAt ?? "2026-12-11T00:00:00Z"),
        updatedAt: DateTime.makeUnsafe(options.createdAt ?? "2026-12-11T00:00:00Z"),
        lineage: {
          sideChat: options.sideChat ?? true,
          parentThreadId:
            options.parentThreadId === undefined ? v2ThreadId : options.parentThreadId,
        },
        forkedFrom: options.forkedFromParent
          ? { type: "run", threadId: options.forkedFromParent, runId }
          : null,
        pendingRuntimeRequest: options.pendingRuntimeRequestKind
          ? { kind: options.pendingRuntimeRequestKind, requestId: "req-1", userOnly: false }
          : null,
        pendingBackgroundTasks: options.holdsBackgroundCompletion
          ? [
              {
                id: "bg-1",
                kind: "command",
                label: "Waiting on timer",
                awaited: true,
                needsUserAction: false,
                startedAt: DateTime.makeUnsafe("2026-12-11T00:03:00Z"),
              },
            ]
          : [],
      }) as unknown as OrchestrationV2ThreadShell;

    const result = deriveThreadSideChats({
      currentThreadId: v2ThreadId,
      liveShells: [
        {
          source: makeShell("sc-older", {
            title: "  Older side chat ",
            createdAt: "2026-12-11T00:01:00Z",
          }),
          hasPendingApprovals: false,
          hasPendingUserInput: false,
          pendingSubagentRequest: null,
        },
        {
          source: makeShell("sc-running", {
            title: "Running side chat",
            status: "running",
            activityRunStatus: "running",
            createdAt: "2026-12-11T00:02:00Z",
          }),
          hasPendingApprovals: false,
          hasPendingUserInput: false,
          pendingSubagentRequest: null,
        },
        {
          source: makeShell("sc-parked-bg", {
            title: "Parked background side chat",
            status: "waiting",
            activityRunStatus: "waiting",
            createdAt: "2026-12-11T00:03:00Z",
            holdsBackgroundCompletion: true,
          }),
          hasPendingApprovals: false,
          hasPendingUserInput: false,
          pendingSubagentRequest: null,
        },
        {
          source: makeShell("sc-hidden", {
            title: "Hidden side chat",
            createdAt: "2026-12-11T00:05:00Z",
          }),
          hasPendingApprovals: false,
          hasPendingUserInput: false,
          pendingSubagentRequest: null,
        },
        {
          source: makeShell("sc-not-sidechat", { sideChat: false }),
          hasPendingApprovals: false,
          hasPendingUserInput: false,
          pendingSubagentRequest: null,
        },
        {
          source: makeShell("sc-other-parent", {
            parentThreadId: ThreadId.make("other-parent"),
          }),
          hasPendingApprovals: false,
          hasPendingUserInput: false,
          pendingSubagentRequest: null,
        },
      ],
      archivedShells: [
        // Duplicate of live shell should be ignored in favor of live copy.
        makeShell("sc-older", {
          title: "Stale archived copy",
          createdAt: "2026-12-11T00:09:00Z",
        }),
        // Archived side chat linked via forkedFrom with pending command approval should sort first.
        makeShell("sc-archived-approval", {
          title: "Archived approval side chat",
          parentThreadId: null,
          forkedFromParent: v2ThreadId,
          createdAt: "2026-12-11T00:00:30Z",
          pendingRuntimeRequestKind: "command",
        }),
        makeShell("sc-newer-done", {
          title: "Newer completed side chat",
          createdAt: "2026-12-11T00:04:00Z",
        }),
      ],
      isThreadHidden: (id) => id === ThreadId.make("sc-hidden"),
    });

    expect(result).toEqual([
      {
        threadId: ThreadId.make("sc-archived-approval"),
        title: "Archived approval side chat",
        status: "completed",
        active: false,
        attention: "approval",
      },
      {
        threadId: ThreadId.make("sc-running"),
        title: "Running side chat",
        status: "running",
        active: true,
        attention: null,
      },
      {
        threadId: ThreadId.make("sc-newer-done"),
        title: "Newer completed side chat",
        status: "completed",
        active: false,
        attention: null,
      },
      {
        threadId: ThreadId.make("sc-parked-bg"),
        title: "Parked background side chat",
        status: "idle",
        active: false,
        attention: null,
      },
      {
        threadId: ThreadId.make("sc-older"),
        title: "Older side chat",
        status: "completed",
        active: false,
        attention: null,
      },
    ]);
  });
});
