import appCss from "../index.css?inline";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import {
  scopedThreadKey,
  scopeProjectRef,
  scopeThreadRef,
} from "@t3tools/client-runtime/environment";
// bottega: Derive the 3-line Standard preset fixture instead of duplicating its lane tokens.
import { DEFAULT_SIDEBAR_ROW_LAYOUT, storedSidebarRowLayout } from "./sidebar/sidebarRowLayout";
import * as ThreadUndo from "@t3tools/client-runtime/state/thread-undo";
import { sortSettledThreads } from "@t3tools/client-runtime/state/thread-sort";
import * as shelfHooks from "../state/olderSettledShelf";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { EnvironmentId, ProjectId, RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import { SourceControlProviderKind } from "@t3tools/contracts/sourceControl";
import { isMacPlatform } from "@t3tools/shared/keybindings";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { describe, expect, it, vi } from "vite-plus/test";
import { commands, page, userEvent } from "vite-plus/test/browser";
import { useState } from "react";

import { act, fakeTimers, render, stubGlobal } from "../../test/render";
import { DraftId, useComposerDraftStore } from "../composerDraftStore";
import { openCommandPalette } from "../commandPaletteBus";
// bottega: Reuse the Standard preset helper for computer-label lane assertions.
import { applySidebarRowPreset } from "../bottega/settings/sidebar/sidebarRowPresets";
import { makeThreadFixture } from "../test-fixtures";
import { useHandleNewThread } from "../hooks/useHandleNewThread";
import { useNowMinute } from "../hooks/useNowMinute";
import { __setClientSettingsForTests, getClientSettings } from "../hooks/useSettings";
import { useThreadRouteTarget } from "../hooks/useThreadRouteTarget";
import { I18nProvider } from "../i18n/I18nProvider";
import {
  readEnvironmentServerConfigLoaded,
  readThreadShell,
  useProjects,
  useQuietThreadShells,
  useServerConfigEnvironmentIds,
} from "../state/entities";
import { projectFaviconUrlAtom } from "../state/assets";
import {
  useConnectedEnvironmentIds,
  useEnvironmentAvailabilityById,
  useEnvironmentIdentities,
  usePrimaryEnvironmentId,
} from "../state/environments";
import { useOrchestrationCommand } from "../state/use-orchestration-command";
// bottega: Read operate scope and distinguish the unpin mutation in pinned-row hover tests.
import { readEnvironmentScope, useEnvironmentScope } from "../state/session";
import { threadEnvironment } from "../state/threads";
import { useThreadRunningTerminalIds } from "../state/terminalSessions";
import { useTerminalUiStateStore } from "../terminalUiStateStore";
import { useThreadSelectionStore } from "../threadSelectionStore";
import { useUiStateStore } from "../uiStateStore";
import type { Project } from "../types";
import Sidebar from "./Sidebar";
import { THREAD_JUMP_HINT_SHOW_DELAY_MS } from "./Sidebar.logic";
import { SortableThreadRow } from "./sidebar/SidebarThreadRow";
import { SharedTooltipProvider } from "./ui/shared-tooltip";
import { SidebarProvider } from "./ui/sidebar";

vi.mock(import("../state/olderSettledShelf"), async (original) => {
  const actual = await original();
  return { ...actual, useOlderSettledShelf: vi.fn(actual.useOlderSettledShelf) };
});
vi.mock("../state/assets", { spy: true });
vi.mock("@t3tools/client-runtime/state/thread-sort", { spy: true });
vi.mock("../state/entities", { spy: true });
vi.mock("../hooks/useHandleNewThread", { spy: true });
vi.mock("../hooks/useNowMinute", { spy: true });
vi.mock("../hooks/useThreadRouteTarget", { spy: true });
vi.mock("./sidebar/SidebarThreadRow", { spy: true });
vi.mock("../state/session", { spy: true });
vi.mock("../state/environments", { spy: true });
vi.mock("../state/use-orchestration-command", { spy: true });
vi.mock("../localApi", { spy: true });

// Keeps the real localApi, which would otherwise run environment discovery against the
// test host, off the network; the sheet tests only need the context menu surface.
vi.mock("../state/terminalSessions", { spy: true });
vi.mock(import("../state/server"), async (original) => {
  const { Atom } = await import("effect/reactivity");
  const { compileResolvedKeybindingsConfig } = await import("@t3tools/shared/keybindings");
  // The desktop defaults: holding Mod alone already matches a thread jump.
  const keybindings = compileResolvedKeybindingsConfig([
    { key: "mod+1", command: "thread.jump.1" },
    { key: "mod+2", command: "thread.jump.2" },
  ]);
  return { ...(await original()), primaryServerKeybindingsAtom: Atom.make(keybindings) };
});
vi.mock("../commandPaletteBus", () => ({
  openCommandPalette: vi.fn(),
  isCommandPaletteOpen: () => false,
}));
vi.mock("./sidebar/SidebarChrome", () => ({
  SidebarChromeHeader: () => null,
  SidebarChromeFooter: () => null,
}));

function project(id: string): Project {
  return {
    id: ProjectId.make(id),
    environmentId: EnvironmentId.make("local"),
    title: id,
    workspaceRoot: `/projects/${id}`,
    repositoryIdentity: null,
    defaultModelSelection: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    scripts: [],
  };
}

describe("sidebar header new thread", () => {
  it.each([
    { mode: "normal", count: 2, shift: false, picker: true },
    { mode: "boring", count: 1, shift: false, picker: false },
  ] as const)("$mode sidebar, $count projects, shift=$shift: picker=$picker", async (scenario) => {
    using stack = new DisposableStack();
    const previousSettings = getClientSettings();
    stack.defer(() => __setClientSettingsForTests(previousSettings));
    __setClientSettingsForTests({
      ...DEFAULT_CLIENT_SETTINGS,
      boringSidebarEnabled: scenario.mode === "boring",
    });
    const projects = [project("active"), project("idle")].slice(0, scenario.count);
    const currentProjectRef = {
      environmentId: projects[0]!.environmentId,
      projectId: projects[0]!.id,
    };
    const startThread = vi.fn().mockResolvedValue(null);
    vi.mocked(useProjects).mockReturnValue(projects);
    vi.mocked(useHandleNewThread).mockReturnValue({
      activeDraftThread: null,
      activeThread: null,
      defaultProjectRef: currentProjectRef,
      defaultProjectFallbackReady: true,
      handleNewThread: startThread,
      routeDraftId: null,
      routeThreadRef: null,
    });
    vi.mocked(openCommandPalette).mockClear();
    await using screen = await render(
      <SidebarProvider>
        <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
      </SidebarProvider>,
    );

    await userEvent.click(screen.getByRole("button", { name: "New thread", exact: true }), {
      modifiers: scenario.shift ? ["Shift"] : [],
    });

    if (scenario.picker) {
      expect(openCommandPalette).toHaveBeenCalledExactlyOnceWith({ open: "new-thread-in" });
      expect(startThread).not.toHaveBeenCalled();
    } else {
      expect(openCommandPalette).not.toHaveBeenCalled();
      expect(startThread).toHaveBeenCalledExactlyOnceWith(currentProjectRef);
    }
  });
});

it("hides and restores an environment's threads and drafts from the project picker", async () => {
  // bottega: Exercise the environment submenu next to the project list.
  await using _viewport = await useDesktopViewport();
  using stack = new DisposableStack();
  const style = document.createElement("style");
  style.textContent = appCss;
  document.head.append(style);
  stack.defer(() => style.remove());
  const ui = useUiStateStore.getState();
  const drafts = useComposerDraftStore.getState();
  stack.defer(() => useUiStateStore.setState(ui, true));
  stack.defer(() => useComposerDraftStore.setState(drafts, true));
  useUiStateStore.setState({ sidebarProjectScopeKeys: [], sidebarExcludedEnvironmentIds: [] });
  const local = project("web");
  const remote = { ...project("api"), environmentId: EnvironmentId.make("remote") };
  vi.mocked(useEnvironmentIdentities).mockReturnValue([
    { environmentId: local.environmentId, label: "Laptop" },
    { environmentId: remote.environmentId, label: "Studio" },
  ]);
  vi.mocked(useProjects).mockReturnValue([local, remote]);
  vi.mocked(useQuietThreadShells).mockReturnValue([
    threadShell(local.id, 0),
    { ...threadShell(remote.id, 1), environmentId: remote.environmentId },
  ]);
  stack.defer(() => vi.mocked(useEnvironmentIdentities).mockRestore());
  stack.defer(() => vi.mocked(useProjects).mockRestore());
  stack.defer(() => vi.mocked(useQuietThreadShells).mockRestore());
  const draftId = DraftId.make("studio-draft");
  drafts.setProjectDraftThreadId(scopeProjectRef(remote.environmentId, remote.id), draftId, {
    threadId: ThreadId.make("studio-thread"),
  });
  drafts.setPrompt(draftId, "Unsent on Studio");

  // bottega: Position the picker at the sidebar edge with room for a submenu.
  await using screen = await render(
    <SidebarProvider>
      <div className="flex h-[640px] w-72 min-w-0 flex-col overflow-hidden">
        <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
      </div>
    </SidebarProvider>,
  );
  const draft = screen.getByTestId("sidebar-draft-row");
  const remoteThread = screen.getByText("Thread 1").first();
  await expect.element(draft).toBeInTheDocument();
  await expect.element(remoteThread).toBeInTheDocument();
  // bottega: A submenu leaves the project list in place and stays open for multiple choices.
  const picker = screen.getByRole("combobox", { name: "Projects", exact: true });
  await picker.click();
  const environments = page.getByRole("button", { name: "All environments" });
  const submenu = page.getByRole("menu", { name: "Filter environments" });
  const input = page.getByPlaceholder("Search projects...");
  await expect.element(input).toHaveFocus();
  await environments.hover();
  await expect.element(submenu).toBeVisible();
  await input.hover({ force: true });
  await expect.element(submenu).not.toBeInTheDocument();
  await expect.element(input).toHaveFocus();
  await environments.hover();
  await expect.element(submenu).toBeVisible();
  expect(submenu.element().getBoundingClientRect().left).toBeGreaterThanOrEqual(
    environments.element().getBoundingClientRect().right,
  );
  const all = submenu.getByRole("menuitemcheckbox", { name: "All environments" });
  await submenu.getByRole("menuitemcheckbox", { name: /Laptop/ }).click();
  await expect.element(all).toHaveAttribute("aria-checked", "mixed");
  await expect.element(remoteThread).toBeInTheDocument();
  const studio = submenu.getByRole("menuitemcheckbox", { name: "Studio" });
  const { x, y, width, height } = studio.element().getBoundingClientRect();
  await studio.click();
  await expect.element(remoteThread).not.toBeInTheDocument();
  await expect.element(draft).not.toBeInTheDocument();
  // bottega: Start moving toward reset after unchecking the last environment.
  await userEvent.hover(document.body, {
    position: { x: x + width / 2, y: y + height / 2 - 2 },
    force: true,
  });
  await expect.element(submenu).toBeVisible();
  expect(studio.element().matches(":hover")).toBe(true);
  await all.click();
  await expect.element(screen.getByText("Thread 0").first()).toBeInTheDocument();
  await expect.element(remoteThread).toBeInTheDocument();
  await expect.element(draft).toBeInTheDocument();
  // bottega: Escape and the arrow keys move between levels without closing the picker.
  await userEvent.keyboard("{Escape}");
  await expect.element(submenu).not.toBeInTheDocument();
  await expect.element(environments).toHaveFocus();
  await userEvent.keyboard("{ArrowRight}{ArrowDown}");
  await expect.element(all).toHaveFocus();
  await userEvent.keyboard("{ArrowLeft}");
  await expect.element(environments).toHaveFocus();
  await expect.element(submenu).not.toBeInTheDocument();

  // bottega: The header icon keeps the selection accessible without a separate chip.
  await page.getByText("web", { exact: true }).click();
  await expect.element(remoteThread).not.toBeInTheDocument();
  await expect
    .element(screen.getByRole("button", { name: /Show all projects/ }))
    .not.toBeInTheDocument();
  await screen.getByRole("combobox", { name: "Projects: web" }).click();
  await page.getByText("All projects", { exact: true }).click();
  await expect.element(remoteThread).toBeInTheDocument();

  // bottega: Both sides can be too narrow. Clicking back into search must keep its focus.
  await page.viewport(390, 800);
  await picker.click();
  await environments.click();
  await expect.element(submenu).toBeVisible();
  const bounds = submenu.element().getBoundingClientRect();
  expect(bounds.left).toBeGreaterThanOrEqual(0);
  expect(bounds.right).toBeLessThanOrEqual(window.innerWidth);
  await input.click();
  await expect.element(input).toHaveFocus();
  await expect.element(submenu).not.toBeInTheDocument();
});

it("offers a way back when the environment filter hides every thread", async () => {
  using stack = new DisposableStack();
  const ui = useUiStateStore.getState();
  stack.defer(() => useUiStateStore.setState(ui, true));
  const local = project("web");
  const remote = { ...project("api"), environmentId: EnvironmentId.make("remote") };
  useUiStateStore.setState({
    sidebarProjectScopeKeys: [],
    sidebarExcludedEnvironmentIds: [local.environmentId],
  });
  vi.mocked(useEnvironmentIdentities).mockReturnValue([
    { environmentId: local.environmentId, label: "Laptop" },
    { environmentId: remote.environmentId, label: "Studio" },
  ]);
  vi.mocked(useProjects).mockReturnValue([local, remote]);
  vi.mocked(useQuietThreadShells).mockReturnValue([threadShell(local.id, 0)]);
  stack.defer(() => vi.mocked(useEnvironmentIdentities).mockRestore());
  stack.defer(() => vi.mocked(useProjects).mockRestore());
  stack.defer(() => vi.mocked(useQuietThreadShells).mockRestore());

  await using screen = await render(
    <SidebarProvider>
      <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
    </SidebarProvider>,
  );
  await expect
    .element(screen.getByText("No threads in the selected environments"))
    .toBeInTheDocument();
  await screen.getByRole("button", { name: "Show all environments" }).click();
  await expect.element(screen.getByText("Thread 0").first()).toBeInTheDocument();
  expect(useUiStateStore.getState().sidebarExcludedEnvironmentIds).toEqual([]);
});

// regression: #41549 a grouped project's folder New thread went to the primary copy
describe("sidebar project folder new thread", () => {
  it("starts in the copy of the viewed thread, as the new-thread shortcut does", async () => {
    using stack = new DisposableStack();
    const previousSettings = getClientSettings();
    stack.defer(() => __setClientSettingsForTests(previousSettings));
    __setClientSettingsForTests({ ...DEFAULT_CLIENT_SETTINGS, boringSidebarEnabled: true });
    const primary = EnvironmentId.make("local");
    const dev1 = EnvironmentId.make("dev1");
    const repositoryIdentity = {
      canonicalKey: "github.com/acme/demo-repo",
      locator: {
        source: "git-remote" as const,
        remoteName: "origin",
        remoteUrl: "https://github.com/acme/demo-repo.git",
      },
      displayName: "acme/demo-repo",
    };
    const primaryCopy = { ...project("demo-primary"), repositoryIdentity };
    const dev1Copy = {
      ...project("demo-dev1"),
      environmentId: dev1,
      repositoryIdentity,
    };
    vi.mocked(usePrimaryEnvironmentId).mockReturnValue(primary);
    vi.mocked(useConnectedEnvironmentIds).mockReturnValue([primary, dev1]);
    vi.mocked(useProjects).mockReturnValue([primaryCopy, dev1Copy]);
    const dev1Thread = makeThreadFixture({
      environmentId: dev1,
      id: ThreadId.make("dev1-thread"),
      projectId: dev1Copy.id,
      title: "dev1 work",
    });
    vi.mocked(useQuietThreadShells).mockReturnValue([dev1Thread]);
    const threadRef = scopeThreadRef(dev1, dev1Thread.id);
    vi.mocked(useThreadRouteTarget).mockReturnValue({ kind: "server", threadRef });
    const dev1ProjectRef = scopeProjectRef(dev1, dev1Copy.id);
    const startThread = vi.fn().mockResolvedValue(null);
    vi.mocked(useHandleNewThread).mockReturnValue({
      activeDraftThread: null,
      activeThread: dev1Thread,
      defaultProjectRef: dev1ProjectRef,
      defaultProjectFallbackReady: true,
      handleNewThread: startThread,
      routeDraftId: null,
      routeThreadRef: threadRef,
    });

    await using screen = await render(
      <SidebarProvider>
        <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
      </SidebarProvider>,
    );
    // bottega: Non-colliding project groups use the short repository name without an owner prefix.
    await userEvent.click(screen.getByRole("button", { name: "New thread in demo-repo" }));

    expect(startThread).toHaveBeenCalledExactlyOnceWith(dev1ProjectRef);
  });
});

function threadShell(projectId: ProjectId, index: number): EnvironmentThreadShell {
  return makeThreadFixture({
    environmentId: EnvironmentId.make("local"),
    id: ThreadId.make(`thread-${index}`),
    projectId,
    title: `Thread ${index}`,
  });
}

describe("sidebar render isolation", () => {
  // regression: #33100 Cmd+J re-rendered every sidebar row, which took hundreds of ms with many threads
  it("does not re-render thread rows when a quick Mod shortcut opens and focuses the terminal", async () => {
    using stack = new DisposableStack();
    const activeProject = project("active");
    const threads = Array.from({ length: 5 }, (_, index) => threadShell(activeProject.id, index));
    const routeThreadRef: ScopedThreadRef = {
      environmentId: activeProject.environmentId,
      threadId: threads[0]!.id,
    };
    threads.unshift(threadShell(activeProject.id, 100));
    // A real wall-clock minute tick mid-test re-renders every row and reads as a leak.
    vi.mocked(useNowMinute).mockReturnValue("2026-01-01T00:00");
    vi.mocked(useProjects).mockReturnValue([activeProject]);
    vi.mocked(useQuietThreadShells).mockReturnValue(threads);
    vi.mocked(useThreadRouteTarget).mockReturnValue({ kind: "server", threadRef: routeThreadRef });
    vi.mocked(useHandleNewThread).mockReturnValue({
      activeDraftThread: null,
      activeThread: null,
      defaultProjectRef: {
        environmentId: activeProject.environmentId,
        projectId: activeProject.id,
      },
      defaultProjectFallbackReady: true,
      handleNewThread: vi.fn().mockResolvedValue(null),
      routeDraftId: null,
      routeThreadRef,
    });
    const terminal = document.createElement("div");
    terminal.dataset.terminalOwner = "drawer";
    const terminalInput = document.createElement("textarea");
    terminal.append(terminalInput);
    document.body.append(terminal);
    stack.defer(() => terminal.remove());
    stack.defer(() => useTerminalUiStateStore.getState().setTerminalOpen(routeThreadRef, false));
    await using screen = await render(
      <SidebarProvider>
        <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
      </SidebarProvider>,
    );
    await expect.element(screen.getByText("Thread 4").first()).toBeInTheDocument();
    const rowRenders = () => vi.mocked(SortableThreadRow).mock.calls.length;

    using _timers = fakeTimers();
    const modifier = isMacPlatform(navigator.platform) ? "Meta" : "Control";
    const beforeShortcut = rowRenders();
    await userEvent.keyboard(`{${modifier}>}`);
    await act(() => useTerminalUiStateStore.getState().setTerminalOpen(routeThreadRef, true));
    await act(() => terminalInput.focus());
    await userEvent.keyboard(`{/${modifier}}`);
    await act(() => terminalInput.blur());
    expect(
      rowRenders() - beforeShortcut,
      "thread rows re-rendered while opening the terminal with a quick Mod shortcut",
    ).toBe(0);

    const jumpLabelsSince = (start: number) =>
      vi
        .mocked(SortableThreadRow)
        .mock.calls.slice(start)
        .map(([props]) => props.jumpLabel)
        .filter((label) => label !== null);
    const beforeHold = rowRenders();
    await userEvent.keyboard(`{${modifier}>}`);
    await act(() => vi.advanceTimersByTime(THREAD_JUMP_HINT_SHOW_DELAY_MS));
    expect(jumpLabelsSince(beforeHold), "holding Mod showed no jump hints").toHaveLength(2);
    expect(rowRenders() - beforeHold, "rows without a jump hint re-rendered").toBe(2);
    const beforeRelease = rowRenders();
    await userEvent.keyboard(`{/${modifier}}`);
    expect(rowRenders()).toBeGreaterThan(beforeRelease);
    expect(jumpLabelsSince(beforeRelease)).toEqual([]);
  });

  it("reuses the sorted Settled shelf while only an active thread changes", async () => {
    const activeProject = project("active");
    const active = threadShell(activeProject.id, 0);
    const settled = Array.from({ length: 40 }, (_, index) => ({
      ...threadShell(activeProject.id, index + 1),
      settledOverride: "settled" as const,
      settledAt: new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString(),
    }));
    vi.mocked(useNowMinute).mockReturnValue("2026-01-01T00:00");
    vi.mocked(useProjects).mockReturnValue([activeProject]);
    vi.mocked(useQuietThreadShells).mockReturnValue([active, ...settled]);
    await using _restore = {
      [Symbol.asyncDispose]: async () => {
        vi.mocked(useNowMinute).mockReset();
        vi.mocked(useProjects).mockReset();
        vi.mocked(useQuietThreadShells).mockReset();
      },
    };
    const ui = () => (
      <SidebarProvider>
        <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
      </SidebarProvider>
    );
    await using screen = await render(ui());
    await expect.element(screen.getByText("Thread 0").first()).toBeInTheDocument();

    const sortsBefore = vi.mocked(sortSettledThreads).mock.calls.length;
    const readsBefore = vi.mocked(useQuietThreadShells).mock.calls.length;
    for (let tick = 1; tick <= 5; tick += 1) {
      vi.mocked(useQuietThreadShells).mockReturnValue([
        { ...active, runningSubagentCount: tick },
        ...settled,
      ]);
      await screen.rerender(ui());
    }
    expect(vi.mocked(useQuietThreadShells).mock.calls.length - readsBefore).toBeGreaterThan(4);
    expect(
      vi.mocked(sortSettledThreads).mock.calls.length - sortsBefore,
      "redundant settled sorts while only an active thread changed",
    ).toBe(0);

    const resettled = { ...settled[0]!, settledAt: "2026-01-02T00:00:00.000Z" };
    vi.mocked(useQuietThreadShells).mockReturnValue([active, resettled, ...settled.slice(1)]);
    await screen.rerender(ui());
    const resorts = vi.mocked(sortSettledThreads).mock.results.slice(sortsBefore);
    expect(resorts).toHaveLength(1);
    expect(resorts[0]?.value[0]).toBe(resettled);
  });

  it("virtualizes a large projects menu, isolates thread rows, and defers offscreen and flyby favicons", async () => {
    using stack = new DisposableStack();
    const style = document.createElement("style");
    style.textContent = appCss;
    document.head.append(style);
    stack.defer(() => style.remove());

    const previousSettings = getClientSettings();
    stack.defer(() => __setClientSettingsForTests(previousSettings));
    __setClientSettingsForTests({ ...DEFAULT_CLIENT_SETTINGS, sidebarProjectSortOrder: "manual" });

    const previousScopeKeys = useUiStateStore.getState().sidebarProjectScopeKeys;
    useUiStateStore.getState().setSidebarProjectScopeKeys([]);
    stack.defer(() => useUiStateStore.getState().setSidebarProjectScopeKeys(previousScopeKeys));

    const projects = Array.from({ length: 120 }, (_, index) =>
      project(`project-${String(index).padStart(3, "0")}`),
    );
    const threads = Array.from({ length: 4 }, (_, index) => threadShell(projects[0]!.id, index));
    const routeThreadRef: ScopedThreadRef = {
      environmentId: projects[0]!.environmentId,
      threadId: threads[0]!.id,
    };

    vi.mocked(useNowMinute).mockReturnValue("2026-01-01T00:00");
    vi.mocked(useProjects).mockReturnValue(projects);
    vi.mocked(useQuietThreadShells).mockReturnValue(threads);
    vi.mocked(useThreadRouteTarget).mockReturnValue({ kind: "server", threadRef: routeThreadRef });
    vi.mocked(useHandleNewThread).mockReturnValue({
      activeDraftThread: null,
      activeThread: null,
      defaultProjectRef: {
        environmentId: projects[0]!.environmentId,
        projectId: projects[0]!.id,
      },
      defaultProjectFallbackReady: true,
      handleNewThread: vi.fn().mockResolvedValue(null),
      routeDraftId: null,
      routeThreadRef,
    });
    vi.mocked(projectFaviconUrlAtom).mockClear();
    stack.defer(() => {
      vi.mocked(useNowMinute).mockReset();
      vi.mocked(useProjects).mockReset();
      vi.mocked(useQuietThreadShells).mockReset();
      vi.mocked(useThreadRouteTarget).mockReset();
      vi.mocked(useHandleNewThread).mockReset();
    });

    await using screen = await render(
      <SidebarProvider>
        <div className="flex h-[640px] w-72 min-w-0 flex-col overflow-hidden">
          <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
        </div>
      </SidebarProvider>,
    );
    await expect.element(screen.getByText("Thread 3").first()).toBeInTheDocument();

    const requestedMenuProjectCwds = () =>
      new Set(
        vi
          .mocked(projectFaviconUrlAtom)
          .mock.calls.map(([target]) => target.cwd)
          .filter((cwd) => cwd !== projects[0]!.workspaceRoot),
      );
    expect(requestedMenuProjectCwds().size).toBe(0);

    const rowRenders = () => vi.mocked(SortableThreadRow).mock.calls.length;
    const beforeOpen = rowRenders();
    await userEvent.click(screen.getByRole("combobox", { name: "Projects", exact: true }));
    const searchInput = page.getByPlaceholder("Search projects...");
    await expect.element(searchInput).toBeVisible();

    await vi.waitFor(() => {
      const items = document.querySelectorAll('[data-slot="combobox-item"]');
      expect(items.length).toBeGreaterThan(0);
      expect(items.length).toBeLessThan(35);
      expect(requestedMenuProjectCwds().size).toBeGreaterThan(0);
    });
    expect(rowRenders() - beforeOpen, "opening Projects menu re-rendered thread rows").toBe(0);

    const mountedOnOpen = document.querySelectorAll('[data-slot="combobox-item"]');
    expect(mountedOnOpen[0]?.getAttribute("aria-setsize")).toBe("122");
    expect(requestedMenuProjectCwds().size).toBeLessThan(mountedOnOpen.length);

    // Highlight an early option via keyboard before manually scrolling far away;
    // aria-activedescendant must keep resolving to that same mounted option.
    const searchInputEl = searchInput.element() as HTMLInputElement;
    await userEvent.keyboard("{ArrowDown}");
    let activeIdBeforeScroll = "";
    await vi.waitFor(() => {
      const activeId = searchInputEl.getAttribute("aria-activedescendant");
      expect(activeId).toBeTruthy();
      const activeOption = document.getElementById(activeId!);
      expect(activeOption?.textContent).toContain("project-000");
      activeIdBeforeScroll = activeId!;
    });

    // Jumping past middle rows settles on the destination without fetching skipped rows.
    const listRoot = document.querySelector<HTMLElement>('[data-slot="combobox-list"]')!;
    const scrollEl = Array.from(listRoot.querySelectorAll<HTMLElement>("*")).find(
      (element) => element.scrollHeight > element.clientHeight,
    )!;
    await act(() => {
      scrollEl.scrollTop = 960;
      scrollEl.dispatchEvent(new Event("scroll"));
      scrollEl.scrollTop = 2560;
      scrollEl.dispatchEvent(new Event("scroll"));
    });

    await vi.waitFor(() => {
      const hasDeepLoaded = Array.from(requestedMenuProjectCwds()).some((cwd) => {
        const match = /^\/projects\/project-(\d+)$/.exec(cwd);
        return match !== null && Number(match[1]) >= 65;
      });
      expect(hasDeepLoaded).toBe(true);
    });
    expect(requestedMenuProjectCwds().has("/projects/project-030")).toBe(false);
    expect(searchInputEl.getAttribute("aria-activedescendant")).toBe(activeIdBeforeScroll);
    const activeOptionAfterScroll = document.getElementById(activeIdBeforeScroll);
    expect(activeOptionAfterScroll).not.toBeNull();
    expect(activeOptionAfterScroll?.textContent).toContain("project-000");
    // Only the active row stays pinned offscreen; neighboring top rows still unmount.
    expect(
      Array.from(document.querySelectorAll('[data-slot="combobox-item"]')).some((item) =>
        item.textContent?.includes("project-002"),
      ),
    ).toBe(false);

    // Search stays isolated from thread rows, commits via Enter, and deep reopen skips row 0..5.
    const beforeSearch = rowRenders();
    await userEvent.type(searchInput, "project-095");
    await expect.element(page.getByText("project-095")).toBeVisible();
    expect(rowRenders() - beforeSearch, "searching projects re-rendered thread rows").toBe(0);
    await userEvent.keyboard("{Enter}");
    await expect.element(searchInput).not.toBeInTheDocument();
    expect(useUiStateStore.getState().sidebarProjectScopeKeys).toEqual([
      "local:/projects/project-095",
    ]);

    vi.mocked(projectFaviconUrlAtom).mockClear();
    await userEvent.click(screen.getByRole("combobox", { name: "Projects: project-095" }));
    const reopenedSearch = page.getByPlaceholder("Search projects...");
    await expect.element(page.getByText("project-095")).toBeVisible();
    await vi.waitFor(() => expect(requestedMenuProjectCwds().size).toBeGreaterThan(0));
    expect(requestedMenuProjectCwds().has("/projects/project-002")).toBe(false);

    await userEvent.type(reopenedSearch, "project-001");
    await expect.element(page.getByText("project-001")).toBeVisible();
    await userEvent.clear(reopenedSearch);
    await expect.element(page.getByText("project-095")).toBeVisible();

    await userEvent.keyboard("{ArrowDown}{Shift>}{Enter}{/Shift}");
    await vi.waitFor(() =>
      expect(useUiStateStore.getState().sidebarProjectScopeKeys).toEqual([
        "local:/projects/project-095",
        "local:/projects/project-096",
      ]),
    );
    await expect.element(reopenedSearch).toBeVisible();
  });

  it("only re-renders affected thread rows when switching threads", async () => {
    // Keep visibility subscriptions fixed while counting route-driven renders.
    using _observer = stubGlobal("IntersectionObserver", undefined);
    using stack = new DisposableStack();
    const previousSettings = getClientSettings();
    stack.defer(() => __setClientSettingsForTests(previousSettings));
    __setClientSettingsForTests({ ...DEFAULT_CLIENT_SETTINGS, sidebarWorkingShelfEnabled: false });

    const activeProject = project("active");
    const threads = ["aa", "ba", "ca", "da"].map((activeOrderKey, index) => ({
      ...threadShell(activeProject.id, index),
      activeOrderKey,
    }));
    const keys = threads.map((thread) =>
      scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)),
    );
    const settledThread = threads[1]!;
    const selection = useThreadSelectionStore.getState();
    selection.clearSelection();
    stack.defer(() => selection.clearSelection());
    stack.defer(() => ThreadUndo.invalidate("settle", keys[1]!));

    const settle = vi.fn().mockResolvedValue(AsyncResult.success(undefined));
    vi.mocked(useNowMinute).mockReturnValue("2026-01-01T00:00");
    vi.mocked(useProjects).mockReturnValue([activeProject]);
    vi.mocked(useQuietThreadShells).mockReturnValue(threads);
    vi.mocked(useThreadRouteTarget).mockReset();
    vi.mocked(useServerConfigEnvironmentIds).mockReturnValue(
      new Set([activeProject.environmentId]),
    );
    vi.mocked(readEnvironmentServerConfigLoaded).mockReturnValue(true);
    vi.mocked(useOrchestrationCommand).mockReturnValue(settle);
    vi.mocked(readThreadShell).mockImplementation((ref) =>
      ref.threadId === settledThread.id && settle.mock.calls.length > 0
        ? { ...settledThread, settledOverride: "settled", settledAt: settledThread.createdAt }
        : (threads.find((thread) => thread.id === ref.threadId) ?? null),
    );
    stack.defer(() => {
      vi.mocked(useNowMinute).mockReset();
      vi.mocked(useProjects).mockReset();
      vi.mocked(useQuietThreadShells).mockReset();
      vi.mocked(useServerConfigEnvironmentIds).mockReset();
      vi.mocked(readEnvironmentServerConfigLoaded).mockReset();
      vi.mocked(useOrchestrationCommand).mockReset();
      vi.mocked(readThreadShell).mockReset();
    });

    const root = createRootRoute({
      component: () => (
        <SidebarProvider>
          <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
        </SidebarProvider>
      ),
    });
    const router = createRouter({
      routeTree: root.addChildren([
        createRoute({ getParentRoute: () => root, path: "/" }),
        createRoute({ getParentRoute: () => root, path: "/$environmentId/$threadId" }),
      ]),
      history: createMemoryHistory({ initialEntries: ["/local/thread-0"] }),
      disableGlobalCatchBoundary: true,
    });
    vi.mocked(useThreadRunningTerminalIds).mockClear();
    await using screen = await render(
      <I18nProvider>
        <RouterProvider router={router} />
      </I18nProvider>,
      {
        // The sidebar needs real route params for each navigation.
        router: false,
      },
    );
    const row = (index: number) =>
      page.elementLocator(screen.container.querySelector(`[data-sidebar-row="${keys[index]}"]`)!);
    const unaffectedRowRenders = () =>
      vi.mocked(useThreadRunningTerminalIds).mock.calls.filter(([ref]) => {
        return ref.threadId === threads[2]!.id || ref.threadId === threads[3]!.id;
      }).length;
    await expect.element(row(0)).toHaveAttribute("aria-current", "page");
    const beforeSwitch = unaffectedRowRenders();
    expect(beforeSwitch).toBeGreaterThan(0);

    await userEvent.click(screen.getByText("Thread 1", { exact: true }));
    await expect.element(row(1)).toHaveAttribute("aria-current", "page");
    expect(unaffectedRowRenders() - beforeSwitch, "unaffected row renders").toBe(0);

    const modifier = isMacPlatform(navigator.platform) ? "Meta" : "Control";
    await userEvent.click(screen.getByText("Thread 3", { exact: true }), { modifiers: [modifier] });
    expect(useThreadSelectionStore.getState().selectedThreadKeys).toEqual(
      new Set([keys[1], keys[3]]),
    );
    expect(router.state.location.pathname).toBe("/local/thread-1");

    await act(() => selection.clearSelection());
    await userEvent.click(row(1).getByRole("button", { name: "Settle thread", exact: true }));
    expect(settle).toHaveBeenCalledExactlyOnceWith({
      environmentId: settledThread.environmentId,
      input: { threadId: settledThread.id },
    });
    await expect.element(row(2)).toHaveAttribute("aria-current", "page");
  });
});

describe("sidebar settle sweep", () => {
  // regression: #53960 dragging off the Settle button into the chat pane settled every row the cursor's y crossed
  it("settles nothing when the press is released outside the sidebar", async () => {
    using stack = new DisposableStack();
    const previousSettings = getClientSettings();
    stack.defer(() => __setClientSettingsForTests(previousSettings));
    __setClientSettingsForTests({ ...DEFAULT_CLIENT_SETTINGS, sidebarWorkingShelfEnabled: false });

    const activeProject = project("active");
    const threads = ["aa", "ba", "ca", "da"].map((activeOrderKey, index) => ({
      ...threadShell(activeProject.id, index),
      activeOrderKey,
    }));
    const keys = threads.map((thread) =>
      scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)),
    );
    stack.defer(() => {
      for (const key of keys) ThreadUndo.invalidate("settle", key);
    });
    const settle = vi.fn().mockResolvedValue(AsyncResult.success(undefined));
    vi.mocked(useProjects).mockReturnValue([activeProject]);
    vi.mocked(useQuietThreadShells).mockReturnValue(threads);
    vi.mocked(useServerConfigEnvironmentIds).mockReturnValue(
      new Set([activeProject.environmentId]),
    );
    vi.mocked(readEnvironmentServerConfigLoaded).mockReturnValue(true);
    vi.mocked(useOrchestrationCommand).mockReturnValue(settle);
    stack.defer(() => {
      vi.mocked(useProjects).mockReset();
      vi.mocked(useQuietThreadShells).mockReset();
      vi.mocked(useServerConfigEnvironmentIds).mockReset();
      vi.mocked(readEnvironmentServerConfigLoaded).mockReset();
      vi.mocked(useOrchestrationCommand).mockReset();
    });

    await using screen = await render(
      <SidebarProvider>
        <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
      </SidebarProvider>,
      { router: "/" },
    );
    const rowAt = (index: number) =>
      screen.container.querySelector<HTMLElement>(`[data-sidebar-row="${keys[index]}"]`)!;
    await expect.element(page.elementLocator(rowAt(3))).toBeInTheDocument();
    const button = rowAt(0).querySelector<HTMLElement>('button[aria-label="Settle thread"]')!;
    const start = button.getBoundingClientRect();
    const outsideX = rowAt(0).getBoundingClientRect().right + 400;
    const pointer = (type: string, x: number, y: number, buttons: number) =>
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        isPrimary: true,
        pointerId: 1,
        button: 0,
        buttons,
        clientX: x,
        clientY: y,
      });

    await act(() => {
      button.dispatchEvent(pointer("pointerdown", start.x + 4, start.y + 4, 1));
      document.dispatchEvent(pointer("pointermove", outsideX, start.y + 4, 1));
      const below = rowAt(2).getBoundingClientRect();
      document.dispatchEvent(pointer("pointermove", outsideX, below.y + 10, 1));
      document.dispatchEvent(pointer("pointerup", outsideX, below.y + 10, 0));
    });

    expect(settle).not.toHaveBeenCalled();
  });
});

describe("sidebar thread click", () => {
  // regression: #40715 macOS counts quick clicks on different rows, so the next row got detail 2 and was ignored
  it("opens another thread when the click arrives with a double-click count", async () => {
    const activeProject = project("active");
    const threads = [threadShell(activeProject.id, 0), threadShell(activeProject.id, 1)];
    const routeThreadRef: ScopedThreadRef = {
      environmentId: activeProject.environmentId,
      threadId: threads[0]!.id,
    };
    vi.mocked(useProjects).mockReturnValue([activeProject]);
    vi.mocked(useQuietThreadShells).mockReturnValue(threads);
    vi.mocked(useThreadRouteTarget).mockReturnValue({ kind: "server", threadRef: routeThreadRef });
    vi.mocked(useHandleNewThread).mockReturnValue({
      activeDraftThread: null,
      activeThread: null,
      defaultProjectRef: {
        environmentId: activeProject.environmentId,
        projectId: activeProject.id,
      },
      defaultProjectFallbackReady: true,
      handleNewThread: vi.fn().mockResolvedValue(null),
      routeDraftId: null,
      routeThreadRef,
    });
    await using screen = await render(
      <SidebarProvider>
        <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
      </SidebarProvider>,
      { router: "/local/thread-0" },
    );
    const navigate = vi.spyOn(screen.router!, "navigate").mockResolvedValue(undefined);

    const openRow = screen.getByText("Thread 0").first().element();
    await act(() => {
      openRow.dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true, detail: 2 }),
      );
    });
    expect(navigate).not.toHaveBeenCalled();

    const row = screen.getByText("Thread 1").first().element();
    await act(() => {
      row.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 2 }));
    });

    expect(navigate).toHaveBeenCalledWith(
      expect.objectContaining({ params: expect.objectContaining({ threadId: "thread-1" }) }),
    );
  });
});

async function useDesktopViewport() {
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(1280, 800);
  return { [Symbol.asyncDispose]: () => page.viewport(viewport.width, viewport.height) };
}

describe("sidebar rename", () => {
  it("keeps the row while it is renamed, and ends the rename when the row leaves", async () => {
    using stack = new DisposableStack();
    const previousSettings = getClientSettings();
    stack.defer(() => __setClientSettingsForTests(previousSettings));
    __setClientSettingsForTests(DEFAULT_CLIENT_SETTINGS);
    const proj = project("t3code");
    const idle = threadShell(proj.id, 0);
    const other = threadShell(proj.id, 1);
    const running: EnvironmentThreadShell = {
      ...idle,
      runtime: {
        status: "running",
        activeRunId: RunId.make("run-active"),
        providerInstanceId: idle.providerInstanceId,
        providerName: null,
        lastError: null,
        updatedAt: "2026-01-01T00:05:00.000Z",
      },
    };
    for (const scope of [vi.mocked(readEnvironmentScope), vi.mocked(useEnvironmentScope)]) {
      scope.mockReturnValue(true);
      stack.defer(() => scope.mockRestore());
    }
    vi.mocked(useProjects).mockReturnValue([proj]);
    vi.mocked(useServerConfigEnvironmentIds).mockReturnValue(new Set([proj.environmentId]));
    vi.mocked(useThreadRouteTarget).mockReturnValue(null);
    vi.mocked(useHandleNewThread).mockReturnValue({
      activeDraftThread: null,
      activeThread: null,
      defaultProjectRef: { environmentId: proj.environmentId, projectId: proj.id },
      defaultProjectFallbackReady: true,
      handleNewThread: vi.fn().mockResolvedValue(null),
      routeDraftId: null,
      routeThreadRef: null,
    });
    const show = (...threads: EnvironmentThreadShell[]) => {
      vi.mocked(useQuietThreadShells).mockReturnValue(threads);
      return (
        <SidebarProvider>
          <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
        </SidebarProvider>
      );
    };
    await using screen = await render(show(idle, other));
    const row = (thread: EnvironmentThreadShell) =>
      screen.container.querySelector<HTMLElement>(`[data-sidebar-row="local:${thread.id}"]`);
    const title = screen.getByRole("textbox", { name: "Thread title" });
    const rename = async (thread: EnvironmentThreadShell) => {
      await vi.waitFor(() => expect(row(thread)).not.toBeNull());
      await act(() => row(thread)!.focus());
      await userEvent.keyboard("{F2}");
      await expect.element(title).toHaveFocus();
    };

    await rename(idle);
    await userEvent.keyboard("New");
    await screen.rerender(show(running, other));
    await userEvent.keyboard("er");
    await expect.element(title).toHaveValue("Newer");
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(row(idle)).toBeNull());

    await rename(other);
    await screen.rerender(show(running, { ...other, archivedAt: "2026-01-02T00:00:00.000Z" }));
    await vi.waitFor(() => expect(row(other)).toBeNull());
    await screen.rerender(show(running, other));
    await vi.waitFor(() => expect(row(other)).not.toBeNull());
    expect(title.query()).toBeNull();
  });
});

describe("sidebar settled pagination", () => {
  it("retries a failed page without revealing another one", async () => {
    // Threads below `loaded` are listed; a page past them fails while `failing` is set.
    let loaded = 0;
    let failing = false;
    const originalShelf = vi.mocked(shelfHooks.useOlderSettledShelf).getMockImplementation()!;
    using _shelf = vi.spyOn(shelfHooks, "useOlderSettledShelf").mockImplementation((input) => {
      const [, setVersion] = useState(0);
      if (!failing) loaded = Math.max(loaded, input.visibleCount);
      return {
        ...originalShelf(input),
        isListed: (thread) => Number(thread.id.split("-")[1]) < loaded,
        failed: input.visibleCount > loaded,
        retry: () => {
          if (input.visibleCount <= loaded) return;
          failing = false;
          setVersion((version) => version + 1);
        },
      };
    });
    const activeProject = project("active");
    const threads = Array.from({ length: 70 }, (_, index) =>
      makeThreadFixture({
        environmentId: activeProject.environmentId,
        projectId: activeProject.id,
        id: ThreadId.make(`settled-${String(index).padStart(2, "0")}`),
        title: `Settled thread ${index}`,
        settledOverride: "settled",
        settledAt: "2026-01-01T00:00:00.000Z",
      }),
    );
    vi.mocked(useProjects).mockReturnValue([activeProject]);
    vi.mocked(useQuietThreadShells).mockReturnValue(threads);
    vi.mocked(useServerConfigEnvironmentIds).mockReturnValue(
      new Set([activeProject.environmentId]),
    );
    await using screen = await render(
      <SidebarProvider>
        <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
      </SidebarProvider>,
    );
    const shelf = screen.container.querySelector<HTMLElement>(
      '[data-sidebar-row="shelf:settled"]',
    )!;
    if (shelf.getAttribute("aria-expanded") === "false") await act(() => shelf.click());
    const settledRows = () =>
      screen.container.querySelectorAll(
        '[data-sidebar-parent="shelf:settled"][data-sidebar-row]:not([data-sidebar-row="settled:more"])',
      ).length;
    const retryButton = screen.getByRole("button", {
      name: "Could not load older threads. Retry",
      exact: true,
    });
    const moreButton = screen.getByRole("button", { name: /^Show \d+ more$/ });

    await expect.element(moreButton).toBeInTheDocument();
    expect(settledRows()).toBe(10);

    failing = true;
    await act(() => (moreButton.element() as HTMLButtonElement).click());
    await expect.element(retryButton).toBeInTheDocument();
    expect(settledRows()).toBe(10);
    await act(() => (retryButton.element() as HTMLButtonElement).click());
    await expect.element(moreButton).toBeInTheDocument();
    expect(settledRows()).toBe(35);
  });

  // regression: #55393 one offline environment's failed page blocked revealing rows other environments already loaded
  it("reveals loaded rows while another environment's page has failed", async () => {
    const originalShelf = vi.mocked(shelfHooks.useOlderSettledShelf).getMockImplementation()!;
    using _shelf = vi.spyOn(shelfHooks, "useOlderSettledShelf").mockImplementation((input) => ({
      ...originalShelf(input),
      isListed: () => true,
      failed: true,
      retry: () => {},
    }));
    const activeProject = project("active");
    const threads = Array.from({ length: 70 }, (_, index) =>
      makeThreadFixture({
        environmentId: activeProject.environmentId,
        projectId: activeProject.id,
        id: ThreadId.make(`settled-${String(index).padStart(2, "0")}`),
        title: `Settled thread ${index}`,
        settledOverride: "settled",
        settledAt: "2026-01-01T00:00:00.000Z",
      }),
    );
    vi.mocked(useProjects).mockReturnValue([activeProject]);
    vi.mocked(useQuietThreadShells).mockReturnValue(threads);
    vi.mocked(useServerConfigEnvironmentIds).mockReturnValue(
      new Set([activeProject.environmentId]),
    );
    await using screen = await render(
      <SidebarProvider>
        <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
      </SidebarProvider>,
    );
    const shelf = screen.container.querySelector<HTMLElement>(
      '[data-sidebar-row="shelf:settled"]',
    )!;
    if (shelf.getAttribute("aria-expanded") === "false") await act(() => shelf.click());
    const settledRows = () =>
      screen.container.querySelectorAll(
        '[data-sidebar-parent="shelf:settled"][data-sidebar-row]:not([data-sidebar-row="settled:more"])',
      ).length;
    const more = () =>
      screen.container.querySelector<HTMLButtonElement>('[data-sidebar-row="settled:more"]')!;
    await expect.poll(() => more()).not.toBeNull();
    expect(settledRows()).toBe(10);

    await act(() => more().click());

    await expect.poll(settledRows).toBe(35);
  });
});

describe("sidebar settled placement", () => {
  // regression: #57384 a settled thread showed in Active while its environment's config was missing
  it("keeps a settled thread in Settled while its environment's config has not loaded", async () => {
    const activeProject = project("active");
    vi.mocked(useProjects).mockReturnValue([activeProject]);
    vi.mocked(useQuietThreadShells).mockReturnValue([
      makeThreadFixture({
        environmentId: activeProject.environmentId,
        projectId: activeProject.id,
        id: ThreadId.make("settled-thread"),
        title: "Settled thread",
        settledOverride: "settled",
        settledAt: "2026-01-01T00:00:00.000Z",
      }),
    ]);
    vi.mocked(useServerConfigEnvironmentIds).mockReturnValue(new Set());
    await using screen = await render(
      <SidebarProvider>
        <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
      </SidebarProvider>,
    );
    const shelf = () =>
      screen.container.querySelector<HTMLElement>('[data-sidebar-row="shelf:settled"]');
    await expect.poll(shelf).not.toBeNull();
    if (shelf()!.getAttribute("aria-expanded") === "false") await act(() => shelf()!.click());

    await expect
      .poll(
        () =>
          screen.container.querySelectorAll(
            '[data-sidebar-parent="shelf:settled"][data-sidebar-row]:not([data-sidebar-row="settled:more"])',
          ).length,
      )
      .toBe(1);
  });

  // regression: #61399 Settled rows drew the project icon after the layout hid it
  it("hides the project icon on a settled row when the layout hides it", async () => {
    const previousSettings = getClientSettings();
    __setClientSettingsForTests({
      ...DEFAULT_CLIENT_SETTINGS,
      sidebarRowLayout: { hidden: ["projectIcon"] },
    });
    const activeProject = project("active");
    vi.mocked(useProjects).mockReturnValue([activeProject]);
    vi.mocked(useQuietThreadShells).mockReturnValue([
      makeThreadFixture({
        environmentId: activeProject.environmentId,
        projectId: activeProject.id,
        id: ThreadId.make("settled-thread"),
        title: "Settled thread",
        settledOverride: "settled",
        settledAt: "2026-01-01T00:00:00.000Z",
      }),
    ]);
    await using screen = await render(
      <SidebarProvider>
        <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
      </SidebarProvider>,
    );
    await using _restore = {
      [Symbol.asyncDispose]: async () => __setClientSettingsForTests(previousSettings),
    };
    const shelf = () =>
      screen.container.querySelector<HTMLElement>('[data-sidebar-row="shelf:settled"]');
    await expect.poll(shelf).not.toBeNull();
    if (shelf()!.getAttribute("aria-expanded") === "false") await act(() => shelf()!.click());
    const settledRow = () =>
      screen.container.querySelector<HTMLElement>(
        '[data-sidebar-parent="shelf:settled"][data-sidebar-row]:not([data-sidebar-row="settled:more"])',
      );
    await expect.poll(settledRow).not.toBeNull();

    expect(settledRow()!.querySelector('[data-slot="project-monogram"]')).toBeNull();
  });
});
describe("sidebar thread card layout", () => {
  // bottega: Upstream's lane-geometry cases assert its own row's exact heights, which Bottega's
  // row shells do not share; these cases cover layout and interaction instead.
  const layoutThread = () =>
    makeThreadFixture({
      environmentId: project("web").environmentId,
      id: ThreadId.make("thread-plain"),
      projectId: project("web").id,
      title: "Thread plain",
      branch: "fix/login",
    });

  async function renderCardWithLayout(
    layout: Record<string, ReadonlyArray<string>>,
    // bottega: Allow multi-row fixtures for pinned card and grouped outline hover checks.
    threads: EnvironmentThreadShell | ReadonlyArray<EnvironmentThreadShell> = layoutThread(),
    // bottega: Exercise the same layout on project rows and inbox cards.
    folders = false,
  ) {
    const threadList = Array.isArray(threads) ? threads : [threads];
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(1280, 800);
    const style = document.createElement("style");
    style.textContent = appCss;
    document.head.append(style);
    const previousSettings = getClientSettings();
    // bottega: Project rows read their projected template from these same preferences.
    __setClientSettingsForTests({
      ...DEFAULT_CLIENT_SETTINGS,
      boringSidebarEnabled: folders,
      sidebarRowLayout: layout,
    });
    const shortProject = project("web");
    const environmentId = shortProject.environmentId;
    vi.mocked(useEnvironmentIdentities).mockReturnValue([{ environmentId, label: "This Mac" }]);
    vi.mocked(useServerConfigEnvironmentIds).mockReturnValue(new Set([environmentId]));
    vi.mocked(useProjects).mockReturnValue([shortProject]);
    // bottega: Pass the normalized thread list for multi-row layout fixtures.
    vi.mocked(useQuietThreadShells).mockReturnValue(threadList);
    vi.mocked(useThreadRouteTarget).mockReturnValue(null);
    vi.mocked(useHandleNewThread).mockReturnValue({
      activeDraftThread: null,
      activeThread: null,
      defaultProjectRef: { environmentId, projectId: shortProject.id },
      defaultProjectFallbackReady: true,
      handleNewThread: vi.fn().mockResolvedValue(null),
      routeDraftId: null,
      routeThreadRef: null,
    });
    const screen = await render(
      <SidebarProvider>
        <div className="flex w-64 min-w-0 flex-col overflow-hidden">
          <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
        </div>
      </SidebarProvider>,
    );
    return {
      screen,
      [Symbol.asyncDispose]: async () => {
        await screen[Symbol.asyncDispose]();
        style.remove();
        __setClientSettingsForTests(previousSettings);
        vi.mocked(useEnvironmentIdentities).mockRestore();
        await page.viewport(viewport.width, viewport.height);
      },
    };
  }

  // bottega: Empty sidebarRowLayout defaults to the single-line Minimal layout (hiding the project lane).
  it("an empty layout draws the minimal row by default", async () => {
    await using rendered = await renderCardWithLayout({});
    const { screen } = rendered;
    const card = screen.container.querySelector<HTMLElement>('[data-testid="sidebar-row-card"]');
    expect(card, "a card row renders").not.toBeNull();
    await expect.element(screen.getByText("Thread plain", { exact: true })).toBeInTheDocument();
    expect(card?.textContent).not.toContain("web");
  });

  // bottega: Verify Woke hover/focus swaps to a one-click neutral dismiss button, restores Snooze in place, and falls back locally when a loaded server omits lastVisitedAt.
  it("replaces the wake status with row actions on hover and keyboard focus", async () => {
    vi.mocked(useNowMinute).mockReturnValue("2026-01-01T10:01");
    const { lastVisitedAt: _ignored, ...baseThread } = layoutThread();
    const thread = {
      ...baseThread,
      settledOverride: "active" as const,
      snoozedAt: "2026-01-01T09:00:00.000Z",
      snoozedUntil: "2026-01-01T10:00:00.000Z",
    };
    const previousVisits = useUiStateStore.getState().threadLastVisitedAtById;
    useUiStateStore.setState({ threadLastVisitedAtById: {} });
    vi.mocked(readEnvironmentServerConfigLoaded).mockReturnValue(true);
    vi.mocked(readThreadShell).mockReturnValue(thread);
    try {
      // bottega: Only the postcard itself can acknowledge an unread letter.
      {
        await using unread = await renderCardWithLayout(
          {},
          {
            ...thread,
            snoozeLetter: { text: "Read me first", sentAt: thread.snoozedAt },
          },
        );
        const row = unread.screen.getByTestId("sidebar-row-card");
        await expect.element(row.getByText("Woke", { exact: true })).toBeVisible();
        await userEvent.hover(row);
        await expect
          .element(row.getByRole("button", { name: "Dismiss Woke notification" }))
          .not.toBeInTheDocument();
        await commands.resetPointer();
      }
      await using rendered = await renderCardWithLayout({}, thread);
      const card = rendered.screen.getByTestId("sidebar-row-card");
      const woke = card.getByText("Woke", { exact: true });
      const dismissWoke = card.getByRole("button", { name: "Dismiss Woke notification" });
      const isWokeVisible = () => woke.element().checkVisibility({ opacityProperty: true });
      expect(isWokeVisible()).toBe(true);
      await userEvent.hover(card);
      expect(dismissWoke.element().checkVisibility({ opacityProperty: true })).toBe(true);
      expect(dismissWoke.element().getAttribute("aria-haspopup")).toBeNull();
      expect(isWokeVisible()).toBe(false);
      await commands.resetPointer();
      expect(isWokeVisible()).toBe(true);
      expect(woke.element().closest("button")).toBeNull();
      (card.element() as HTMLElement).focus();
      await userEvent.tab();
      await expect.element(dismissWoke).toHaveFocus();
      expect(isWokeVisible()).toBe(false);
      // Clicking the one-click dismiss control clears Woke immediately and restores Snooze in place.
      await userEvent.click(dismissWoke);
      await expect.element(card.getByText("Woke", { exact: true })).not.toBeInTheDocument();
      await expect.element(card.getByRole("button", { name: "Snooze thread" })).toBeInTheDocument();
    } finally {
      vi.mocked(readEnvironmentServerConfigLoaded).mockRestore();
      vi.mocked(readThreadShell).mockRestore();
      useUiStateStore.setState({ threadLastVisitedAtById: previousVisits });
    }
  });

  // bottega: Reveal an unpin icon button left of Snooze on hover/focus without overlapping grouped titles.
  it("reveals Unpin left of Snooze on hover and keyboard focus and dispatches unpin", async () => {
    using stack = new DisposableStack();
    const unpinCommand = vi.fn().mockResolvedValue(AsyncResult.success(undefined));
    const otherCommand = vi.fn().mockResolvedValue(AsyncResult.success(undefined));
    const pinnedThread = {
      ...layoutThread(),
      id: ThreadId.make("thread-pinned"),
      title: "Pinned task with a long title",
      pinnedAt: "2026-01-01T09:00:00.000Z",
    };
    const groupedPinnedThread = {
      ...layoutThread(),
      id: ThreadId.make("thread-grouped-pinned"),
      title: "Grouped pinned task with a very long title to check overlap",
      pinnedAt: "2026-01-01T08:00:00.000Z",
      group: { id: "grp-pinned", name: "Pinned Group" },
    };
    const groupedPeerThread = {
      ...layoutThread(),
      id: ThreadId.make("thread-grouped-peer"),
      title: "Grouped peer task",
      pinnedAt: "2026-01-01T07:00:00.000Z",
      group: { id: "grp-pinned", name: "Pinned Group" },
    };
    const allThreads = [pinnedThread, groupedPinnedThread, groupedPeerThread];
    const pinnedKey = scopedThreadKey(scopeThreadRef(pinnedThread.environmentId, pinnedThread.id));
    vi.mocked(readEnvironmentServerConfigLoaded).mockReturnValue(true);
    vi.mocked(useEnvironmentScope).mockReturnValue(true);
    vi.mocked(readEnvironmentScope).mockReturnValue(true);
    vi.mocked(readThreadShell).mockImplementation(
      (ref) => allThreads.find((thread) => thread.id === ref.threadId) ?? null,
    );
    vi.mocked(useOrchestrationCommand).mockImplementation((mutation) =>
      mutation === threadEnvironment.unpin ? unpinCommand : otherCommand,
    );
    stack.defer(() => {
      ThreadUndo.invalidate("pin", pinnedKey);
      vi.mocked(readEnvironmentServerConfigLoaded).mockRestore();
      vi.mocked(useEnvironmentScope).mockRestore();
      vi.mocked(readEnvironmentScope).mockRestore();
      vi.mocked(readThreadShell).mockRestore();
      vi.mocked(useOrchestrationCommand).mockReset();
    });

    await using rendered = await renderCardWithLayout(
      {
        top: ["projectIcon", "title", "spacer", "time"],
        middle: [],
        bottom: [],
        hidden: [
          "projectName",
          "environment:wide",
          "branch:wide",
          "terminals",
          "devices",
          "subagents",
          "pullRequest",
          "issues",
          "agents",
        ],
      },
      allThreads,
    );
    const { screen } = rendered;
    const pinnedCard = page.elementLocator(
      screen.container.querySelector('[data-thread-item$="thread-pinned"] [data-sidebar-row]')!,
    );
    const unpinButton = pinnedCard.getByRole("button", { name: "Unpin thread" });
    const snoozeButton = pinnedCard.getByRole("button", { name: "Snooze thread" });
    expect(unpinButton.element().checkVisibility({ opacityProperty: true })).toBe(false);

    // Hovering reveals Unpin to the left of Snooze and clicking it dispatches only the unpin mutation.
    await userEvent.hover(pinnedCard);
    expect(unpinButton.element().checkVisibility({ opacityProperty: true })).toBe(true);
    expect(snoozeButton.element().checkVisibility({ opacityProperty: true })).toBe(true);
    expect(unpinButton.element().getBoundingClientRect().right).toBeLessThanOrEqual(
      snoozeButton.element().getBoundingClientRect().left,
    );

    await userEvent.click(unpinButton);
    await vi.waitFor(() => {
      expect(unpinCommand).toHaveBeenCalledWith(
        expect.objectContaining({
          environmentId: pinnedThread.environmentId,
          input: { threadId: pinnedThread.id },
        }),
      );
    });
    expect(otherCommand).not.toHaveBeenCalled();

    // Keyboard focus reveals Unpin first when tabbing from the pinned row.
    await commands.resetPointer();
    expect(unpinButton.element().checkVisibility({ opacityProperty: true })).toBe(false);
    (pinnedCard.element() as HTMLElement).focus();
    await userEvent.tab();
    await expect.element(unpinButton).toHaveFocus();
    expect(unpinButton.element().checkVisibility({ opacityProperty: true })).toBe(true);

    // Grouped pinned outline rows expand their hover action slot so Unpin does not overlap the title.
    const outlineRow = page.elementLocator(
      screen.container.querySelector(
        '[data-thread-item$="thread-grouped-pinned"] [data-sidebar-row]',
      )!,
    );
    const outlineUnpin = outlineRow.getByRole("button", { name: "Unpin thread" });
    const outlineSnooze = outlineRow.getByRole("button", { name: "Snooze thread" });
    const outlineTitle = outlineRow.getByText(groupedPinnedThread.title, { exact: true });
    await userEvent.hover(outlineRow);
    await vi.waitFor(() => {
      expect(outlineUnpin.element().checkVisibility({ opacityProperty: true })).toBe(true);
    });
    expect(outlineUnpin.element().getBoundingClientRect().right).toBeLessThanOrEqual(
      outlineSnooze.element().getBoundingClientRect().left,
    );
    expect(outlineTitle.element().getBoundingClientRect().right).toBeLessThanOrEqual(
      outlineUnpin.element().getBoundingClientRect().left,
    );
  });

  // bottega: The template alone controls row height, including wrapped titles and missing fields.
  it("keeps a wrapped project title above its second line", async () => {
    const thread = {
      ...layoutThread(),
      title: "Compare changes to the project sidebar on desktop and mobile before shipping",
    };
    await using rendered = await renderCardWithLayout(
      { top: ["title:wrap", "time"], bottom: ["branch"] },
      thread,
      true,
    );
    const row = rendered.screen.getByTestId("sidebar-row-folder");
    const title = row.getByText(thread.title, { exact: true }).element().getBoundingClientRect();
    const branch = row.getByText("fix/login").element().getBoundingClientRect();
    expect(title.height).toBeGreaterThan(24);
    expect(title.bottom).toBeLessThanOrEqual(branch.top);
  });

  it("reserves a full second line for an absent field only when requested", async () => {
    const layout = { top: ["projectIcon", "title", "time"], middle: ["pullRequest"] };
    const height = async (keep: string[]) => {
      await using rendered = await renderCardWithLayout({ ...layout, keep });
      return rendered.screen.getByTestId("sidebar-row-card").element().getBoundingClientRect()
        .height;
    };
    expect((await height(["middle", "bottom"])) - (await height([]))).toBeGreaterThanOrEqual(16);
  });

  // bottega: Collapsing the first line must leave the row actions on the next line.
  it("keeps hover actions beside the title when the first line folds", async () => {
    await using rendered = await renderCardWithLayout({
      top: ["pullRequest"],
      middle: ["title", "spacer", "time"],
      hidden: ["projectIcon"],
    });
    const card = rendered.screen.getByTestId("sidebar-row-card");
    await userEvent.hover(card);
    const snooze = card.getByRole("button", { name: "Snooze thread" }).element();
    expect(snooze.checkVisibility({ opacityProperty: true })).toBe(true);
    const title = card.getByText("Thread plain").element().getBoundingClientRect();
    const action = snooze.getBoundingClientRect();
    expect(action.top).toBeLessThan(title.bottom);
    expect(action.bottom).toBeGreaterThan(title.top);
  });

  // bottega: An idle thread has no status to show when Time is hidden.
  it("omits idle time on cards and grouped rows in a title-only template", async () => {
    const grouped = ["First", "Second"].map((title) => ({
      ...layoutThread(),
      id: ThreadId.make(`grouped-${title}`),
      title,
      group: { id: "title-only", name: "Title only" },
    }));
    await using rendered = await renderCardWithLayout(
      { top: ["title"], hidden: ["time", "projectIcon"] },
      [layoutThread(), ...grouped],
    );
    const card = rendered.screen.getByTestId("sidebar-row-card");
    expect(card.element().textContent?.trim()).toBe("Thread plain");
    const groupedRow = rendered.screen.getByTestId("sidebar-row-outline").first();
    expect(groupedRow.element().textContent?.trim()).toMatch(/^(First|Second)$/);
  });

  it("a customized layout hides and moves items", async () => {
    await using rendered = await renderCardWithLayout({
      top: ["projectIcon", "spacer", "time"],
      middle: ["title"],
      bottom: ["branch", "spacer", "agents"],
      hidden: ["projectName", "terminals", "pullRequest", "issues", "environment"],
    });
    const { screen } = rendered;
    const card = screen.container.querySelector<HTMLElement>('[data-testid="sidebar-row-card"]')!;
    expect(card).not.toBeNull();
    // The project name is hidden, the branch moves onto the bottom line.
    expect(card.textContent).not.toContain("web");
    expect(card.textContent).toContain("fix/login");
    await expect.element(screen.getByText("Thread plain", { exact: true })).toBeInTheDocument();
  });
});

describe("sidebar folder row actions", () => {
  it("offers snooze on an active thread row inside a boring sidebar folder", async () => {
    using stack = new DisposableStack();
    const style = document.createElement("style");
    style.textContent = appCss;
    document.head.append(style);
    stack.defer(() => style.remove());
    const previousSettings = getClientSettings();
    stack.defer(() => __setClientSettingsForTests(previousSettings));
    __setClientSettingsForTests({ ...DEFAULT_CLIENT_SETTINGS, boringSidebarEnabled: true });

    const activeProject = project("active");
    const environmentId = activeProject.environmentId;
    const thread = threadShell(activeProject.id, 0);
    vi.mocked(useServerConfigEnvironmentIds).mockReturnValue(new Set([environmentId]));
    vi.mocked(useProjects).mockReturnValue([activeProject]);
    vi.mocked(useQuietThreadShells).mockReturnValue([thread]);
    vi.mocked(useThreadRouteTarget).mockReturnValue(null);
    vi.mocked(useHandleNewThread).mockReturnValue({
      activeDraftThread: null,
      activeThread: null,
      defaultProjectRef: { environmentId, projectId: activeProject.id },
      defaultProjectFallbackReady: true,
      handleNewThread: vi.fn().mockResolvedValue(null),
      routeDraftId: null,
      routeThreadRef: null,
    });

    await using screen = await render(
      <SidebarProvider>
        <div className="flex w-64 min-w-0 flex-col overflow-hidden">
          <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
        </div>
      </SidebarProvider>,
    );
    const row = screen.getByTestId("sidebar-row-folder").filter({ hasText: thread.title });
    await expect.element(row.getByRole("button", { name: "Settle thread" })).toBeInTheDocument();
    await expect.element(row.getByRole("button", { name: "Snooze thread" })).toBeInTheDocument();

    // Hovered, the actions keep the slot's height and the hidden status label takes no clicks.
    await userEvent.hover(row);
    const settle = row.getByRole("button", { name: "Settle thread" }).element();
    const actions = settle.parentElement;
    const label = actions?.previousElementSibling;
    expect(label && getComputedStyle(label).pointerEvents).toBe("none");
    expect(actions?.getBoundingClientRect().height).toBe(24);
    for (const name of ["Settle thread", "Snooze thread"]) {
      expect(row.getByRole("button", { name }).element().getBoundingClientRect().height).toBe(20);
    }
  });

  it("shows the running subagents badge on a Working thread with no pending background tasks", async () => {
    await using _viewport = await useDesktopViewport();
    using stack = new DisposableStack();
    const previousSettings = getClientSettings();
    stack.defer(() => __setClientSettingsForTests(previousSettings));
    // bottega: Bottega keeps its fixed row design by default; subagent badges render in customized lane layouts.
    __setClientSettingsForTests({
      ...DEFAULT_CLIENT_SETTINGS,
      sidebarRowLayout: {
        top: ["projectIcon", "projectName", "spacer", "time"],
        middle: ["title"],
        bottom: ["subagents", "spacer", "agents"],
        hidden: [],
      },
    });
    const proj = project("t3code");
    const workingWithSubagents = makeThreadFixture({
      environmentId: proj.environmentId,
      id: ThreadId.make("thread-working-subagents"),
      projectId: proj.id,
      title: "J: Three-Tier Telemetry Privacy Audit",
      runtime: {
        status: "running",
        activeRunId: RunId.make("run-active"),
        providerInstanceId: ProviderInstanceId.make("codex"),
        providerName: "codex",
        lastError: null,
        updatedAt: "2026-06-20T00:05:00.000Z",
      },
      latestRun: {
        runId: RunId.make("run-active"),
        status: "running",
        requestedAt: "2026-06-20T00:00:00.000Z",
        startedAt: "2026-06-20T00:00:00.000Z",
        completedAt: null,
        assistantMessageId: null,
      },
      pendingBackgroundTasks: [],
      runningSubagentCount: 4,
    });
    const workingWithoutSubagents = makeThreadFixture({
      environmentId: proj.environmentId,
      id: ThreadId.make("thread-working-solo"),
      projectId: proj.id,
      title: "Solo working thread",
      runtime: {
        status: "running",
        activeRunId: RunId.make("run-solo"),
        providerInstanceId: ProviderInstanceId.make("codex"),
        providerName: "codex",
        lastError: null,
        updatedAt: "2026-06-20T00:05:00.000Z",
      },
      latestRun: {
        runId: RunId.make("run-solo"),
        status: "running",
        requestedAt: "2026-06-20T00:00:00.000Z",
        startedAt: "2026-06-20T00:00:00.000Z",
        completedAt: null,
        assistantMessageId: null,
      },
      pendingBackgroundTasks: [],
    });

    vi.mocked(useProjects).mockReturnValue([proj]);
    vi.mocked(useQuietThreadShells).mockReturnValue([
      workingWithSubagents,
      workingWithoutSubagents,
    ]);
    vi.mocked(useThreadRouteTarget).mockReturnValue(null);
    vi.mocked(useHandleNewThread).mockReturnValue({
      activeDraftThread: null,
      activeThread: null,
      defaultProjectRef: { environmentId: proj.environmentId, projectId: proj.id },
      defaultProjectFallbackReady: true,
      handleNewThread: vi.fn().mockResolvedValue(null),
      routeDraftId: null,
      routeThreadRef: null,
    });

    await using screen = await render(
      <SidebarProvider>
        <div className="flex w-64 min-w-0 flex-col overflow-hidden">
          <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
        </div>
      </SidebarProvider>,
    );

    const workingToggle = screen.getByRole("button", { name: /^Working\s*2$/ });
    if (workingToggle.element().getAttribute("aria-expanded") !== "true") {
      await userEvent.click(workingToggle);
    }

    await expect.element(screen.getByText(workingWithSubagents.title)).toBeVisible();
    await expect.element(screen.getByText(workingWithoutSubagents.title)).toBeVisible();

    const withBadgeRow = screen.container.querySelector<HTMLElement>(
      '[data-thread-item$="thread-working-subagents"]',
    )!;
    const withoutBadgeRow = screen.container.querySelector<HTMLElement>(
      '[data-thread-item$="thread-working-solo"]',
    )!;

    const badge = withBadgeRow.querySelector('[role="img"][aria-label="4 subagents running"]');
    expect(badge).not.toBeNull();
    expect(badge?.textContent).toBe("4");
    expect(withoutBadgeRow.querySelector('[role="img"][aria-label*="subagent"]')).toBeNull();
  });

  // bottega: Idle rows on offline, connecting, or reconnecting computers show their status beside the computer label.
  it("shows Offline, Connecting, and Reconnecting indicators on idle rows for non-online computers", async () => {
    using stack = new DisposableStack();
    const previousSettings = getClientSettings();
    stack.defer(() => __setClientSettingsForTests(previousSettings));
    // bottega: The default Minimal layout hides the computer lane; use the 3-line Standard preset to verify computer labels alongside status.
    __setClientSettingsForTests({
      ...DEFAULT_CLIENT_SETTINGS,
      sidebarRowLayout: storedSidebarRowLayout(
        applySidebarRowPreset(DEFAULT_SIDEBAR_ROW_LAYOUT, "standard"),
      ),
    });
    const macMini = EnvironmentId.make("env-mac-mini");
    const macBook = EnvironmentId.make("env-macbook-pro");
    const studioMac = EnvironmentId.make("env-studio-mac");
    const airBook = EnvironmentId.make("env-airbook");
    const miniProject: Project = {
      ...project("bottega"),
      environmentId: macMini,
      id: ProjectId.make("proj-mini"),
    };
    const mbpProject: Project = {
      ...project("my-data"),
      environmentId: macBook,
      id: ProjectId.make("proj-mbp"),
    };
    const studioProject: Project = {
      ...project("studio-app"),
      environmentId: studioMac,
      id: ProjectId.make("proj-studio"),
    };
    const airProject: Project = {
      ...project("air-notes"),
      environmentId: airBook,
      id: ProjectId.make("proj-air"),
    };
    const onlineThread: EnvironmentThreadShell = {
      ...threadShell(miniProject.id, 0),
      environmentId: macMini,
      id: ThreadId.make("thread-mini"),
      title: "Online Mac mini task",
      connectionPhase: "connected",
    };
    const offlineThread: EnvironmentThreadShell = {
      ...threadShell(mbpProject.id, 1),
      environmentId: macBook,
      id: ThreadId.make("thread-mbp"),
      title: "Offline MacBook Pro task",
      connectionPhase: "reconnecting",
    };
    const connectingThread: EnvironmentThreadShell = {
      ...threadShell(studioProject.id, 2),
      environmentId: studioMac,
      id: ThreadId.make("thread-studio"),
      title: "Connecting Studio Mac task",
      connectionPhase: "connecting",
    };
    const reconnectingThread: EnvironmentThreadShell = {
      ...threadShell(airProject.id, 3),
      environmentId: airBook,
      id: ThreadId.make("thread-air"),
      title: "Reconnecting AirBook task",
      connectionPhase: "reconnecting",
    };

    const settledOfflineThread: EnvironmentThreadShell = {
      ...threadShell(mbpProject.id, 4),
      environmentId: macBook,
      id: ThreadId.make("thread-mbp-settled"),
      title: "Settled offline MacBook Pro task",
      connectionPhase: "reconnecting",
      settledOverride: "settled",
      settledAt: "2026-01-01T00:00:00.000Z",
    };

    vi.mocked(useEnvironmentIdentities).mockReturnValue([
      { environmentId: macMini, label: "Mac mini" },
      { environmentId: macBook, label: "MacBook Pro" },
      { environmentId: studioMac, label: "Studio Mac" },
      { environmentId: airBook, label: "AirBook" },
    ]);
    vi.mocked(useConnectedEnvironmentIds).mockReturnValue([macMini]);
    vi.mocked(useEnvironmentAvailabilityById).mockReturnValue(
      new Map([
        [macBook, "offline"],
        [studioMac, "connecting"],
        [airBook, "reconnecting"],
      ]),
    );
    vi.mocked(useServerConfigEnvironmentIds).mockReturnValue(new Set([macBook]));
    stack.defer(() => {
      vi.mocked(useServerConfigEnvironmentIds).mockReset();
    });
    vi.mocked(usePrimaryEnvironmentId).mockReturnValue(macMini);
    vi.mocked(useProjects).mockReturnValue([miniProject, mbpProject, studioProject, airProject]);
    vi.mocked(useQuietThreadShells).mockReturnValue([
      onlineThread,
      offlineThread,
      connectingThread,
      reconnectingThread,
      settledOfflineThread,
    ]);
    vi.mocked(useThreadRouteTarget).mockReturnValue(null);
    vi.mocked(useHandleNewThread).mockReturnValue({
      activeDraftThread: null,
      activeThread: null,
      defaultProjectRef: { environmentId: macMini, projectId: miniProject.id },
      defaultProjectFallbackReady: true,
      handleNewThread: vi.fn().mockResolvedValue(null),
      routeDraftId: null,
      routeThreadRef: null,
    });

    await using screen = await render(
      <SidebarProvider>
        <div className="flex w-72 min-w-0 flex-col overflow-hidden">
          <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
        </div>
      </SidebarProvider>,
    );

    const onlineRow = page.elementLocator(
      screen.container.querySelector('[data-thread-item$="thread-mini"]')!,
    );
    const offlineRow = page.elementLocator(
      screen.container.querySelector('[data-thread-item$="thread-mbp"]')!,
    );
    const connectingRow = page.elementLocator(
      screen.container.querySelector('[data-thread-item$="thread-studio"]')!,
    );
    const reconnectingRow = page.elementLocator(
      screen.container.querySelector('[data-thread-item$="thread-air"]')!,
    );
    await expect.element(onlineRow).toBeVisible();
    await expect.element(offlineRow).toBeVisible();
    await expect.element(connectingRow).toBeVisible();
    await expect.element(reconnectingRow).toBeVisible();

    await expect.element(offlineRow.getByText("MacBook Pro")).toBeVisible();
    await expect.element(offlineRow.getByText("Offline")).toBeVisible();
    await expect.element(connectingRow.getByText("Studio Mac")).toBeVisible();
    await expect.element(connectingRow.getByText("Connecting")).toBeVisible();
    await expect.element(reconnectingRow.getByText("AirBook")).toBeVisible();
    await expect.element(reconnectingRow.getByText("Reconnecting")).toBeVisible();

    expect(
      offlineRow.element().querySelector('[role="button"]')?.getAttribute("aria-label"),
    ).toContain("Offline");
    expect(
      connectingRow.element().querySelector('[role="button"]')?.getAttribute("aria-label"),
    ).toContain("Connecting");
    expect(
      reconnectingRow.element().querySelector('[role="button"]')?.getAttribute("aria-label"),
    ).toContain("Reconnecting");

    const settledToggle = screen.getByRole("button", { name: /^Settled\s*1$/ });
    if (settledToggle.element().getAttribute("aria-expanded") !== "true") {
      await userEvent.click(settledToggle);
    }
    const settledOfflineRow = page.elementLocator(
      screen.container.querySelector('[data-thread-item$="thread-mbp-settled"]')!,
    );
    await expect.element(settledOfflineRow).toBeVisible();
    expect(
      settledOfflineRow.element().querySelector('[data-sidebar-host-status="offline"]'),
    ).not.toBeNull();
    expect(
      settledOfflineRow.element().querySelector('[role="button"]')?.getAttribute("aria-label"),
    ).toContain("Offline");

    expect(onlineRow.element().textContent).not.toContain("Offline");
    expect(onlineRow.element().textContent).not.toContain("Connecting");
    expect(onlineRow.element().textContent).not.toContain("Reconnecting");
  });
});

describe("sidebar thread group collapse", () => {
  // regression: #51884 toggling a group in Snoozed collapsed the same group in Active above it
  it("expands a group in Snoozed without collapsing it in Active", async () => {
    using stack = new DisposableStack();
    for (const key of ["t3code:sidebar:collapsed-groups", "t3code:sidebar:snoozed-expanded"]) {
      const previous = window.localStorage.getItem(key);
      stack.defer(() =>
        previous === null
          ? window.localStorage.removeItem(key)
          : window.localStorage.setItem(key, previous),
      );
    }
    window.localStorage.removeItem("t3code:sidebar:collapsed-groups");
    window.localStorage.setItem("t3code:sidebar:snoozed-expanded", "true");

    const proj = project("t3code");
    const group = { id: "shared-group", name: "Shared Group" };
    const thread = (id: string, snoozed: boolean) =>
      makeThreadFixture({
        environmentId: proj.environmentId,
        id: ThreadId.make(id),
        projectId: proj.id,
        title: id,
        group,
        ...(snoozed
          ? { snoozedAt: "2026-01-01T00:00:00.000Z", snoozedUntil: "2099-01-01T00:00:00.000Z" }
          : {}),
      });

    vi.mocked(useProjects).mockReturnValue([proj]);
    vi.mocked(useQuietThreadShells).mockReturnValue([
      thread("active-1", false),
      thread("active-2", false),
      thread("snoozed-1", true),
      thread("snoozed-2", true),
    ]);
    vi.mocked(useServerConfigEnvironmentIds).mockReturnValue(new Set([proj.environmentId]));
    vi.mocked(useThreadRouteTarget).mockReturnValue(null);
    vi.mocked(useHandleNewThread).mockReturnValue({
      activeDraftThread: null,
      activeThread: null,
      defaultProjectRef: { environmentId: proj.environmentId, projectId: proj.id },
      defaultProjectFallbackReady: true,
      handleNewThread: vi.fn().mockResolvedValue(null),
      routeDraftId: null,
      routeThreadRef: null,
    });

    await using screen = await render(
      <SidebarProvider>
        <div className="flex w-64 min-w-0 flex-col overflow-hidden">
          <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
        </div>
      </SidebarProvider>,
    );

    const heading = (section: string) =>
      screen.container.querySelector<HTMLButtonElement>(
        `button[data-sidebar-row="group:${section}:shared-group"]`,
      )!;
    await expect.element(heading("snoozed")).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(heading("snoozed"));
    await expect.element(heading("snoozed")).toHaveAttribute("aria-expanded", "true");
    expect(heading("active").getAttribute("aria-expanded")).toBe("true");

    // A bulk delete must spare selected rows the heading hides.
    const selection = useThreadSelectionStore.getState();
    stack.defer(() => selection.clearSelection());
    const modifier = isMacPlatform(navigator.platform) ? "Meta" : "Control";
    for (const id of ["active-1", "snoozed-1"]) {
      await userEvent.click(screen.getByText(id, { exact: true }), { modifiers: [modifier] });
    }
    expect(useThreadSelectionStore.getState().selectedThreadKeys.size).toBe(2);
    await userEvent.click(heading("snoozed"));
    await expect.element(heading("snoozed")).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(screen.getByText("active-1", { exact: true }), { button: "right" });
    await expect.element(page.getByText("Delete (1)", { exact: true })).toBeVisible();
    await userEvent.keyboard("{Escape}");
  });
});

describe("sidebar thread group rows", () => {
  // regression: #62559 grouped rows drew the project icon after the layout hid it
  it("hides the project icon on a grouped row when the layout hides it", async () => {
    const previousSettings = getClientSettings();
    __setClientSettingsForTests({
      ...DEFAULT_CLIENT_SETTINGS,
      sidebarRowLayout: { hidden: ["projectIcon"] },
    });
    await using _restore = {
      [Symbol.asyncDispose]: async () => __setClientSettingsForTests(previousSettings),
    };
    const activeProject = project("active");
    vi.mocked(useProjects).mockReturnValue([activeProject]);
    vi.mocked(useQuietThreadShells).mockReturnValue([
      makeThreadFixture({
        environmentId: activeProject.environmentId,
        projectId: activeProject.id,
        id: ThreadId.make("grouped-thread"),
        title: "Grouped thread",
        group: { id: "icon-group", name: "Icon group" },
      }),
    ]);
    vi.mocked(useServerConfigEnvironmentIds).mockReturnValue(
      new Set([activeProject.environmentId]),
    );
    await using screen = await render(
      <SidebarProvider>
        <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
      </SidebarProvider>,
    );
    const groupedRow = () =>
      screen.container.querySelector<HTMLElement>('[data-testid="sidebar-row-outline"]');
    await expect.poll(groupedRow).not.toBeNull();

    expect(groupedRow()!.querySelector('[data-slot="project-monogram"]')).toBeNull();
  });
});
describe("sidebar thread project name", () => {
  // regression: #57096 a thread in a repository's subfolder project showed the repository's name
  it("names a subfolder project, not its repository group, on the thread row", async () => {
    const repositoryIdentity = {
      canonicalKey: "github.com/example-org/demo-repo",
      locator: {
        source: "git-remote" as const,
        remoteName: "origin",
        remoteUrl: "https://github.com/example-org/demo-repo.git",
      },
      provider: SourceControlProviderKind.make("github"),
      owner: "example-org",
      name: "demo-repo",
      displayName: "example-org/demo-repo",
      rootPath: "/projects/demo-repo",
    };
    const root = {
      ...project("demo-repo"),
      workspaceRoot: "/projects/demo-repo",
      repositoryIdentity,
    };
    const storefront = {
      ...project("storefront"),
      workspaceRoot: "/projects/demo-repo/apps/storefront",
      repositoryIdentity,
    };
    vi.mocked(useProjects).mockReturnValue([root, storefront]);
    vi.mocked(useQuietThreadShells).mockReturnValue([threadShell(storefront.id, 0)]);
    vi.mocked(useThreadRouteTarget).mockReturnValue(null);

    await using screen = await render(
      <SidebarProvider>
        <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
      </SidebarProvider>,
    );

    await expect.element(screen.getByText("Thread 0").first()).toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: "Thread 0, storefront" }))
      .toBeInTheDocument();
  });
});

// bottega: Keep Apps fixed above the scroll region while pinned sidebar entries scroll with threads.
describe("sidebar scroll region", () => {
  it("keeps Apps fixed while pinned sidebar items scroll and toggles the top divider", async () => {
    using stack = new DisposableStack();
    const style = document.createElement("style");
    style.textContent = appCss;
    document.head.append(style);
    stack.defer(() => style.remove());

    const keys = ["bottega.directory.space", "bottega.directory.pull-requests"] as const;
    for (const key of keys) {
      const previous = window.localStorage.getItem(key);
      stack.defer(() =>
        previous === null
          ? window.localStorage.removeItem(key)
          : window.localStorage.setItem(key, previous),
      );
      window.localStorage.setItem(key, "true");
    }

    const activeProject = project("scroll-demo");
    const threads = Array.from({ length: 12 }, (_, index) => threadShell(activeProject.id, index));
    vi.mocked(useProjects).mockReturnValue([activeProject]);
    vi.mocked(useQuietThreadShells).mockReturnValue(threads);
    vi.mocked(useThreadRouteTarget).mockReturnValue(null);
    vi.mocked(useHandleNewThread).mockReturnValue({
      activeDraftThread: null,
      activeThread: null,
      defaultProjectRef: {
        environmentId: activeProject.environmentId,
        projectId: activeProject.id,
      },
      defaultProjectFallbackReady: true,
      handleNewThread: vi.fn().mockResolvedValue(null),
      routeDraftId: null,
      routeThreadRef: null,
    });

    await using screen = await render(
      <SidebarProvider>
        <div className="flex h-72 w-64 min-w-0 flex-col overflow-hidden bg-sidebar">
          <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
        </div>
      </SidebarProvider>,
    );

    const viewport = screen.container.querySelector<HTMLElement>(
      '[data-slot="scroll-area-viewport"]',
    )!;
    const scrollArea = viewport.parentElement!;
    const newThreadButton = screen
      .getByRole("button", { name: "New thread", exact: true })
      .element();
    const appsLink = screen.getByRole("link", { name: "Apps", exact: true }).element();
    const spaceLink = screen.getByRole("link", { name: "Space", exact: true }).element();
    const pullRequestsLink = screen
      .getByRole("link", { name: "Pull requests", exact: true })
      .element();
    const dividerOpacity = () =>
      Number.parseFloat(getComputedStyle(scrollArea, "::before").opacity);

    expect(viewport.contains(appsLink)).toBe(false);
    expect(viewport.contains(spaceLink)).toBe(true);
    expect(viewport.contains(pullRequestsLink)).toBe(true);

    const appsTopBefore = appsLink.getBoundingClientRect().top;
    const spaceTopBefore = spaceLink.getBoundingClientRect().top;
    const newThreadToAppsPitch = appsTopBefore - newThreadButton.getBoundingClientRect().top;
    const appsToSpacePitch = spaceTopBefore - appsTopBefore;
    expect(Math.abs(appsToSpacePitch - newThreadToAppsPitch)).toBeLessThanOrEqual(1);

    await vi.waitFor(() => {
      expect(viewport.scrollHeight).toBeGreaterThan(viewport.clientHeight);
      expect(scrollArea.hasAttribute("data-overflow-y-start")).toBe(false);
      expect(dividerOpacity()).toBe(0);
    });

    viewport.scrollTop = 64;
    viewport.dispatchEvent(new Event("scroll"));
    await vi.waitFor(() => {
      expect(scrollArea.hasAttribute("data-overflow-y-start")).toBe(true);
      expect(dividerOpacity()).toBe(1);
      expect(
        getComputedStyle(viewport).getPropertyValue("--tw-mask-top-from-position").trim(),
      ).toBe("100%");
    });
    expect(appsLink.getBoundingClientRect().top).toBe(appsTopBefore);
    expect(spaceLink.getBoundingClientRect().top).toBeLessThan(spaceTopBefore);

    viewport.scrollTop = 0;
    viewport.dispatchEvent(new Event("scroll"));
    await vi.waitFor(() => {
      expect(scrollArea.hasAttribute("data-overflow-y-start")).toBe(false);
      expect(dividerOpacity()).toBe(0);
    });
    expect(spaceLink.getBoundingClientRect().top).toBe(spaceTopBefore);
  });
});

describe("sidebar thread hover card", () => {
  it("lays a right-to-left machine name out right to left", async () => {
    using stack = new DisposableStack();
    // bottega: Size project icons as in the desktop app so loading one cannot move the row out of hover.
    await using _viewport = await useDesktopViewport();
    const style = document.createElement("style");
    style.textContent = appCss;
    document.head.append(style);
    stack.defer(() => style.remove());
    const activeProject = project("active");
    const machineName = "حاسوب المكتب الرئيسي في الطابق الثاني";
    vi.mocked(useProjects).mockReturnValue([activeProject]);
    vi.mocked(useQuietThreadShells).mockReturnValue([threadShell(activeProject.id, 0)]);
    vi.mocked(useEnvironmentIdentities).mockReturnValue([
      { environmentId: activeProject.environmentId, label: machineName },
    ]);
    stack.defer(() => vi.mocked(useEnvironmentIdentities).mockRestore());
    await using screen = await render(
      <SharedTooltipProvider>
        <SidebarProvider>
          <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
        </SidebarProvider>
      </SharedTooltipProvider>,
    );

    await userEvent.hover(screen.getByText("Thread 0").first());

    const cardLine = () =>
      Array.from(document.querySelectorAll('[data-slot="tooltip-popup"] .truncate')).find(
        (element) => element.textContent === machineName,
      );
    await expect.poll(() => cardLine()?.getAttribute("dir")).toBe("rtl");
  });
});
