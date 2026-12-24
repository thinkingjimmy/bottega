/**
 * [INPUT]: Synthetic thread workspace flags, surface statuses, wide/compact layout states, and column-collapse snapshots.
 * [OUTPUT]: Unit tests covering surface filtering, wide-vs-compact routing, column-collapse handoff, and narrow browser pane layout.
 * [POS]: Verifies pure launcher projection, collapse handoff, and browser pane control logic in threadInspectorOverview.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";

import {
  buildThreadInspectorOverviewItems,
  filterLauncherMoreItems,
  resolveInspectorColumnCollapseHandoff,
  resolveThreadInspectorSurfaceAction,
  shouldFoldBrowserPaneBackControl,
  supportsMobileBaseTableList,
} from "./threadInspectorOverview.logic";

const LABELS = {
  files: "Files",
  agents: "Agents",
  browser: "Browser",
  devices: "Devices",
} as const;

const ENV_ID = EnvironmentId.make("env-1");
const THREAD_ID = ThreadId.make("thread-1");

describe("threadInspectorOverview.logic", () => {
  it("builds only real persistent surfaces without duplicating Git changes", () => {
    const items = buildThreadInspectorOverviewItems({
      hasWorkspace: true,
      projectName: "  bottega  ",
      agentStatus: "1 running",
      hasLiveAgents: true,
      browserTabCount: 2,
      browserStatus: "2 tabs",
      deviceCount: 1,
      deviceStatus: "1 running · iPhone 16 Pro",
      labels: LABELS,
    });

    expect(items).toEqual([
      {
        key: "files",
        label: "Files",
        icon: "folder",
        detail: "bottega",
        detailTone: "muted",
      },
      {
        key: "agents",
        label: "Agents",
        icon: "person.2",
        detail: "1 running",
        detailTone: "live",
      },
      {
        key: "browser",
        label: "Browser",
        icon: "globe",
        detail: "2 tabs",
        detailTone: "muted",
      },
      {
        key: "device",
        label: "Devices",
        icon: "iphone",
        detail: "1 running · iPhone 16 Pro",
        detailTone: "live",
      },
    ]);
  });

  it("hides workspace, browser, and device entries when unavailable while keeping Agents", () => {
    const items = buildThreadInspectorOverviewItems({
      hasWorkspace: false,
      projectName: "   ",
      agentStatus: "2 done",
      hasLiveAgents: false,
      browserTabCount: 0,
      browserStatus: undefined,
      deviceCount: 0,
      deviceStatus: undefined,
      labels: LABELS,
    });

    expect(items).toEqual([
      {
        key: "agents",
        label: "Agents",
        icon: "person.2",
        detail: "2 done",
        detailTone: "muted",
      },
    ]);
  });

  it("routes wide screens to in-column inspector modes and previews", () => {
    expect(
      resolveThreadInspectorSurfaceAction({
        surface: "files",
        supportsInspectorColumn: true,
        hasWorkspace: true,
        hasRouteInspector: false,
      }),
    ).toEqual({ kind: "inspector-mode", mode: "files" });

    expect(
      resolveThreadInspectorSurfaceAction({
        surface: "files",
        supportsInspectorColumn: true,
        hasWorkspace: true,
        hasRouteInspector: true,
      }),
    ).toEqual({ kind: "inspector-mode", mode: "route" });

    expect(
      resolveThreadInspectorSurfaceAction({
        surface: "files",
        supportsInspectorColumn: true,
        hasWorkspace: false,
        hasRouteInspector: false,
      }),
    ).toBeNull();

    expect(
      resolveThreadInspectorSurfaceAction({
        surface: "agents",
        supportsInspectorColumn: true,
        hasWorkspace: false,
        hasRouteInspector: false,
      }),
    ).toEqual({ kind: "inspector-mode", mode: "agents" });

    expect(
      resolveThreadInspectorSurfaceAction({
        surface: "device",
        supportsInspectorColumn: true,
        hasWorkspace: true,
        hasRouteInspector: false,
      }),
    ).toEqual({ kind: "inspector-preview", targetType: "device" });
  });

  it("routes compact phones directly to dedicated native full-screen routes", () => {
    expect(
      resolveThreadInspectorSurfaceAction({
        surface: "files",
        supportsInspectorColumn: false,
        hasWorkspace: true,
        hasRouteInspector: false,
      }),
    ).toEqual({ kind: "route", routeName: "ThreadFiles" });

    expect(
      resolveThreadInspectorSurfaceAction({
        surface: "files",
        supportsInspectorColumn: false,
        hasWorkspace: false,
        hasRouteInspector: false,
      }),
    ).toBeNull();

    expect(
      resolveThreadInspectorSurfaceAction({
        surface: "agents",
        supportsInspectorColumn: false,
        hasWorkspace: true,
        hasRouteInspector: false,
      }),
    ).toEqual({ kind: "route", routeName: "ThreadAgents" });

    expect(
      resolveThreadInspectorSurfaceAction({
        surface: "device",
        supportsInspectorColumn: false,
        hasWorkspace: true,
        hasRouteInspector: false,
      }),
    ).toEqual({ kind: "route", routeName: "ThreadDevicePreview" });
  });

  it("hands visibly open third-column surfaces and their selections to compact routes on collapse", () => {
    expect(
      resolveInspectorColumnCollapseHandoff({
        mode: "overview",
        previewTarget: undefined,
        environmentId: ENV_ID,
        threadId: THREAD_ID,
        hasWorkspace: true,
      }),
    ).toBeNull();

    expect(
      resolveInspectorColumnCollapseHandoff({
        mode: "files",
        previewTarget: undefined,
        environmentId: ENV_ID,
        threadId: THREAD_ID,
        hasWorkspace: true,
      }),
    ).toEqual({
      kind: "navigate",
      routeName: "ThreadFiles",
      params: { environmentId: "env-1", threadId: "thread-1" },
    });

    expect(
      resolveInspectorColumnCollapseHandoff({
        mode: "agents",
        previewTarget: undefined,
        environmentId: ENV_ID,
        threadId: THREAD_ID,
        hasWorkspace: false,
      }),
    ).toEqual({
      kind: "navigate",
      routeName: "ThreadAgents",
      params: { environmentId: ENV_ID, threadId: THREAD_ID },
    });

    expect(
      resolveInspectorColumnCollapseHandoff({
        mode: "git",
        previewTarget: undefined,
        environmentId: ENV_ID,
        threadId: THREAD_ID,
        hasWorkspace: true,
      }),
    ).toEqual({
      kind: "navigate",
      routeName: "GitOverview",
      params: { environmentId: "env-1", threadId: "thread-1" },
    });

    expect(
      resolveInspectorColumnCollapseHandoff({
        mode: "preview",
        previewTarget: {
          type: "browser",
          environmentId: "env-1",
          threadId: "thread-1",
          tabId: "tab-42",
        },
        liveSelection: "tab-99",
        environmentId: ENV_ID,
        threadId: THREAD_ID,
        hasWorkspace: true,
      }),
    ).toEqual({
      kind: "navigate",
      routeName: "ThreadBrowserPreview",
      params: { environmentId: "env-1", threadId: "thread-1", tabId: "tab-99" },
    });

    expect(
      resolveInspectorColumnCollapseHandoff({
        mode: "preview",
        previewTarget: {
          type: "device",
          environmentId: "env-1",
          threadId: "thread-1",
          deviceKey: "ios:sim-1",
        },
        liveSelection: "android:emu-2",
        environmentId: ENV_ID,
        threadId: THREAD_ID,
        hasWorkspace: true,
      }),
    ).toEqual({
      kind: "navigate",
      routeName: "ThreadDevicePreview",
      params: { environmentId: "env-1", threadId: "thread-1", deviceKey: "android:emu-2" },
    });

    expect(
      resolveInspectorColumnCollapseHandoff({
        mode: "preview",
        previewTarget: {
          type: "localPreview",
          environmentId: "env-1",
          threadId: "thread-1",
          url: "http://127.0.0.1:3000",
          sessionKey: "session-local-1",
        },
        liveSelection: "http://127.0.0.1:3000/settings",
        environmentId: ENV_ID,
        threadId: THREAD_ID,
        hasWorkspace: true,
      }),
    ).toEqual({
      kind: "navigate",
      routeName: "ThreadLocalPreview",
      params: {
        environmentId: "env-1",
        url: "http://127.0.0.1:3000/settings",
        sessionKey: "session-local-1",
      },
    });

    expect(
      resolveInspectorColumnCollapseHandoff({
        mode: "preview",
        previewTarget: {
          type: "thread",
          environmentId: "env-1",
          threadId: "child-1",
        },
        environmentId: ENV_ID,
        threadId: THREAD_ID,
        hasWorkspace: true,
      }),
    ).toEqual({
      kind: "push",
      routeName: "Thread",
      params: { environmentId: "env-1", threadId: "child-1" },
    });

    expect(
      resolveInspectorColumnCollapseHandoff({
        mode: "preview",
        previewTarget: {
          type: "linkedThread",
          environmentId: "linked-env",
          threadId: "linked-thread",
          linked: { viaEnvironmentId: "env-1", label: "vm-1", title: "Fix" },
        },
        environmentId: ENV_ID,
        threadId: THREAD_ID,
        hasWorkspace: true,
      }),
    ).toEqual({
      kind: "navigate",
      routeName: "LinkedThread",
      params: {
        viaEnvironmentId: "env-1",
        environmentId: "linked-env",
        threadId: "linked-thread",
        label: "vm-1",
        title: "Fix",
      },
    });

    const pullRequest = {
      environmentId: "env-1",
      projectId: "proj-1",
      repository: "thinkingjimmy/bottega",
      number: 131,
      host: "github.com",
    };
    expect(
      resolveInspectorColumnCollapseHandoff({
        mode: "preview",
        previewTarget: {
          type: "pullRequest",
          environmentId: "env-1",
          threadId: "thread-1",
          pullRequest,
          returnToMode: "git",
        },
        environmentId: ENV_ID,
        threadId: THREAD_ID,
        hasWorkspace: true,
      }),
    ).toEqual({
      kind: "push",
      routeName: "PullRequest",
      params: pullRequest,
    });

    expect(
      resolveInspectorColumnCollapseHandoff({
        mode: "preview",
        previewTarget: {
          type: "thread",
          environmentId: "env-1",
          threadId: "child-1",
          fromAgents: true,
        },
        environmentId: ENV_ID,
        threadId: THREAD_ID,
        hasWorkspace: true,
      }),
    ).toEqual({
      kind: "push",
      routeName: "Thread",
      params: { environmentId: "env-1", threadId: "child-1" },
      underAgents: { environmentId: ENV_ID, threadId: THREAD_ID },
    });

    expect(
      resolveInspectorColumnCollapseHandoff({
        mode: "preview",
        previewTarget: {
          type: "linkedThread",
          environmentId: "linked-env",
          threadId: "linked-thread",
          linked: { viaEnvironmentId: "env-1", label: "vm-1", title: "Fix" },
          fromAgents: true,
        },
        environmentId: ENV_ID,
        threadId: THREAD_ID,
        hasWorkspace: true,
      }),
    ).toEqual({
      kind: "navigate",
      routeName: "LinkedThread",
      params: {
        viaEnvironmentId: "env-1",
        environmentId: "linked-env",
        threadId: "linked-thread",
        label: "vm-1",
        title: "Fix",
      },
      underAgents: { environmentId: ENV_ID, threadId: THREAD_ID },
    });
  });

  it("drops expanded Agents and Devices rows from the bottom More surfaces list", () => {
    const items = buildThreadInspectorOverviewItems({
      hasWorkspace: true,
      projectName: "bottega",
      agentStatus: "1 running",
      hasLiveAgents: true,
      browserTabCount: 1,
      browserStatus: "1 tab",
      deviceCount: 1,
      deviceStatus: "1 running · iPhone 16 Pro",
      labels: LABELS,
    });

    expect(
      filterLauncherMoreItems(items, {
        hasExpandedAgents: true,
        hasExpandedDevices: true,
      }).map((item) => item.key),
    ).toEqual(["files", "browser"]);

    expect(
      filterLauncherMoreItems(items, {
        hasExpandedAgents: false,
        hasExpandedDevices: true,
      }).map((item) => item.key),
    ).toEqual(["files", "agents", "browser"]);
  });

  it("shows Base All only at widths where Base renders TableList (640pt or less)", () => {
    expect(supportsMobileBaseTableList(390)).toBe(true);
    expect(supportsMobileBaseTableList(640)).toBe(true);
    expect(supportsMobileBaseTableList(768)).toBe(false);
  });

  it("folds history Back into the browser menu in narrow inspector panes including 260pt minimum width", () => {
    expect(shouldFoldBrowserPaneBackControl({ inPane: false, paneWidth: 260 })).toBe(false);
    expect(shouldFoldBrowserPaneBackControl({ inPane: true, paneWidth: null })).toBe(true);
    expect(shouldFoldBrowserPaneBackControl({ inPane: true, paneWidth: 260 })).toBe(true);
    expect(shouldFoldBrowserPaneBackControl({ inPane: true, paneWidth: 359 })).toBe(true);
    expect(shouldFoldBrowserPaneBackControl({ inPane: true, paneWidth: 360 })).toBe(false);
  });
});
