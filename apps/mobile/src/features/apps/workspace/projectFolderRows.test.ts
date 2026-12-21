/**
 * [INPUT]: Synthetic project scopes, thread shells, pending tasks, and operate permissions.
 * [OUTPUT]: Unit coverage for folder status dots, hidden counts, new-thread target selection, and list item equality.
 * [POS]: Logic tests beside projectFolderRows.ts for mobile Chats and sidebar folders.
 * [PROTOCOL]: Update this header when making changes.
 */

import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import {
  CommandId,
  EnvironmentId,
  MessageId,
  ProjectId,
  ProviderInstanceId,
  RunId,
  ThreadId,
} from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { scopedProjectKey } from "../../../lib/scopedEntities";
import type { PendingNewTask } from "../../../state/use-pending-new-tasks";
import { makeThreadShellFixture } from "../../../test-fixtures";
import type { HomeProjectScope } from "../../home/homeThreadList";
import {
  buildThreadListItems,
  buildThreadListListItems,
  threadListListItemsAreEqual,
  type ProjectFolderListItem,
} from "../../threads/threadList";
import {
  buildProjectFolderRows,
  resolvePreferredProjectFolderKey,
  resolveProjectFolderDot,
  resolveProjectFolderNewThreadProject,
} from "./projectFolderRows";

const ENV_A = EnvironmentId.make("env-a");
const ENV_B = EnvironmentId.make("env-b");
const PROVIDER_ID = ProviderInstanceId.make("codex");

function makeProject(
  input: Partial<EnvironmentProject> & Pick<EnvironmentProject, "environmentId" | "id" | "title">,
): EnvironmentProject {
  return {
    workspaceRoot: `/workspaces/${input.id}`,
    repositoryIdentity: null,
    defaultModelSelection: null,
    scripts: [],
    createdAt: "2026-06-01T00:00:00.000Z",
    updatedAt: "2026-06-01T00:00:00.000Z",
    ...input,
  };
}

function makeScope(
  key: string,
  projects: readonly EnvironmentProject[],
  options?: { readonly archived?: boolean; readonly pinned?: boolean },
): HomeProjectScope {
  const representative = projects[0]!;
  return {
    key,
    title: representative.title,
    representative,
    projects,
    projectRefs: projects.map((project) => ({
      environmentId: project.environmentId,
      projectId: project.id,
    })),
    pinned: options?.pinned ?? false,
    archived: options?.archived ?? false,
  };
}

function makeThread(
  overrides: Partial<EnvironmentThreadShell> & Pick<EnvironmentThreadShell, "id">,
): EnvironmentThreadShell {
  return makeThreadShellFixture({
    environmentId: ENV_A,
    projectId: ProjectId.make("proj-a"),
    title: String(overrides.id),
    modelSelection: { instanceId: PROVIDER_ID, model: "gpt-5.4" },
    lastVisitedAt: "2026-06-01T10:10:00.000Z",
    latestRun: {
      runId: RunId.make(`run-${overrides.id}`),
      status: "completed",
      requestedAt: "2026-06-01T10:00:00.000Z",
      startedAt: "2026-06-01T10:00:00.000Z",
      completedAt: "2026-06-01T10:05:00.000Z",
      assistantMessageId: null,
    },
    ...overrides,
  });
}

function makeDraftTask(input: {
  readonly key: string;
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
}): PendingNewTask {
  return {
    kind: "draft",
    key: input.key,
    environmentId: input.environmentId,
    projectId: input.projectId,
    projectTitle: undefined,
    projectCwd: undefined,
    title: "Draft prompt",
    createdAt: "2026-06-01T10:12:00.000Z",
    draftKey: `new-task:${input.key}`,
    draft: {
      text: "Draft prompt",
      attachments: [],
    },
  };
}

function makeQueuedPendingTask(input: {
  readonly key: string;
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly threadId: ThreadId;
}): PendingNewTask {
  const messageId = MessageId.make(`msg-${input.key}`);
  const commandId = CommandId.make(`cmd-${input.key}`);
  const creation = {
    projectId: input.projectId,
    projectTitle: "Alpha",
    projectCwd: "/workspaces/proj-a",
    workspaceMode: "local" as const,
    branch: null,
    worktreePath: null,
  };
  return {
    kind: "pending",
    key: input.key,
    environmentId: input.environmentId,
    projectId: input.projectId,
    projectTitle: "Alpha",
    projectCwd: "/workspaces/proj-a",
    branch: null,
    title: "Queued prompt",
    createdAt: "2026-06-01T10:13:00.000Z",
    creation,
    message: {
      messageId,
      commandId,
      environmentId: input.environmentId,
      threadId: input.threadId,
      text: "Queued prompt",
      attachments: [],
      runtimeMode: "full-access" as const,
      interactionMode: "default" as const,
      modelSelection: { instanceId: PROVIDER_ID, model: "gpt-5.4" },
      createdAt: "2026-06-01T10:13:00.000Z",
      creation,
    },
  };
}

describe("resolveProjectFolderDot", () => {
  const runningRuntime = {
    status: "running" as const,
    activeRunId: null,
    providerInstanceId: PROVIDER_ID,
    providerName: "Codex",
    lastError: null,
    updatedAt: "2026-06-01T10:05:00.000Z",
  };

  it("picks the highest-priority status and stays quiet for idle or waiting threads", () => {
    const idle = makeThread({ id: ThreadId.make("idle") });
    const working = makeThread({ id: ThreadId.make("working"), runtime: runningRuntime });
    const preparing = makeThread({
      id: ThreadId.make("preparing"),
      runtime: { ...runningRuntime, status: "preparing" },
    });
    const remoteWorking = makeThread({ id: ThreadId.make("remote"), remoteWorking: true });
    const unread = makeThread({
      id: ThreadId.make("unread"),
      lastVisitedAt: "2026-06-01T10:01:00.000Z",
    });
    const waitingWithUnread = makeThread({
      id: ThreadId.make("waiting"),
      lastVisitedAt: "2026-06-01T10:01:00.000Z",
      runtime: { ...runningRuntime, status: "idle" },
    });
    const unseenFailed = makeThread({
      id: ThreadId.make("failed"),
      lastVisitedAt: "2026-06-01T10:01:00.000Z",
      runtime: { ...runningRuntime, status: "failed", lastError: "boom" },
      latestRun: {
        runId: RunId.make("run-failed"),
        status: "failed",
        requestedAt: "2026-06-01T10:00:00.000Z",
        startedAt: "2026-06-01T10:00:00.000Z",
        completedAt: "2026-06-01T10:05:00.000Z",
        assistantMessageId: null,
      },
    });
    const seenFailed = makeThread({
      ...unseenFailed,
      id: ThreadId.make("seen-failed"),
      lastVisitedAt: "2026-06-01T10:06:00.000Z",
    });
    const approval = makeThread({ id: ThreadId.make("approval"), hasPendingApprovals: true });
    const input = makeThread({ id: ThreadId.make("input"), hasPendingUserInput: true });
    const request = makeThread({ id: ThreadId.make("request"), pendingGuestMessageCount: 1 });
    const limited = makeThread({
      id: ThreadId.make("limited"),
      runtime: { ...runningRuntime, status: "failed", lastErrorClass: "usage_limit" },
    });

    expect(resolveProjectFolderDot([])).toBeNull();
    expect(resolveProjectFolderDot([idle, waitingWithUnread, seenFailed])).toBeNull();
    expect(resolveProjectFolderDot([idle, working])).toBe("working");
    expect(resolveProjectFolderDot([idle, preparing])).toBe("working");
    expect(resolveProjectFolderDot([idle, remoteWorking])).toBe("working");
    expect(resolveProjectFolderDot([working, unread])).toBe("unread");
    expect(resolveProjectFolderDot([unread, unseenFailed])).toBe("failed");
    expect(resolveProjectFolderDot([unseenFailed, approval])).toBe("attention");
    expect(resolveProjectFolderDot([unseenFailed, input])).toBe("attention");
    expect(resolveProjectFolderDot([unseenFailed, request])).toBe("attention");
    expect(resolveProjectFolderDot([unseenFailed, limited])).toBe("attention");
  });
});

describe("resolveProjectFolderNewThreadProject", () => {
  const checkoutA = makeProject({
    environmentId: ENV_A,
    id: ProjectId.make("proj-a"),
    title: "App",
  });
  const checkoutB = makeProject({
    environmentId: ENV_B,
    id: ProjectId.make("proj-b"),
    title: "App",
  });
  const scope = makeScope("repo:app", [checkoutA, checkoutB]);
  const checkoutBKey = scopedProjectKey(ENV_B, checkoutB.id);

  it("prefers the active draft or open thread checkout when eligible and falls back otherwise", () => {
    expect(
      resolveProjectFolderNewThreadProject({
        scope,
        preferredProjectKey: checkoutBKey,
        canOperate: () => true,
      }),
    ).toBe(checkoutB);

    // Falls back to an operable checkout when the preferred checkout's environment cannot operate.
    expect(
      resolveProjectFolderNewThreadProject({
        scope,
        preferredProjectKey: checkoutBKey,
        canOperate: (id) => id === ENV_A,
      }),
    ).toBe(checkoutA);

    // Skips an inoperable representative and picks the next eligible checkout in the scope.
    expect(
      resolveProjectFolderNewThreadProject({
        scope,
        preferredProjectKey: null,
        canOperate: (id) => id === ENV_B,
      }),
    ).toBe(checkoutB);
  });

  it("returns undefined for archived, scratch, or non-operable folders", () => {
    expect(
      resolveProjectFolderNewThreadProject({
        scope: makeScope("repo:archived", [checkoutA], { archived: true }),
        canOperate: () => true,
      }),
    ).toBeUndefined();

    const scratch = makeProject({
      environmentId: ENV_A,
      id: ProjectId.make("scratch"),
      title: "No project",
      isScratch: true,
    });
    expect(
      resolveProjectFolderNewThreadProject({
        scope: makeScope("scratch", [scratch]),
        canOperate: () => true,
      }),
    ).toBeUndefined();

    expect(
      resolveProjectFolderNewThreadProject({
        scope,
        canOperate: () => false,
      }),
    ).toBeUndefined();
  });
});

describe("resolvePreferredProjectFolderKey", () => {
  const checkoutA = makeProject({
    environmentId: ENV_A,
    id: ProjectId.make("proj-a"),
    title: "App",
  });
  const checkoutB = makeProject({
    environmentId: ENV_B,
    id: ProjectId.make("proj-b"),
    title: "App",
  });
  const scope = makeScope("repo:app", [checkoutA, checkoutB]);
  const checkoutBKey = scopedProjectKey(ENV_B, checkoutB.id);
  const draftB = makeDraftTask({
    key: "draft-task:b",
    environmentId: ENV_B,
    projectId: checkoutB.id,
  });
  const queuedB = makeQueuedPendingTask({
    key: "pending-task:b",
    environmentId: ENV_B,
    projectId: checkoutB.id,
    threadId: ThreadId.make("queued-b"),
  });

  it("keeps a second checkout selected for an empty draft absent from pendingTasks", () => {
    const emptyDraftKey = resolvePreferredProjectFolderKey({
      activeNewTask: { pendingKey: "draft-task:empty", projectKey: checkoutBKey },
      openThreadKey: `${ENV_A}:parent-thread`,
      openThreadProjectKey: scopedProjectKey(ENV_A, checkoutA.id),
      pendingTasks: [],
    });
    expect(emptyDraftKey).toBe(checkoutBKey);
    expect(
      resolveProjectFolderNewThreadProject({
        scope,
        preferredProjectKey: emptyDraftKey,
        canOperate: () => true,
      }),
    ).toBe(checkoutB);

    // An active draft waiting for a project does not leak a background thread's checkout.
    expect(
      resolvePreferredProjectFolderKey({
        activeNewTask: { pendingKey: null, projectKey: null },
        openThreadKey: `${ENV_A}:parent-thread`,
        openThreadProjectKey: scopedProjectKey(ENV_A, checkoutA.id),
        pendingTasks: [draftB],
      }),
    ).toBeNull();
  });

  it("prefers the open thread's own checkout over a parent row and falls back to queued pending creations", () => {
    // Open delegated thread on ENV_B resolves to checkoutB even when its listed parent is on ENV_A.
    const delegatedKey = resolvePreferredProjectFolderKey({
      activeNewTask: null,
      openThreadKey: `${ENV_B}:delegated-child`,
      openThreadProjectKey: checkoutBKey,
      pendingTasks: [],
    });
    expect(delegatedKey).toBe(checkoutBKey);
    expect(
      resolveProjectFolderNewThreadProject({
        scope,
        preferredProjectKey: delegatedKey,
        canOperate: () => true,
      }),
    ).toBe(checkoutB);

    // Queued offline creation with no thread shell yet still resolves from pendingTasks.
    expect(
      resolvePreferredProjectFolderKey({
        activeNewTask: null,
        openThreadKey: `${ENV_B}:queued-b`,
        openThreadProjectKey: null,
        pendingTasks: [queuedB],
      }),
    ).toBe(checkoutBKey);

    expect(
      resolvePreferredProjectFolderKey({
        activeNewTask: null,
        openThreadKey: null,
        openThreadProjectKey: null,
        pendingTasks: [draftB],
      }),
    ).toBeNull();
  });
});

describe("buildProjectFolderRows", () => {
  const project = makeProject({ environmentId: ENV_A, id: ProjectId.make("proj-a"), title: "App" });
  const scope = makeScope("repo:app", [project]);
  const running = {
    status: "running" as const,
    activeRunId: null,
    providerInstanceId: PROVIDER_ID,
    providerName: "Codex",
    lastError: null,
    updatedAt: "2026-06-01T10:05:00.000Z",
  };
  const unreadThread = makeThread({
    id: ThreadId.make("t-unread"),
    lastVisitedAt: "2026-06-01T10:01:00.000Z",
  });
  const workingThread = makeThread({
    id: ThreadId.make("t-working"),
    runtime: running,
  });
  const draft = makeDraftTask({ key: "draft-task:1", environmentId: ENV_A, projectId: project.id });

  const baseItems = buildThreadListListItems({
    items: [unreadThread, workingThread].map((thread) => ({
      thread,
      variant: "card" as const,
      snoozed: false,
      pinned: false,
      wokeAt: null,
      isLast: false,
    })),
    pendingTasks: [draft],
  });

  it("computes hiddenCount and dot from hidden children only and notifies recycler equality", () => {
    const expandedRows = buildProjectFolderRows({
      items: baseItems,
      scopes: [scope],
      collapsedProjectGroups: [],
      selectedThreadKey: null,
      selectedPendingKey: null,
    });
    const expandedHeader = expandedRows[0] as ProjectFolderListItem;
    expect(expandedHeader).toMatchObject({
      type: "project-folder",
      expanded: true,
      hiddenCount: 0,
      dot: null,
    });

    const collapsedAllHidden = buildProjectFolderRows({
      items: baseItems,
      scopes: [scope],
      collapsedProjectGroups: [scope.key],
      selectedThreadKey: null,
      selectedPendingKey: null,
    });
    const collapsedHeader = collapsedAllHidden[0] as ProjectFolderListItem;
    expect(collapsedHeader).toMatchObject({
      type: "project-folder",
      expanded: false,
      hiddenCount: 3,
      dot: "unread",
    });

    // Selecting the unread thread reveals it beneath the collapsed folder, leaving working + draft hidden.
    const collapsedWithUnreadSelected = buildProjectFolderRows({
      items: baseItems,
      scopes: [scope],
      collapsedProjectGroups: [scope.key],
      selectedThreadKey: `${ENV_A}:${unreadThread.id}`,
      selectedPendingKey: null,
    });
    const selectedHeader = collapsedWithUnreadSelected[0] as ProjectFolderListItem;
    expect(selectedHeader).toMatchObject({
      type: "project-folder",
      expanded: false,
      hiddenCount: 2,
      dot: "working",
    });

    // Recycler equality must detect dot and hiddenCount changes.
    expect(threadListListItemsAreEqual(collapsedHeader, selectedHeader)).toBe(false);
    expect(
      threadListListItemsAreEqual(collapsedHeader, { ...collapsedHeader, dot: "working" }),
    ).toBe(false);
    expect(
      threadListListItemsAreEqual(collapsedHeader, { ...collapsedHeader, hiddenCount: 2 }),
    ).toBe(false);
    expect(threadListListItemsAreEqual(collapsedHeader, { ...collapsedHeader })).toBe(true);
  });

  it("keeps snoozed and settled members of a pinned group inside their shelves", () => {
    const group = { id: "grp-1", name: "Release" };
    const pinnedMember = makeThread({
      id: ThreadId.make("t-pinned"),
      group,
      pinnedAt: "2026-06-01T10:05:00.000Z",
    });
    const activeSibling = makeThread({
      id: ThreadId.make("t-active-sibling"),
      group,
    });
    const snoozedMember = makeThread({
      id: ThreadId.make("t-snoozed"),
      group,
      snoozedUntil: "2026-06-02T10:00:00.000Z",
    });
    const settledMember = makeThread({
      id: ThreadId.make("t-settled"),
      group,
      settledOverride: "settled",
    });
    const ungroupedActive = makeThread({
      id: ThreadId.make("t-active"),
    });
    const layout = buildThreadListItems({
      threads: [pinnedMember, activeSibling, snoozedMember, settledMember, ungroupedActive],
      environmentId: null,
      searchQuery: "",
      now: "2026-06-01T10:10:00.000Z",
      sortActiveBySend: true,
      snoozedShelfExpanded: true,
      settledShelfExpanded: true,
      toggledGroupKeys: new Set(["snoozed:grp-1", "settled:grp-1"]),
      singleRowGroups: false,
    });
    const items = buildThreadListListItems({
      items: layout.items,
      pendingTasks: [],
      snoozedCount: layout.snoozedCount,
      snoozedShelfExpanded: true,
      snoozedShelfHeaderIndex: layout.snoozedShelfHeaderIndex,
      settledCount: layout.settledCount,
      settledShelfExpanded: true,
      settledShelfHeaderIndex: layout.settledShelfHeaderIndex,
      groupHeadings: layout.groupHeadings,
    });
    const rows = buildProjectFolderRows({
      items,
      scopes: [scope],
      collapsedProjectGroups: [],
      selectedThreadKey: null,
      selectedPendingKey: null,
    });

    expect(rows.map((row) => row.key)).toEqual([
      "group:pinned:grp-1",
      `thread:${ENV_A}:t-active-sibling`,
      `thread:${ENV_A}:t-pinned`,
      "project-folder:repo:app",
      `thread:${ENV_A}:t-active`,
      "snoozed-shelf",
      "group:snoozed:grp-1",
      `thread:${ENV_A}:t-snoozed`,
      "settled-shelf",
      "group:settled:grp-1",
      `thread:${ENV_A}:t-settled`,
    ]);
  });

  it("places single-row active groups in their project folder and cross-project groups in their primary member's folder without splitting", () => {
    const projectB = makeProject({
      environmentId: ENV_B,
      id: ProjectId.make("proj-b"),
      title: "Backend",
    });
    const scopeB = makeScope("repo:backend", [projectB]);
    const singleProjectGroup = { id: "grp-single", name: "Mobile UI" };
    const crossProjectGroup = { id: "grp-cross", name: "Checkout Launch" };
    const pinnedGroup = { id: "grp-pinned", name: "Pinned Release" };
    const settledGroup = { id: "grp-settled", name: "Done Sprint" };

    const layout = buildThreadListItems({
      threads: [
        // Single-project active group with 1 active + 1 settled (must stay in proj-a, never split to Settled)
        makeThread({
          id: ThreadId.make("s-1"),
          group: singleProjectGroup,
          projectId: project.id,
          hasPendingApprovals: true,
          createdAt: "2026-06-01T09:00:00.000Z",
        }),
        makeThread({
          id: ThreadId.make("s-2"),
          group: singleProjectGroup,
          projectId: project.id,
          settledOverride: "settled",
          settledAt: "2026-06-01T09:30:00.000Z",
          createdAt: "2026-06-01T09:10:00.000Z",
        }),
        // Cross-project active group: earliest/primary member is in proj-b, newer member is in proj-a
        makeThread({
          id: ThreadId.make("c-origin"),
          group: crossProjectGroup,
          environmentId: ENV_B,
          projectId: projectB.id,
          createdAt: "2026-06-01T08:00:00.000Z",
          settledOverride: "settled",
          settledAt: "2026-06-01T08:30:00.000Z",
        }),
        makeThread({
          id: ThreadId.make("c-active"),
          group: crossProjectGroup,
          environmentId: ENV_A,
          projectId: project.id,
          createdAt: "2026-06-01T09:50:00.000Z",
        }),
        // Pinned group with active + snoozed + settled stays only in Pinned (never enters folders or shelves)
        makeThread({
          id: ThreadId.make("p-1"),
          group: pinnedGroup,
          pinnedAt: "2026-06-01T10:00:00.000Z",
        }),
        makeThread({
          id: ThreadId.make("p-2"),
          group: pinnedGroup,
          snoozedUntil: "2026-06-02T10:00:00.000Z",
        }),
        makeThread({
          id: ThreadId.make("p-3"),
          group: pinnedGroup,
          settledOverride: "settled",
        }),
        // Fully settled group stays in Settled shelf as 1 row
        makeThread({
          id: ThreadId.make("d-1"),
          group: settledGroup,
          settledOverride: "settled",
          settledAt: "2026-06-01T07:00:00.000Z",
        }),
      ],
      environmentId: null,
      searchQuery: "",
      now: "2026-06-01T10:10:00.000Z",
      sortActiveBySend: true,
      snoozedShelfExpanded: true,
      settledShelfExpanded: true,
    });
    const items = buildThreadListListItems({
      items: layout.items,
      pendingTasks: [],
      snoozedCount: layout.snoozedCount,
      snoozedShelfExpanded: true,
      snoozedShelfHeaderIndex: layout.snoozedShelfHeaderIndex,
      settledCount: layout.settledCount,
      settledShelfExpanded: true,
      settledShelfHeaderIndex: layout.settledShelfHeaderIndex,
      groupHeadings: layout.groupHeadings,
    });

    const expanded = buildProjectFolderRows({
      items,
      scopes: [scope, scopeB],
      collapsedProjectGroups: [],
      selectedThreadKey: null,
      selectedPendingKey: null,
    });
    expect(expanded.map((row) => row.key)).toEqual([
      "group:pinned:grp-pinned",
      "project-folder:repo:app",
      "group:active:grp-single",
      "project-folder:repo:backend",
      "group:active:grp-cross",
      "settled-shelf",
      "group:settled:grp-settled",
    ]);
    expect(expanded.find((row) => row.key === "group:active:grp-single")).toMatchObject({
      inProjectFolder: true,
    });
    expect(expanded.find((row) => row.key === "group:active:grp-cross")).toMatchObject({
      inProjectFolder: true,
    });

    // Collapsing proj-a counts the hidden group row and propagates its approval dot to the folder header.
    const collapsed = buildProjectFolderRows({
      items,
      scopes: [scope, scopeB],
      collapsedProjectGroups: [scope.key],
      selectedThreadKey: null,
      selectedPendingKey: null,
    });
    expect(collapsed.find((row) => row.key === "project-folder:repo:app")).toMatchObject({
      expanded: false,
      hiddenCount: 1,
      dot: "attention",
    });
    expect(collapsed.some((row) => row.key === "group:active:grp-single")).toBe(false);

    // Selecting any member of the hidden group reveals its group row beneath the collapsed folder.
    const collapsedWithSelectedMember = buildProjectFolderRows({
      items,
      scopes: [scope, scopeB],
      collapsedProjectGroups: [scope.key],
      selectedThreadKey: `${ENV_A}:s-2`,
      selectedPendingKey: null,
    });
    expect(
      collapsedWithSelectedMember.find((row) => row.key === "project-folder:repo:app"),
    ).toMatchObject({
      expanded: false,
      hiddenCount: 0,
      dot: null,
    });
    expect(
      collapsedWithSelectedMember.find((row) => row.key === "group:active:grp-single"),
    ).toMatchObject({
      inProjectFolder: true,
    });
  });
});
