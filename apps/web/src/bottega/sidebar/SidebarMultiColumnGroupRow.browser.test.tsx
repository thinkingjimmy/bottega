/**
 * [INPUT]: SidebarMultiColumnGroupRow, Sidebar, real AtomRegistry with seeded environment/shell/config atoms, TooltipProvider, and vitest browser userEvent.
 * [OUTPUT]: Zero-mock browser tests covering single-row click navigation, hover member preview card, hover quick actions, whole-group context menu actions, and full Sidebar integration (non-splitting, Project folders placement, expanded Settled pagination past upstream cutoffs, and classic fallback).
 * [POS]: Browser coverage for apps/web/src/bottega/sidebar/SidebarMultiColumnGroupRow.tsx and its Sidebar.tsx integration.
 * [PROTOCOL]: Update this header when making changes.
 */

import { RegistryContext } from "@effect/atom-react";
import {
  AVAILABLE_CONNECTION_STATE,
  PrimaryConnectionTarget,
  type SupervisorConnectionState,
} from "@t3tools/client-runtime/connection";
import type { EnvironmentCatalogState } from "@t3tools/client-runtime/state/connections";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  EMPTY_SHELL_STATE,
  presentThreadShell,
  type EnvironmentShellState,
} from "@t3tools/client-runtime/state/shell";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { OrchestrationProjectShell } from "@t3tools/contracts/orchestrationProject";
import { OrchestrationV2ThreadShell, type ThreadGroup } from "@t3tools/contracts/orchestrationV2";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { ServerConfig } from "@t3tools/contracts/server";
import { DEFAULT_CLIENT_SETTINGS, type ClientSettings } from "@t3tools/contracts/settings";
import * as Cause from "effect/Cause";
import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import * as Schema from "effect/Schema";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import Sidebar from "~/components/Sidebar";
import { SidebarProvider } from "~/components/ui/sidebar";
import { TooltipProvider } from "~/components/ui/tooltip";
import { environmentCatalog } from "~/connection/catalog";
import { connectionAtomRuntime } from "~/connection/runtime";
import {
  __resetClientSettingsPersistenceForTests,
  __setClientSettingsForTests,
  getClientSettings,
} from "~/hooks/useSettings";
import { environmentSession } from "~/state/session";
import { environmentShell } from "~/state/shell";
import { threadEnvironment } from "~/state/threads";
import { useUiStateStore } from "~/uiStateStore";
import { render } from "../../../test/render";
import {
  multiColumnGroupRowId,
  resolveMultiColumnGroupHeadingStatus,
  type MultiColumnSidebarGroup,
} from "./multiColumnSidebarGroups.logic";
import { SidebarMultiColumnGroupRow } from "./SidebarMultiColumnGroupRow";

const decodeServerConfig = Schema.decodeUnknownSync(ServerConfig);
const decodeProjectShell = Schema.decodeUnknownSync(OrchestrationProjectShell);
const decodeThreadShell = Schema.decodeUnknownSync(OrchestrationV2ThreadShell);

async function useDesktopViewport() {
  const previous = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(1280, 800);
  return {
    [Symbol.asyncDispose]: () => page.viewport(previous.width, previous.height),
  };
}

const NOW = "2026-06-10T12:00:00.000Z";
const ENV_ID = EnvironmentId.make("local");
const PROJECT_A = ProjectId.make("proj-a");
const PROJECT_B = ProjectId.make("proj-b");
const PROVIDER_ID = ProviderInstanceId.make("codex");

interface WireThreadSpec {
  readonly id: string;
  readonly title: string;
  readonly projectId?: ProjectId;
  readonly group?: ThreadGroup | null;
  readonly createdAt?: string;
  readonly updatedAt?: string;
  readonly pinnedAt?: string | null;
  readonly settledOverride?: "settled" | "active" | null;
  readonly settledAt?: string | null;
  readonly snoozedAt?: string | null;
  readonly snoozedUntil?: string | null;
  readonly hasPendingApprovals?: boolean;
}

function makeWireProject(id: ProjectId, title: string): OrchestrationProjectShell {
  return decodeProjectShell({
    id,
    title,
    workspaceRoot: `/projects/${id}`,
    defaultModelSelection: null,
    scripts: [],
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  });
}

function toUtc(value: string | null | undefined): DateTime.Utc | null {
  return value == null ? null : DateTime.makeUnsafe(value);
}

function makeWireThread(spec: WireThreadSpec): OrchestrationV2ThreadShell {
  const id = ThreadId.make(spec.id);
  return decodeThreadShell({
    id,
    projectId: spec.projectId ?? PROJECT_A,
    title: spec.title,
    providerInstanceId: PROVIDER_ID,
    modelSelection: { instanceId: PROVIDER_ID, model: "gpt-5.4" },
    runtimeMode: "full-access",
    interactionMode: "default",
    branch: null,
    worktreePath: null,
    activeProviderThreadId: null,
    lineage: { rootThreadId: id, parentThreadId: null, relationshipToParent: null },
    forkedFrom: null,
    createdBy: "user",
    creationSource: "web",
    latestRunId: null,
    activeRunId: null,
    status: "idle",
    pendingRuntimeRequest: null,
    latestVisibleMessage: null,
    latestUserMessageAt: null,
    hasActionableProposedPlan: false,
    itemCount: 0,
    visibleItemCount: 0,
    createdAt: DateTime.makeUnsafe(spec.createdAt ?? "2026-06-10T09:00:00.000Z"),
    updatedAt: DateTime.makeUnsafe(spec.updatedAt ?? "2026-06-10T10:00:00.000Z"),
    archivedAt: null,
    settledOverride: spec.settledOverride ?? null,
    settledAt: toUtc(spec.settledAt),
    snoozedAt: toUtc(spec.snoozedAt),
    snoozedUntil: toUtc(spec.snoozedUntil),
    pinnedAt: toUtc(spec.pinnedAt),
    group: spec.group ?? null,
    deletedAt: null,
  });
}

function makeShell(spec: WireThreadSpec): EnvironmentThreadShell {
  const presented = presentThreadShell(ENV_ID, makeWireThread(spec));
  return {
    ...presented,
    connectionPhase: "connected",
    hasPendingApprovals: spec.hasPendingApprovals ?? false,
  };
}

function makeGroupModel(
  group: ThreadGroup,
  members: readonly EnvironmentThreadShell[],
  overrides: Partial<MultiColumnSidebarGroup> = {},
): MultiColumnSidebarGroup {
  const section = overrides.section ?? "active";
  return {
    id: multiColumnGroupRowId(group.id),
    group,
    section,
    members,
    activeMemberCount: members.filter((m) => m.settledOverride !== "settled").length,
    snoozedMemberCount: 0,
    settledMemberCount: members.filter((m) => m.settledOverride === "settled").length,
    pullRequestCount: 0,
    headingStatus: resolveMultiColumnGroupHeadingStatus(members, section, {}, NOW),
    wakeAt: null,
    isActive: false,
    isCrossProject: false,
    folderProjectKey: null,
    ...overrides,
  };
}

function createSidebarRegistry(options: {
  readonly projects: readonly OrchestrationProjectShell[];
  readonly threads: readonly OrchestrationV2ThreadShell[];
  readonly threadGroupsEnabled?: boolean;
}) {
  const catalog: EnvironmentCatalogState = {
    isReady: true,
    entries: new Map([
      [
        ENV_ID,
        {
          target: new PrimaryConnectionTarget({
            environmentId: ENV_ID,
            label: "Local",
            httpBaseUrl: "http://127.0.0.1:3773",
            wsBaseUrl: "ws://127.0.0.1:3773",
          }),
          profile: Option.none(),
          enabled: true,
        },
      ],
    ]),
  };
  const connectionState: SupervisorConnectionState = {
    ...AVAILABLE_CONNECTION_STATE,
    desired: true,
    network: "online",
    phase: "connected",
  };
  const serverConfig = decodeServerConfig({
    environment: {
      environmentId: ENV_ID,
      label: "Local",
      platform: { os: "darwin", arch: "arm64", machine: "laptop" },
      serverVersion: "0.1.0",
      capabilities: {},
    },
    auth: {
      policy: "loopback-browser",
      bootstrapMethods: [],
      sessionMethods: [],
      sessionCookieName: "test",
    },
    cwd: "/workspace",
    keybindingsConfigPath: "/workspace/keybindings.json",
    keybindings: [],
    issues: [],
    providers: [],
    availableEditors: [],
    observability: {
      logsDirectoryPath: "/workspace/logs",
      localTracingEnabled: false,
      otlpTracesEnabled: false,
      otlpMetricsEnabled: false,
    },
    settings: {
      threadGroupsEnabled: options.threadGroupsEnabled ?? true,
    },
  });
  const shellSnapshot = {
    schemaVersion: 1,
    snapshotSequence: 1,
    projects: [...options.projects],
    threads: [...options.threads],
    archivedThreads: [],
  };
  const shellState: EnvironmentShellState = {
    ...EMPTY_SHELL_STATE,
    status: "live",
    snapshot: Option.some(shellSnapshot),
    error: Option.none(),
  };

  const skip = { skipInitialRun: true } as const;
  return AtomRegistry.make({
    initialValues: [
      [connectionAtomRuntime, AsyncResult.failure(Cause.die("test-isolated")), skip],
      [environmentCatalog.catalogAtom, AsyncResult.success(catalog), skip],
      [environmentCatalog.networkStatusAtom, AsyncResult.success("online"), skip],
      [environmentCatalog.stateAtom(ENV_ID), AsyncResult.success(connectionState), skip],
      [
        environmentSession.initialConfigAtom(ENV_ID),
        AsyncResult.success(Option.some(serverConfig)),
        skip,
      ],
      [environmentShell.stateAtom(ENV_ID), AsyncResult.success(shellState), skip],
      [threadEnvironment.snapshotAtom(ENV_ID), shellSnapshot, skip],
      [
        environmentSession.sessionStateAtom(ENV_ID),
        AsyncResult.success({
          authenticated: true,
          auth: {
            policy: "loopback-browser",
            bootstrapMethods: [],
            sessionMethods: [],
            sessionCookieName: "test",
          },
          role: "owner",
          scopes: ["*"] as const,
        }),
        skip,
      ],
    ],
  });
}

function setupSidebarState(
  stack: DisposableStack,
  options: {
    readonly settings?: Partial<ClientSettings>;
    readonly projects: readonly OrchestrationProjectShell[];
    readonly threads: readonly OrchestrationV2ThreadShell[];
    readonly threadGroupsEnabled?: boolean;
  },
) {
  const previousSettings = getClientSettings();
  const previousUi = useUiStateStore.getState();
  const registry = createSidebarRegistry(options);
  stack.defer(() => {
    registry.dispose();
    __setClientSettingsForTests(previousSettings);
    useUiStateStore.setState(previousUi, true);
  });

  __resetClientSettingsPersistenceForTests();
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    language: "en",
    desktopWorkspaceLayout: "multi-column",
    ...options.settings,
  });
  useUiStateStore.setState({
    sidebarProjectScopeKeys: [],
    sidebarExcludedEnvironmentIds: [],
    projectExpandedById: {},
  });
  return registry;
}

describe("SidebarMultiColumnGroupRow", () => {
  it("opens the group by ID and previews all members on hover", async () => {
    using stack = new DisposableStack();
    const registry = createSidebarRegistry({ projects: [], threads: [] });
    stack.defer(() => registry.dispose());

    const group: ThreadGroup = { id: "g-ui", name: "Checkout Redesign" };
    const activeMember = makeShell({
      id: "t1",
      title: "Build cart API",
      group,
      hasPendingApprovals: true,
    });
    const settledMember = makeShell({
      id: "t2",
      title: "Draft schema",
      group,
      settledOverride: "settled",
      settledAt: "2026-06-10T10:30:00.000Z",
    });
    const model = makeGroupModel(group, [activeMember, settledMember], {
      pullRequestCount: 2,
    });
    const onOpenGroup = vi.fn();

    await using screen = await render(
      <RegistryContext.Provider value={registry}>
        <TooltipProvider delay={0} closeDelay={0}>
          <ul className="w-64">
            <SidebarMultiColumnGroupRow
              group={model}
              canEdit
              canPin
              canSettle
              canSnooze
              timestampFormat="24-hour"
              snoozeNow={NOW}
              onOpenGroup={onOpenGroup}
              onPin={vi.fn()}
              onSettle={vi.fn()}
              onSnooze={vi.fn()}
              onWake={vi.fn()}
              onEdit={vi.fn()}
              newThreadDestinations={() => [
                {
                  projectRef: scopeProjectRef(ENV_ID, PROJECT_A),
                  projectLabel: "Web App",
                  environmentLabel: null,
                },
              ]}
              onNewThread={vi.fn()}
            />
          </ul>
        </TooltipProvider>
      </RegistryContext.Provider>,
    );

    const rowButton = screen.container.querySelector<HTMLButtonElement>(
      `button[data-sidebar-row="${model.id}"]`,
    )!;
    // Single-row mode has no expand/collapse disclosure state
    expect(rowButton.hasAttribute("aria-expanded")).toBe(false);
    await expect.element(rowButton).toMatchTextContent("Checkout Redesign");
    await expect.element(rowButton).toMatchTextContent("Pull requests: 2");
    await expect.element(rowButton).toMatchTextContent("Approval");

    // Hovering opens the member preview card with both active and settled member titles & states
    await userEvent.hover(rowButton);
    const hoverCard = page.getByTestId("sidebar-mc-group-hover-card");
    await expect.element(hoverCard).toBeVisible();
    await expect.element(hoverCard).toMatchTextContent("Build cart API");
    await expect.element(hoverCard).toMatchTextContent("Approval");
    await expect.element(hoverCard).toMatchTextContent("Draft schema");

    await userEvent.click(rowButton);
    expect(onOpenGroup).toHaveBeenCalledExactlyOnceWith(group.id);
  });

  it("exposes whole-group quick hover actions and context menu actions", async () => {
    using stack = new DisposableStack();
    const registry = createSidebarRegistry({ projects: [], threads: [] });
    stack.defer(() => registry.dispose());

    const group: ThreadGroup = { id: "g-actions", name: "API Migration" };
    const member = makeShell({
      id: "t-act",
      title: "Migrate endpoints",
      group,
      pinnedAt: "2026-06-10T09:00:00.000Z",
    });
    const model = makeGroupModel(group, [member], { section: "pinned" });
    const destinationRef = scopeProjectRef(ENV_ID, PROJECT_A);

    const onPin = vi.fn();
    const onSettle = vi.fn();
    const onSnooze = vi.fn();
    const onWake = vi.fn();
    const onEdit = vi.fn();
    const onNewThread = vi.fn();

    await using screen = await render(
      <RegistryContext.Provider value={registry}>
        <TooltipProvider delay={0} closeDelay={0}>
          <ul className="w-64">
            <SidebarMultiColumnGroupRow
              group={model}
              canEdit
              canPin
              canSettle
              canSnooze
              timestampFormat="24-hour"
              snoozeNow={NOW}
              onOpenGroup={vi.fn()}
              onPin={onPin}
              onSettle={onSettle}
              onSnooze={onSnooze}
              onWake={onWake}
              onEdit={onEdit}
              newThreadDestinations={() => [
                { projectRef: destinationRef, projectLabel: "API", environmentLabel: null },
              ]}
              onNewThread={onNewThread}
            />
          </ul>
        </TooltipProvider>
      </RegistryContext.Provider>,
    );

    const row = screen.getByTestId("sidebar-mc-group-row");
    await userEvent.hover(row);

    // Quick hover actions act on the whole group
    await userEvent.click(screen.getByRole("button", { name: "Unpin group" }));
    expect(onPin).toHaveBeenCalledTimes(1);

    await userEvent.click(screen.getByRole("button", { name: "Settle group" }));
    expect(onSettle).toHaveBeenCalledTimes(1);

    // Full group menu via ⋯ button
    await userEvent.click(screen.getByRole("button", { name: "Group actions for API Migration" }));
    await userEvent.click(page.getByRole("menuitem", { name: "New thread in group" }));
    expect(onNewThread).toHaveBeenCalledExactlyOnceWith(destinationRef);

    // Right-click context menu opens group actions for Edit / Ungroup
    const rowButton = screen.container.querySelector<HTMLButtonElement>(
      `button[data-sidebar-row="${model.id}"]`,
    )!;
    rowButton.dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }),
    );
    await userEvent.click(page.getByRole("menuitem", { name: "Ungroup threads" }));
    expect(onEdit).toHaveBeenCalledExactlyOnceWith("dissolve");
  });
});

describe("Sidebar multi-column single-row groups integration", () => {
  it("renders a partially settled/snoozed group as one non-splitting row and falls back to tree groups outside multi-column", async () => {
    await using _viewport = await useDesktopViewport();
    using stack = new DisposableStack();
    const group: ThreadGroup = { id: "g-mixed", name: "Unified Search" };
    const registry = setupSidebarState(stack, {
      settings: { desktopWorkspaceLayout: "multi-column", boringSidebarEnabled: false },
      projects: [makeWireProject(PROJECT_A, "Core")],
      threads: [
        makeWireThread({ id: "active-1", title: "Search indexing", group }),
        makeWireThread({
          id: "settled-1",
          title: "Search spec",
          group,
          settledOverride: "settled",
          settledAt: "2026-06-10T10:00:00.000Z",
        }),
        makeWireThread({
          id: "snoozed-1",
          title: "Search benchmark",
          group,
          snoozedAt: "2026-06-10T09:00:00.000Z",
          snoozedUntil: "2099-01-01T00:00:00.000Z",
        }),
      ],
    });

    await using screen = await render(
      <RegistryContext.Provider value={registry}>
        <SidebarProvider>
          <div className="flex w-64 flex-col">
            <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
          </div>
        </SidebarProvider>
      </RegistryContext.Provider>,
    );

    const groupRows = screen.container.querySelectorAll('[data-testid="sidebar-mc-group-row"]');
    expect(groupRows).toHaveLength(1);
    expect(screen.container.querySelectorAll('[data-testid="sidebar-row-outline"]')).toHaveLength(
      0,
    );
    // Snoozed shelf does not render because the snoozed member stays folded into the active group
    expect(screen.container.querySelector('[data-testid="sidebar-snoozed-header"]')).toBeNull();
    // Settled shelf count stays 0 because the settled member is folded into the active group
    await expect.element(screen.getByTestId("sidebar-settled-header")).toMatchTextContent("0");

    // Hovering the integrated group row lists all three members (active, settled, snoozed)
    const groupRowButton = screen.container.querySelector<HTMLButtonElement>(
      'button[data-sidebar-row="mc-group:g-mixed"]',
    )!;
    await userEvent.hover(groupRowButton);
    const hoverCard = page.getByTestId("sidebar-mc-group-hover-card");
    await expect.element(hoverCard).toBeVisible();
    await expect.element(hoverCard).toMatchTextContent("Search indexing");
    await expect.element(hoverCard).toMatchTextContent("Search spec");
    await expect.element(hoverCard).toMatchTextContent("Search benchmark");
    await userEvent.unhover(groupRowButton);

    // Switching back to classic default layout restores upstream tree groups
    __setClientSettingsForTests({
      ...getClientSettings(),
      desktopWorkspaceLayout: "default",
    });
    await screen.rerender(
      <RegistryContext.Provider value={registry}>
        <SidebarProvider>
          <div className="flex w-64 flex-col">
            <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
          </div>
        </SidebarProvider>
      </RegistryContext.Provider>,
    );
    expect(screen.container.querySelectorAll('[data-testid="sidebar-mc-group-row"]')).toHaveLength(
      0,
    );
    expect(
      screen.container.querySelector('button[data-sidebar-row="group:active:g-mixed"]'),
    ).not.toBeNull();
  });

  it("places cross-project groups according to multiColumnCrossProjectGroupPlacement in Project folders mode", async () => {
    await using _viewport = await useDesktopViewport();
    using stack = new DisposableStack();
    const singleGroup: ThreadGroup = { id: "g-single", name: "Frontend Polish" };
    const crossGroup: ThreadGroup = { id: "g-cross", name: "Auth Overhaul" };
    const registry = setupSidebarState(stack, {
      settings: {
        desktopWorkspaceLayout: "multi-column",
        boringSidebarEnabled: true,
        multiColumnCrossProjectGroupPlacement: "primary-project",
      },
      projects: [makeWireProject(PROJECT_A, "Frontend"), makeWireProject(PROJECT_B, "Backend")],
      threads: [
        makeWireThread({
          id: "s1",
          title: "Update buttons",
          projectId: PROJECT_A,
          group: singleGroup,
          createdAt: "2026-06-10T08:00:00.000Z",
        }),
        makeWireThread({
          id: "c1",
          title: "Backend token service",
          projectId: PROJECT_B,
          group: crossGroup,
          createdAt: "2026-06-10T07:00:00.000Z",
        }),
        makeWireThread({
          id: "c2",
          title: "Login screen",
          projectId: PROJECT_A,
          group: crossGroup,
          createdAt: "2026-06-10T09:00:00.000Z",
        }),
      ],
    });

    await using screen = await render(
      <RegistryContext.Provider value={registry}>
        <SidebarProvider>
          <div className="flex w-64 flex-col">
            <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
          </div>
        </SidebarProvider>
      </RegistryContext.Provider>,
    );

    // primary-project: no top Groups header; crossGroup sits inside Backend folder
    expect(
      screen.container.querySelector('[data-testid="sidebar-mc-top-groups-header"]'),
    ).toBeNull();
    const crossButtonPrimary = screen.container.querySelector<HTMLButtonElement>(
      'button[data-sidebar-row="mc-group:g-cross"]',
    )!;
    expect(crossButtonPrimary.dataset.sidebarParent).toContain("folder:");

    // Switch to top-section: top Groups header appears and crossGroup moves out of project folders
    __setClientSettingsForTests({
      ...getClientSettings(),
      multiColumnCrossProjectGroupPlacement: "top-section",
    });
    await screen.rerender(
      <RegistryContext.Provider value={registry}>
        <SidebarProvider>
          <div className="flex w-64 flex-col">
            <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
          </div>
        </SidebarProvider>
      </RegistryContext.Provider>,
    );

    const topGroupsHeader = screen.container.querySelector(
      '[data-testid="sidebar-mc-top-groups-header"]',
    );
    expect(topGroupsHeader).not.toBeNull();
    const crossButtonTop = screen.container.querySelector<HTMLButtonElement>(
      'button[data-sidebar-row="mc-group:g-cross"]',
    )!;
    expect(crossButtonTop.dataset.sidebarParent).toBeUndefined();
    // Single-project group stays inside its project folder
    const singleButton = screen.container.querySelector<HTMLButtonElement>(
      'button[data-sidebar-row="mc-group:g-single"]',
    )!;
    expect(singleButton.dataset.sidebarParent).toContain("folder:");
  });

  it("renders ungrouped settled threads past the upstream settled page limit when Settled is expanded", async () => {
    await using _viewport = await useDesktopViewport();
    using stack = new DisposableStack();
    const settledExpandedKey = "t3code:sidebar:settled-expanded";
    const previousSettledExpanded = window.localStorage.getItem(settledExpandedKey);
    stack.defer(() => {
      if (previousSettledExpanded === null) window.localStorage.removeItem(settledExpandedKey);
      else window.localStorage.setItem(settledExpandedKey, previousSettledExpanded);
    });
    window.localStorage.setItem(settledExpandedKey, "true");

    const settledGroup: ThreadGroup = { id: "g-settled", name: "Release Cleanup" };
    // 2 grouped settled threads + 9 ungrouped settled threads = 11 settled threads total.
    // Upstream slices the first 10 threads into baseThreadByKey (dropping ungrouped-9), while
    // multi-column collapses the 2 grouped threads into 1 group row so all 9 ungrouped rows fit.
    const threads: OrchestrationV2ThreadShell[] = [
      makeWireThread({
        id: "grouped-s1",
        title: "Cleanup part 1",
        group: settledGroup,
        settledOverride: "settled",
        settledAt: "2026-06-10T11:59:00.000Z",
        updatedAt: "2026-06-10T11:59:00.000Z",
      }),
      makeWireThread({
        id: "grouped-s2",
        title: "Cleanup part 2",
        group: settledGroup,
        settledOverride: "settled",
        settledAt: "2026-06-10T11:58:00.000Z",
        updatedAt: "2026-06-10T11:58:00.000Z",
      }),
      ...Array.from({ length: 9 }, (_, index) => {
        const minute = String(50 - index).padStart(2, "0");
        return makeWireThread({
          id: `ungrouped-s${index + 1}`,
          title: `Settled task ${index + 1}`,
          settledOverride: "settled",
          settledAt: `2026-06-10T11:${minute}:00.000Z`,
          updatedAt: `2026-06-10T11:${minute}:00.000Z`,
        });
      }),
    ];

    const registry = setupSidebarState(stack, {
      settings: { desktopWorkspaceLayout: "multi-column", boringSidebarEnabled: false },
      projects: [makeWireProject(PROJECT_A, "Core")],
      threads,
    });

    await using screen = await render(
      <RegistryContext.Provider value={registry}>
        <SidebarProvider>
          <div className="flex w-64 flex-col">
            <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
          </div>
        </SidebarProvider>
      </RegistryContext.Provider>,
    );

    const groupRow = screen.container.querySelector<HTMLButtonElement>(
      'button[data-sidebar-row="mc-group:g-settled"]',
    );
    expect(groupRow).not.toBeNull();
    await expect.element(screen.getByText("Settled task 9")).toBeVisible();
  });
});
