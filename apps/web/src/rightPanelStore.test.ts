import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
// bottega: Exercise Multi-column direct reveal quota enforcement, sticky container fallback, and preview toggle.
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

import {
  toggleMultiColumnDiff,
  toggleMultiColumnPreview,
} from "./bottega/panel/multiColumnActions.logic";
import { registerMultiColumnQuotaHost } from "./bottega/panel/multiColumnStore.logic";
import { collectOwnedPanelTerminalIds } from "./bottega/panel/multiColumnTargetSurface";
import { readThreadPreviewState } from "./previewStateStore";

import { useClosedViewStore } from "./closedViewStore";
import {
  hostRightPanel,
  isPreviewFileSurface,
  migratePersistedRightPanelState,
  pullRequestSurface,
  pullRequestSurfaceId,
  selectActiveRightPanel,
  selectActiveRightPanelSurface,
  selectThreadPanelOpen,
  selectThreadRightPanelState,
  useRightPanelStore,
} from "./rightPanelStore";

const refA = scopeThreadRef("env-1" as EnvironmentId, ThreadId.make("thread-A"));
const refB = scopeThreadRef("env-1" as EnvironmentId, ThreadId.make("thread-B"));

beforeEach(() => {
  useClosedViewStore.setState({ entries: [] });
  useRightPanelStore.setState({
    byThreadKey: {},
    threadPanelVisibilityByThreadKey: {},
    terminalObservationsByThreadKey: {},
    userActionRevisionByThreadKey: {},
    closeRevisionByThreadKey: {},
  });
});

async function reloadRightPanelStore() {
  const { storage, name } = useRightPanelStore.persist.getOptions();
  const persisted = await storage!.getItem(name!);
  expect(persisted).not.toBeNull();
  useRightPanelStore.setState(useRightPanelStore.getInitialState());
  await storage!.setItem(name!, persisted!);
  await useRightPanelStore.persist.rehydrate();
  expect(useRightPanelStore.persist.hasHydrated()).toBe(true);
}

describe("rightPanelStore", () => {
  it("opens a hosted side chat's panel actions in its parent's panel until unhosted", () => {
    const store = useRightPanelStore.getState();
    const unhost = hostRightPanel(refB, refA);
    store.openFile(refB, "src/app.ts");
    expect(selectActiveRightPanelSurface(useRightPanelStore.getState().byThreadKey, refA)?.id).toBe(
      "file:src/app.ts",
    );
    expect(
      selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, refB).surfaces,
    ).toEqual([]);
    unhost();
    store.openFile(refB, "src/app.ts");
    expect(selectActiveRightPanelSurface(useRightPanelStore.getState().byThreadKey, refB)?.id).toBe(
      "file:src/app.ts",
    );
  });

  it("records single and bulk tab closes, newest first", () => {
    const store = useRightPanelStore.getState();
    const pr = pullRequestSurface({
      projectId: "project-a",
      repository: "pingdotgg/t3code",
      number: 42,
    });
    store.openFile(refA, "src/app.ts");
    store.open(refA, "device");
    store.openPullRequest(refA, pr);
    store.open(refA, "diff");
    store.closeSurface(refA, pr.id);
    store.closeSurfacesToRight(refA, "device");
    store.closeOtherSurfaces(refA, "file:src/app.ts");
    expect(
      useClosedViewStore
        .getState()
        .entries.map((entry) => (entry.kind === "panel-tab" ? entry.surface.id : null)),
    ).toEqual(["device", "diff", pr.id]);
  });

  it("gives each host/device its own tab and preserves renamed tabs", () => {
    const store = useRightPanelStore.getState();
    const android = {
      hostId: "nucbox",
      deviceId: "emulator-5580",
      name: "Pixel",
      platform: "android",
    } as const;
    const ios = { hostId: "macmini", deviceId: "ios-1", name: "iPhone", platform: "ios" } as const;
    store.open(refA, "device");
    store.openDevice(refA, android);
    store.open(refA, "device");
    expect(
      selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, refA).surfaces,
    ).toHaveLength(2);
    store.openDevice(refA, ios);
    let state = selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, refA);
    expect(state.surfaces.map((surface) => surface.id)).toEqual([
      "device:nucbox:emulator-5580",
      "device:macmini:ios-1",
    ]);
    store.renameDevice(refA, "device:nucbox:emulator-5580", "Android test", "Device");
    store.openDevice(refA, android);
    state = selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, refA);
    expect(state.surfaces).toHaveLength(2);
    expect(state.surfaces[0]).toMatchObject({ title: "Android test", target: android });
    expect(state.activeSurfaceId).toBe("device:nucbox:emulator-5580");
    store.closeSurface(refA, state.activeSurfaceId!);
    expect(
      selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, refA).surfaces,
    ).toEqual([expect.objectContaining({ target: ios })]);
  });

  it.each(["one"])("keeps device tabs dismissed across reload after closing %s", (mode) => {
    const store = useRightPanelStore.getState();
    const target = {
      hostId: "nucbox",
      deviceId: "emulator-5580",
      name: "Pixel",
      platform: "android",
    } as const;
    store.open(refA, "files");
    store.openDevice(refA, target);
    if (mode === "one") store.closeSurface(refA, "device:nucbox:emulator-5580");
    if (mode === "all") store.closeAllSurfaces(refA);
    if (mode === "others") store.closeOtherSurfaces(refA, "files");
    if (mode === "right") store.closeSurfacesToRight(refA, "files");
    const persisted = JSON.parse(
      JSON.stringify({ byThreadKey: useRightPanelStore.getState().byThreadKey }),
    );
    useRightPanelStore.setState(migratePersistedRightPanelState(persisted));
    store.openDevice(refA, target, true);
    expect(
      selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, refA).surfaces.some(
        (surface) => surface.kind === "device",
      ),
    ).toBe(false);
    store.openDevice(refA, target);
    expect(
      selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, refA).surfaces.some(
        (surface) => surface.kind === "device",
      ),
    ).toBe(true);
  });

  // bottega: Powering off a device tab returns it to the Device List without closing the right panel.
  it("returns a powered-off device tab to the device picker while keeping the panel open", () => {
    const store = useRightPanelStore.getState();
    const target = {
      hostId: "nucbox",
      deviceId: "emulator-5580",
      name: "Pixel",
      platform: "android",
    } as const;
    const surfaceId = "device:nucbox:emulator-5580";

    store.openDevice(refA, target);
    store.returnDeviceToPicker(refA, surfaceId);
    let state = selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, refA);
    expect(state.isOpen).toBe(true);
    expect(state.activeSurfaceId).toBe("device");
    expect(state.surfaces).toEqual([{ id: "device", kind: "device" }]);

    // Automatic updates do not immediately reopen the dismissed device.
    store.openDevice(refA, target, true);
    state = selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, refA);
    expect(state.surfaces).toEqual([{ id: "device", kind: "device" }]);

    // Reopening manually works, and deduplicates if a device picker tab is already open.
    store.openDevice(refA, target);
    store.open(refA, "device");
    store.activateSurface(refA, surfaceId);
    store.returnDeviceToPicker(refA, surfaceId);
    state = selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, refA);
    expect(state.isOpen).toBe(true);
    expect(state.activeSurfaceId).toBe("device");
    expect(state.surfaces).toEqual([{ id: "device", kind: "device" }]);

    // Preserves focus on another active tab and never reopens a closed panel.
    store.openDevice(refA, target);
    store.open(refA, "files");
    store.returnDeviceToPicker(refA, surfaceId);
    state = selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, refA);
    expect(state.isOpen).toBe(true);
    expect(state.activeSurfaceId).toBe("files");
    expect(state.surfaces).toEqual([
      { id: "device", kind: "device" },
      { id: "files", kind: "files" },
    ]);

    store.openDevice(refA, target);
    store.close(refA);
    store.returnDeviceToPicker(refA, surfaceId);
    state = selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, refA);
    expect(state.isOpen).toBe(false);
    expect(state.activeSurfaceId).toBe("device");
    expect(state.surfaces).toEqual([
      { id: "device", kind: "device" },
      { id: "files", kind: "files" },
    ]);

    // Unknown surface IDs leave state untouched.
    const before = selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, refA);
    store.returnDeviceToPicker(refA, "device:missing:phone");
    expect(selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, refA)).toBe(
      before,
    );
  });

  it("closes a stopped device's tabs in that environment without dismissing them", () => {
    const store = useRightPanelStore.getState();
    const target = {
      hostId: "nucbox",
      deviceId: "emulator-5580",
      name: "Pixel",
      platform: "android",
    } as const;
    const otherEnv = scopeThreadRef("env-2" as EnvironmentId, ThreadId.make("thread-A"));
    for (const ref of [refA, refB, otherEnv]) store.openDevice(ref, target);
    store.closeStoppedDevice("env-1", target);
    const deviceIds = (ref: typeof refA) =>
      selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, ref).surfaces.map(
        (surface) => surface.id,
      );
    expect([deviceIds(refA), deviceIds(refB), deviceIds(otherEnv)]).toEqual([
      [],
      [],
      ["device:nucbox:emulator-5580"],
    ]);
    store.openDevice(refA, target, true);
    expect(deviceIds(refA)).toEqual(["device:nucbox:emulator-5580"]);
  });

  const completedDiff = { kind: "diff", turnId: RunId.make("turn-1") } as const;
  const linkedPullRequest = pullRequestSurface({
    projectId: "project-a",
    repository: "pingdotgg/t3code",
    number: 42,
  });

  it.each([
    { order: "diff-first", surface: linkedPullRequest },
    { order: "pull-request-first", surface: linkedPullRequest },
  ])(
    "prioritizes $surface.kind over browser and diff with $order delivery",
    ({ order, surface }) => {
      const store = useRightPanelStore.getState();
      store.openBrowser(refA, "existing-browser");
      const revision = store.getUserActionRevision(refA);
      const requests = order === "diff-first" ? [completedDiff, surface] : [surface, completedDiff];
      for (const surface of requests) store.openProactive(refA, surface, revision);
      store.reconcileBrowserSurfaces(refA, ["existing-browser", "agent-browser"]);

      expect(
        selectActiveRightPanelSurface(useRightPanelStore.getState().byThreadKey, refA),
      ).toEqual(surface);

      store.open(refA, "diff");
      expect(selectActiveRightPanel(useRightPanelStore.getState().byThreadKey, refA)).toBe("diff");
    },
  );

  it.each([
    { choice: "file", choose: () => useRightPanelStore.getState().openFile(refA, "src/app.ts") },
    { choice: "hide", choose: () => useRightPanelStore.getState().close(refA) },
  ])("keeps a later $choice choice when automatic requests arrive", ({ choose }) => {
    const store = useRightPanelStore.getState();
    store.open(refA, "diff");
    const revision = store.getUserActionRevision(refA);
    choose();
    const chosen = selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, refA);

    expect(store.openProactive(refA, completedDiff, revision)).toBe(false);
    expect(store.openProactive(refA, linkedPullRequest, revision)).toBe(false);
    expect(
      store.openProactive(refA, { id: "pull-requests", kind: "pull-requests" }, revision),
    ).toBe(false);
    const { isOpen, activeSurfaceId, surfaces } = selectThreadRightPanelState(
      useRightPanelStore.getState().byThreadKey,
      refA,
    );
    expect({ isOpen, activeSurfaceId, surfaces }).toEqual({
      isOpen: chosen.isOpen,
      activeSurfaceId: chosen.activeSurfaceId,
      surfaces: chosen.surfaces,
    });
  });

  it.each([
    { name: "Linked items", surface: { id: "pull-requests", kind: "pull-requests" } as const },
    { name: "linked pull request", surface: linkedPullRequest },
  ])(
    "keeps a closed proactive $name tab closed when the thread is revisited",
    async ({ surface }) => {
      const store = useRightPanelStore.getState();
      expect(store.openProactive(refA, surface, store.getUserActionRevision(refA))).toBe(true);

      store.closeSurface(refA, surface.id);
      await reloadRightPanelStore();
      expect(store.openProactive(refA, surface, store.getUserActionRevision(refA))).toBe(false);
      expect(selectActiveRightPanel(useRightPanelStore.getState().byThreadKey, refA)).toBeNull();
    },
  );

  it("offers each completed diff once across dismissal, panel changes, and reload", async () => {
    const store = useRightPanelStore.getState();
    expect(store.openProactive(refA, completedDiff, store.getUserActionRevision(refA))).toBe(true);
    expect(selectActiveRightPanel(useRightPanelStore.getState().byThreadKey, refA)).toBe("diff");

    store.close(refA);
    await reloadRightPanelStore();
    expect(store.openProactive(refA, completedDiff, store.getUserActionRevision(refA))).toBe(false);
    expect(selectActiveRightPanel(useRightPanelStore.getState().byThreadKey, refA)).toBeNull();

    store.open(refA, "files");
    store.openFile(refA, "src/app.ts");
    await reloadRightPanelStore();
    expect(store.openProactive(refA, completedDiff, store.getUserActionRevision(refA))).toBe(false);
    expect(selectActiveRightPanel(useRightPanelStore.getState().byThreadKey, refA)).toBe("file");

    store.closeAllSurfaces(refA);
    await reloadRightPanelStore();
    expect(store.openProactive(refA, completedDiff, store.getUserActionRevision(refA))).toBe(false);
    expect(selectActiveRightPanel(useRightPanelStore.getState().byThreadKey, refA)).toBeNull();

    const otherEnvironment = scopeThreadRef("env-2" as EnvironmentId, refA.threadId);
    for (const ref of [refB, otherEnvironment]) {
      expect(store.openProactive(ref, completedDiff, store.getUserActionRevision(ref))).toBe(true);
      expect(selectActiveRightPanel(useRightPanelStore.getState().byThreadKey, ref)).toBe("diff");
    }

    const nextTurn = { ...completedDiff, turnId: RunId.make("turn-2") };
    expect(store.openProactive(refA, nextTurn, store.getUserActionRevision(refA))).toBe(true);
    expect(selectActiveRightPanel(useRightPanelStore.getState().byThreadKey, refA)).toBe("diff");

    const completedWhileOpen = { ...completedDiff, turnId: RunId.make("turn-3") };
    const existingDiff = selectActiveRightPanelSurface(
      useRightPanelStore.getState().byThreadKey,
      refA,
    );
    expect(store.openProactive(refA, completedWhileOpen, store.getUserActionRevision(refA))).toBe(
      false,
    );
    expect(selectActiveRightPanelSurface(useRightPanelStore.getState().byThreadKey, refA)).toEqual(
      existingDiff,
    );
    store.closeSurface(refA, "diff");
    await reloadRightPanelStore();
    expect(store.openProactive(refA, completedWhileOpen, store.getUserActionRevision(refA))).toBe(
      false,
    );
    expect(selectActiveRightPanel(useRightPanelStore.getState().byThreadKey, refA)).toBeNull();

    // A later storage migration must preserve the dismissal, just like an ordinary reload.
    const { storage, name, version } = useRightPanelStore.persist.getOptions();
    const persisted = await storage!.getItem(name!);
    await storage!.setItem(name!, { ...persisted!, version: version! - 1 });
    await reloadRightPanelStore();
    expect(store.openProactive(refA, completedWhileOpen, store.getUserActionRevision(refA))).toBe(
      false,
    );
    expect(selectActiveRightPanel(useRightPanelStore.getState().byThreadKey, refA)).toBeNull();

    expect(
      store.openProactive(
        refA,
        { ...completedDiff, turnId: RunId.make("turn-4") },
        store.getUserActionRevision(refA),
      ),
    ).toBe(true);
    expect(selectActiveRightPanel(useRightPanelStore.getState().byThreadKey, refA)).toBe("diff");
    store.closeSurface(refA, "diff");
    store.open(refA, "diff");
    expect(selectActiveRightPanel(useRightPanelStore.getState().byThreadKey, refA)).toBe("diff");
  });

  it("does not treat resource reconciliation as a manual choice", () => {
    const store = useRightPanelStore.getState();
    store.openFile(refA, "src/app.ts");
    const revision = store.getUserActionRevision(refA);
    store.reconcileBrowserSurfaces(refA, ["agent-browser"]);
    store.reconcileFileSurfaces(refA, false);

    expect(store.openProactive(refA, completedDiff, revision)).toBe(true);
    expect(selectActiveRightPanel(useRightPanelStore.getState().byThreadKey, refA)).toBe("diff");
  });

  it("opens subagents proactively once per key, preserves dismissal across reload, and allows proactive diff after settle", async () => {
    const store = useRightPanelStore.getState();
    const activePanel = () =>
      selectActiveRightPanel(useRightPanelStore.getState().byThreadKey, refA);
    const rev = () => store.getUserActionRevision(refA);
    const initialRevision = rev();

    expect(store.openProactive(refA, { kind: "subagents", key: "c1" }, initialRevision)).toBe(true);
    expect(activePanel()).toBe("subagents");
    expect(store.openProactive(refA, completedDiff, initialRevision)).toBe(true);
    expect(activePanel()).toBe("diff");
    store.open(refA, "subagents");
    expect(
      store.openProactive(refA, { kind: "diff", turnId: RunId.make("turn-2") }, initialRevision),
    ).toBe(false);
    expect(activePanel()).toBe("subagents");

    store.closeSurface(refA, "diff");
    store.closeSurface(refA, "subagents");
    await reloadRightPanelStore();
    expect(store.openProactive(refA, { kind: "subagents", key: "c1" }, rev())).toBe(false);
    expect(activePanel()).toBeNull();
    expect(store.openProactive(refA, { kind: "subagents", key: "c1,c2" }, rev())).toBe(true);
    expect(activePanel()).toBe("subagents");

    store.close(refA);
    expect(store.openProactive(refA, { kind: "subagents", key: "c1,c2" }, rev())).toBe(false);
    expect(store.openProactive(refA, { kind: "subagents", key: "c1,c2,c3" }, rev())).toBe(true);
    expect(activePanel()).toBe("subagents");

    store.closeSurface(refA, "subagents");
    expect(store.openProactive(refA, { kind: "subagents", key: "c1,c2" }, rev())).toBe(false);
    expect(activePanel()).toBeNull();
    // A follow-up joins its child's entry, which was offered under its spawn record id.
    expect(
      store.openProactive(refA, { kind: "subagents", key: "c1|c4|thread:k1,c2,c3" }, rev()),
    ).toBe(false);
    // Its child stays seen once the spawn record drops out of the loaded window.
    expect(store.openProactive(refA, { kind: "subagents", key: "c4|thread:k1" }, rev())).toBe(
      false,
    );
    expect(activePanel()).toBeNull();
  });

  it("closes an open thread details popover when opening a thread tab while the panel is open", () => {
    const store = useRightPanelStore.getState();
    const popoverOpen = () =>
      selectThreadPanelOpen(
        useRightPanelStore.getState().threadPanelVisibilityByThreadKey,
        refA,
        "popover",
      );
    store.open(refA, "subagents");
    store.setThreadPanelOpen(refA, "popover", true);
    expect(popoverOpen()).toBe(true);
    store.openThread(refA, ThreadId.make("child-1"));
    expect(popoverOpen()).toBe(false);
    expect(selectActiveRightPanelSurface(useRightPanelStore.getState().byThreadKey, refA)?.id).toBe(
      "thread:child-1",
    );
  });

  it("keeps saved linked threads it can show and drops surfaces it cannot", () => {
    const linked = {
      id: "linked-thread:stale-id",
      kind: "linked-thread",
      viaEnvironmentId: "env-1",
      environmentId: "env-b",
      threadId: "there",
      label: "fs-17",
    };
    const migrated = migratePersistedRightPanelState({
      byThreadKey: {
        "env-1:thread-A": {
          isOpen: true,
          activeSurfaceId: "linked-thread:stale-id",
          surfaces: [
            linked,
            { ...linked, id: "linked-thread:no-thread", threadId: undefined },
            { id: "hologram:1", kind: "hologram" },
            null,
            { id: "diff", kind: "diff" },
          ],
        },
      },
    });
    expect(selectThreadRightPanelState(migrated.byThreadKey, refA)).toEqual({
      isOpen: true,
      // The saved id no longer names a surface, so the first one left is shown.
      activeSurfaceId: "linked-thread:env-1:env-b:there",
      surfaces: [
        {
          id: "linked-thread:env-1:env-b:there",
          kind: "linked-thread",
          viaEnvironmentId: "env-1",
          environmentId: "env-b",
          threadId: "there",
          label: "fs-17",
          title: null,
        },
        { id: "diff", kind: "diff" },
      ],
    });
  });

  it("opens a side chat or subagent once per thread, and never the panel's own thread", () => {
    const store = useRightPanelStore.getState();
    const child = ThreadId.make("child");
    store.openThread(refA, child);
    store.open(refA, "diff");
    store.openThread(refA, child);
    store.openThread(refA, refA.threadId);
    const panel = selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, refA);
    expect(panel.surfaces.map((surface) => surface.id)).toEqual(["thread:child", "diff"]);
    expect(panel.activeSurfaceId).toBe("thread:child");
  });

  // regression: #56014 a starting subagent switched an active side chat to the Subagents tab
  it("keeps an active side chat in front when subagents are offered proactively", () => {
    const store = useRightPanelStore.getState();
    store.openThread(refA, ThreadId.make("side"));
    const revisionAtTurnStart = store.getUserActionRevision(refA);
    store.openProactive(refA, { kind: "subagents", key: "c1" }, revisionAtTurnStart);
    expect(selectActiveRightPanelSurface(useRightPanelStore.getState().byThreadKey, refA)?.id).toBe(
      "thread:side",
    );
  });

  it("adds the subagents tab behind an active side chat, and in front of one that shows no composer", () => {
    const store = useRightPanelStore.getState();
    store.openThread(refA, ThreadId.make("side"));
    const revision = store.getUserActionRevision(refA);
    expect(store.openProactive(refA, { kind: "subagents", key: "c1" }, revision)).toBe(true);
    const behind = selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, refA);
    expect(behind.surfaces.map((surface) => surface.id)).toEqual(["thread:side", "subagents"]);
    expect(behind.activeSurfaceId).toBe("thread:side");

    store.closeSurface(refA, "subagents");
    store.openProactive(
      refA,
      { kind: "subagents", key: "c1,c2", activeThreadYields: true },
      store.getUserActionRevision(refA),
    );
    expect(selectActiveRightPanelSurface(useRightPanelStore.getState().byThreadKey, refA)?.id).toBe(
      "subagents",
    );
  });
  it("keeps side chat tabs saved before they became thread surfaces", () => {
    const migrated = migratePersistedRightPanelState({
      byThreadKey: {
        "env-1:thread-A": {
          isOpen: true,
          activeSurfaceId: "side-chat:side",
          surfaces: [
            { id: "diff", kind: "diff" },
            { id: "side-chat:side", kind: "side-chat", threadId: "side" },
            { id: "side-chat:gone", kind: "side-chat" },
            { id: "thread:stale", kind: "thread", threadId: "sub" },
          ],
        },
      },
    });
    expect(selectThreadRightPanelState(migrated.byThreadKey, refA)).toEqual({
      isOpen: true,
      activeSurfaceId: "thread:side",
      surfaces: [
        { id: "diff", kind: "diff" },
        { id: "thread:side", kind: "thread", threadId: "side" },
        { id: "thread:sub", kind: "thread", threadId: "sub" },
      ],
    });
  });

  it("walks a folder browser up and back down in one tab", () => {
    const store = useRightPanelStore.getState();
    const state = () =>
      selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, refA);
    store.openFile(refA, "README.md");
    store.openFile(refA, "apps/web/src");

    store.navigateFolder(refA, "file:apps/web/src", "apps", "apps/web/src");
    expect(state().activeSurfaceId).toBe("file:apps");
    expect(state().surfaces).toEqual([
      expect.objectContaining({ id: "file:README.md" }),
      expect.objectContaining({
        id: "file:apps",
        relativePath: "apps",
        folderTrail: "apps/web/src",
      }),
    ]);

    store.navigateFolder(refA, "file:apps", "", "apps/web/src");
    expect(state().surfaces.map((surface) => surface.id)).toEqual(["file:README.md", "files"]);
    expect(state().surfaces[1]).toEqual({
      id: "files",
      kind: "files",
      folderTrail: "apps/web/src",
    });

    store.navigateFolder(refA, "files", "apps/web/src", "apps/web/src");
    expect(state().activeSurfaceId).toBe("file:apps/web/src");
    expect(state().surfaces[1]).toEqual({
      id: "file:apps/web/src",
      kind: "file",
      relativePath: "apps/web/src",
      revealLine: null,
      revealRequestId: 1,
    });
  });

  it("replaces the standalone explorer with peer file surfaces", () => {
    useRightPanelStore.getState().open(refA, "files");
    useRightPanelStore.getState().openFile(refA, "src/index.ts");
    useRightPanelStore.getState().openFile(refA, "src/index.ts");
    useRightPanelStore.getState().openFile(refA, "README.md");

    expect(selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, refA)).toEqual({
      isOpen: true,
      activeSurfaceId: "file:README.md",
      surfaces: [
        {
          id: "file:src/index.ts",
          kind: "file",
          relativePath: "src/index.ts",
          revealLine: null,
          revealRequestId: expect.any(Number),
        },
        {
          id: "file:README.md",
          kind: "file",
          relativePath: "README.md",
          revealLine: null,
          revealRequestId: expect.any(Number),
        },
      ],
    });
  });

  it("reuses a file preview while preserving files opened permanently", () => {
    const store = useRightPanelStore.getState();
    const state = () =>
      selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, refA);
    store.open(refA, "files");
    store.openFile(refA, "src/index.ts", undefined, "preview");
    store.openFile(refA, "README.md", undefined, "preview");
    expect(state().surfaces.map((surface) => surface.id)).toEqual(["file:README.md"]);

    store.openFile(refA, "README.md");
    store.openFile(refA, "src/app.ts", undefined, "preview");
    store.openFile(refA, "README.md", undefined, "preview");
    store.openFile(refA, "package.json", undefined, "preview");
    expect(state().surfaces.map((surface) => surface.id)).toEqual([
      "file:README.md",
      "file:package.json",
    ]);
    expect(state().activeSurfaceId).toBe("file:package.json");
    store.keepFile(refA, "package.json");
    expect(
      state().surfaces.find((surface) => surface.id === "file:package.json"),
    ).not.toHaveProperty("tabMode");
    store.openFile(refA, "src/other.ts", undefined, "preview");
    expect(state().surfaces.map((surface) => surface.id)).toEqual([
      "file:README.md",
      "file:package.json",
      "file:src/other.ts",
    ]);
    expect(useClosedViewStore.getState().entries).toEqual([]);
  });

  it("keeps hosted and trailing-slash file previews consistently with openFile", () => {
    const store = useRightPanelStore.getState();
    const unhost = hostRightPanel(refB, refA);
    try {
      store.openFile(refB, "src/hosted.ts/", undefined, "preview");
      const preview = selectActiveRightPanelSurface(
        useRightPanelStore.getState().byThreadKey,
        refA,
      );
      expect(preview).toBeDefined();
      expect(isPreviewFileSurface(preview!)).toBe(true);

      store.keepFile(refB, "src/hosted.ts/");
      const kept = selectActiveRightPanelSurface(useRightPanelStore.getState().byThreadKey, refA);
      expect(kept).toBeDefined();
      expect(kept).not.toHaveProperty("tabMode");
      expect(isPreviewFileSurface(kept!)).toBe(false);
    } finally {
      unhost();
    }
  });

  it("validates persisted file tabMode values and caps preview tabs to one per thread", () => {
    const migrated = migratePersistedRightPanelState({
      byThreadKey: {
        "env-1:thread-A": {
          isOpen: true,
          activeSurfaceId: "file:src/second.ts",
          surfaces: [
            {
              id: "attachment:att-1",
              kind: "file",
              relativePath: "README.md",
              revealLine: null,
              revealRequestId: 0,
              tabMode: "preview",
              attachment: {
                type: "file",
                id: "att-1",
                name: "README.md",
                mimeType: "text/markdown",
                sizeBytes: 12,
              },
            },
            {
              id: 123,
              kind: "file",
              relativePath: "src/malformed.ts",
              revealLine: null,
              revealRequestId: 0,
              tabMode: "preview",
            },
            {
              id: "file:src/kept.ts",
              kind: "file",
              relativePath: "src/kept.ts",
              revealLine: null,
              revealRequestId: 1,
              tabMode: "kept",
            },
            {
              id: "file:src/invalid.ts",
              kind: "file",
              relativePath: "src/invalid.ts",
              revealLine: null,
              revealRequestId: 2,
              tabMode: "bogus",
            },
            {
              id: "file:src/first.ts",
              kind: "file",
              relativePath: "src/first.ts",
              revealLine: null,
              revealRequestId: 3,
              tabMode: "preview",
            },
            {
              id: "file:src/second.ts",
              kind: "file",
              relativePath: "src/second.ts",
              revealLine: null,
              revealRequestId: 4,
              tabMode: "preview",
            },
          ],
        },
      },
    });
    const surfaces = migrated.byThreadKey["env-1:thread-A"]?.surfaces ?? [];
    expect(surfaces.filter(isPreviewFileSurface).map((surface) => surface.id)).toEqual([
      "file:src/second.ts",
    ]);
    for (const surface of surfaces) {
      if (surface.id === "file:src/second.ts") {
        expect(surface).toMatchObject({ tabMode: "preview" });
      } else {
        expect(surface).not.toHaveProperty("tabMode");
      }
    }
  });

  it("keeps a workspace file preview when an attachment shares its name", () => {
    const store = useRightPanelStore.getState();
    const state = () =>
      selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, refA);
    store.openAttachment(refA, {
      type: "file",
      id: "att-readme",
      name: "README.md",
      mimeType: "text/markdown",
      sizeBytes: 12,
    });
    store.openFile(refA, "README.md", undefined, "preview");
    store.keepFile(refA, "README.md");
    store.openFile(refA, "src/other.ts", undefined, "preview");
    expect(state().surfaces.map((surface) => surface.id)).toEqual([
      "attachment:att-readme",
      "file:README.md",
      "file:src/other.ts",
    ]);
  });

  it("updates line reveal requests when reopening a file surface", () => {
    useRightPanelStore.getState().openFile(refA, "src/index.ts", 42);
    const requestId = () => {
      const surface = selectActiveRightPanelSurface(
        useRightPanelStore.getState().byThreadKey,
        refA,
      );
      if (surface?.kind !== "file") return expect.unreachable();
      return surface.revealRequestId;
    };
    const first = requestId();
    useRightPanelStore.getState().openFile(refA, "src/index.ts", 87);
    expect(requestId()).toBeGreaterThan(first);

    expect(selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, refA)).toEqual({
      isOpen: true,
      activeSurfaceId: "file:src/index.ts",
      surfaces: [
        {
          id: "file:src/index.ts",
          kind: "file",
          relativePath: "src/index.ts",
          revealLine: 87,
          revealRequestId: expect.any(Number),
        },
      ],
    });

    useRightPanelStore.getState().openFile(refA, "src/index.ts");

    expect(selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, refA)).toEqual({
      isOpen: true,
      activeSurfaceId: "file:src/index.ts",
      surfaces: [
        {
          id: "file:src/index.ts",
          kind: "file",
          relativePath: "src/index.ts",
          revealLine: null,
          revealRequestId: expect.any(Number),
        },
      ],
    });
  });

  it("settles a file's line reveal only for the request that made it", () => {
    const fileSurface = () => {
      const surface = selectActiveRightPanelSurface(
        useRightPanelStore.getState().byThreadKey,
        refA,
      );
      if (surface?.kind !== "file") return expect.unreachable();
      return surface;
    };
    useRightPanelStore.getState().openFile(refA, "README.md", 12);
    const stale = fileSurface().revealRequestId;
    useRightPanelStore.getState().openFile(refA, "README.md", 30);

    useRightPanelStore.getState().settleFileReveal(refA, "README.md", stale);
    expect(fileSurface().revealLine).toBe(30);

    useRightPanelStore
      .getState()
      .settleFileReveal(refA, "README.md", fileSurface().revealRequestId);
    expect(fileSurface()).toMatchObject({ relativePath: "README.md", revealLine: null });
  });

  it("tracks one surface per pull request", () => {
    const first = { projectId: "project-a", repository: "pingdotgg/t3code", number: 4909 };
    const second = { projectId: "project-a", repository: "pingdotgg/t3code", number: 4910 };
    useRightPanelStore.getState().openPullRequest(refA, first);
    useRightPanelStore.getState().openPullRequest(refA, second);
    const url = "https://gitlab.example.com/pingdotgg/t3code/-/merge_requests/4909";
    useRightPanelStore.getState().openPullRequest(refA, { ...first, url });
    useRightPanelStore.getState().openPullRequest(refA, first);

    const state = selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, refA);
    expect(state.surfaces.map((surface) => surface.id)).toEqual([
      pullRequestSurfaceId(first),
      pullRequestSurfaceId(second),
    ]);
    expect(state.activeSurfaceId).toBe(pullRequestSurfaceId(first));
    expect(
      selectActiveRightPanelSurface(useRightPanelStore.getState().byThreadKey, refA),
    ).toMatchObject({ url });
    expect(state.surfaces[1]).not.toHaveProperty("url");
    expect(state.surfaces[0]).not.toHaveProperty("revealUrl");
  });

  it("tracks split panes and the active pane within a terminal surface", () => {
    useRightPanelStore.getState().openTerminal(refA, "term-1");
    useRightPanelStore.getState().splitTerminal(refA, "terminal:term-1", "term-2");

    expect(selectActiveRightPanelSurface(useRightPanelStore.getState().byThreadKey, refA)).toEqual({
      id: "terminal:term-1",
      kind: "terminal",
      resourceId: "term-1",
      terminalIds: ["term-1", "term-2"],
      activeTerminalId: "term-2",
    });

    useRightPanelStore.getState().activateTerminal(refA, "terminal:term-1", "term-1");
    useRightPanelStore.getState().closeTerminal(refA, "terminal:term-1", "term-1");
    expect(selectActiveRightPanelSurface(useRightPanelStore.getState().byThreadKey, refA)).toEqual({
      id: "terminal:term-1",
      kind: "terminal",
      resourceId: "term-1",
      terminalIds: ["term-2"],
      activeTerminalId: "term-2",
    });
  });

  it("closing the final terminal pane removes its surface and closes the panel", () => {
    useRightPanelStore.getState().openTerminal(refA, "term-1");
    useRightPanelStore.getState().closeTerminal(refA, "terminal:term-1", "term-1");

    expect(selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, refA)).toEqual({
      isOpen: false,
      activeSurfaceId: null,
      surfaces: [],
    });
  });

  it("closing the active surface activates a neighboring surface", () => {
    useRightPanelStore.getState().openBrowser(refA, "tab-a");
    useRightPanelStore.getState().openTerminal(refA, "term-1");
    useRightPanelStore.getState().closeSurface(refA, "terminal:term-1");

    expect(selectActiveRightPanelSurface(useRightPanelStore.getState().byThreadKey, refA)?.id).toBe(
      "browser:tab-a",
    );
  });

  it("hides the panel when browser reconciliation removes its last session tab", () => {
    const store = useRightPanelStore.getState();
    store.openBrowser(refA, "tab-a");
    store.reconcileBrowserSurfaces(refA, []);
    expect(selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, refA)).toEqual({
      isOpen: false,
      activeSurfaceId: null,
      surfaces: [],
    });

    store.openBrowser(refA, "tab-b");
    store.open(refA, "diff");
    store.reconcileBrowserSurfaces(refA, []);
    expect(
      selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, refA),
    ).toMatchObject({ isOpen: true, activeSurfaceId: "diff" });
  });

  it("skips the store write when browser reconciliation changes nothing", () => {
    const store = useRightPanelStore.getState();
    store.openBrowser(refA, "tab-a");
    let writes = 0;
    const unsubscribe = useRightPanelStore.subscribe(() => {
      writes += 1;
    });
    store.reconcileBrowserSurfaces(refA, ["tab-a"]);
    store.reconcileBrowserSurfaces(refA, ["tab-a", "tab-hidden"], new Set(["tab-hidden"]));
    store.reconcileBrowserSurfaces(refB, []);
    unsubscribe();
    expect(writes).toBe(0);
  });

  it("skips the store write when file reconciliation changes nothing", () => {
    const store = useRightPanelStore.getState();
    store.open(refA, "diff");
    store.openFile(refA, "src/app.ts");
    let writes = 0;
    const unsubscribe = useRightPanelStore.subscribe(() => {
      writes += 1;
    });
    store.reconcileFileSurfaces(refA, true);
    store.reconcileFileSurfaces(refA, false);
    store.reconcileFileSurfaces(refA, false);
    store.reconcileFileSurfaces(refB, false);
    unsubscribe();
    expect(writes).toBe(1);
    expect(selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, refA)).toEqual({
      isOpen: true,
      activeSurfaceId: "diff",
      surfaces: [{ id: "diff", kind: "diff" }],
    });
  });

  it("drops panel terminals the server stopped listing, even behind another tab", () => {
    const store = useRightPanelStore.getState();
    store.openTerminal(refA, "term-1");
    store.splitTerminal(refA, "terminal:term-1", "term-2");
    store.openTerminal(refA, "term-3");
    store.openTerminal(refA, "term-4");
    store.open(refA, "diff");
    store.openTerminal(refB, "term-1");
    const revision = store.getUserActionRevision(refA);
    const state = () =>
      selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, refA);
    const surfaceIds = () => state().surfaces.map((surface) => surface.id);

    // The first listing is a baseline; term-4 is not listed yet, as right after this client opens it.
    store.reconcileTerminalSurfaces(refA, ["term-1", "term-2", "term-3"], "manager-1");
    expect(surfaceIds()).toEqual(["terminal:term-1", "terminal:term-3", "terminal:term-4", "diff"]);

    // An unchanged listing, such as a summary update, writes nothing.
    const unchanged = useRightPanelStore.getState();
    store.reconcileTerminalSurfaces(refA, ["term-3", "term-2", "term-1", "other"], "manager-1");
    expect(useRightPanelStore.getState()).toBe(unchanged);

    // Another thread's listing, as while the user is away from this one, leaves it alone.
    store.reconcileTerminalSurfaces(refB, [], "manager-1");
    store.reconcileTerminalSurfaces(refA, ["term-1", "term-4"], "manager-1");
    expect(state()).toMatchObject({
      isOpen: true,
      activeSurfaceId: "diff",
      surfaces: [
        { id: "terminal:term-1", terminalIds: ["term-1"], activeTerminalId: "term-1" },
        { id: "terminal:term-4" },
        { id: "diff" },
      ],
    });

    // A different manager can list nothing before old sessions reattach.
    store.reconcileTerminalSurfaces(refA, [], "manager-2");
    expect(surfaceIds()).toEqual(["terminal:term-1", "terminal:term-4", "diff"]);
    store.reconcileTerminalSurfaces(refA, ["term-1", "term-4"], "manager-2");
    store.reconcileTerminalSurfaces(refA, [], "manager-2");
    expect(state()).toMatchObject({
      isOpen: true,
      activeSurfaceId: "diff",
      surfaces: [{ id: "diff" }],
    });
    expect(store.getUserActionRevision(refA)).toBe(revision);
    expect(
      selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, refB).surfaces,
    ).toMatchObject([{ id: "terminal:term-1" }]);
  });

  it("moves a surface to a new index and keeps it there through browser reconciliation", () => {
    const store = useRightPanelStore.getState();
    store.openTerminal(refA, "term-1");
    store.openBrowser(refA, "tab-a");
    store.open(refA, "diff");
    const revision = store.getUserActionRevision(refA);
    const surfaceIds = () =>
      selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, refA).surfaces.map(
        (surface) => surface.id,
      );

    store.moveSurface(refA, "browser:tab-a", 0);
    expect(surfaceIds()).toEqual(["browser:tab-a", "terminal:term-1", "diff"]);
    store.moveSurface(refA, "browser:tab-a", 2);
    expect(surfaceIds()).toEqual(["terminal:term-1", "diff", "browser:tab-a"]);
    store.moveSurface(refA, "browser:tab-a", 0);

    store.reconcileBrowserSurfaces(refA, ["tab-a", "tab-b"]);
    expect(surfaceIds()).toEqual(["browser:tab-a", "terminal:term-1", "diff", "browser:tab-b"]);
    store.moveSurfaces(refA, ["terminal:term-1", "diff"], "browser:tab-b");
    expect(surfaceIds()).toEqual(["browser:tab-a", "browser:tab-b", "terminal:term-1", "diff"]);
    store.moveSurfaces(refA, ["terminal:term-1", "diff"], "browser:tab-a");
    expect(surfaceIds()).toEqual(["terminal:term-1", "diff", "browser:tab-a", "browser:tab-b"]);
    expect(store.getUserActionRevision(refA)).toBe(revision);
  });

  it("promotes a moved preview file tab without altering unmoved previews", () => {
    const store = useRightPanelStore.getState();
    const state = () =>
      selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, refA);
    store.open(refA, "diff");
    store.openFile(refA, "README.md");
    store.openFile(refA, "src/preview.ts", undefined, "preview");

    store.moveSurfaces(refA, ["diff"], "file:README.md");
    expect(state().surfaces.map((surface) => surface.id)).toEqual([
      "file:README.md",
      "diff",
      "file:src/preview.ts",
    ]);
    const stillPreview = state().surfaces.find((surface) => surface.id === "file:src/preview.ts");
    expect(stillPreview).toBeDefined();
    expect(isPreviewFileSurface(stillPreview!)).toBe(true);

    store.moveSurfaces(refA, ["file:src/preview.ts"], "file:src/preview.ts");
    const afterNoop = state().surfaces.find((surface) => surface.id === "file:src/preview.ts");
    expect(afterNoop).toBeDefined();
    expect(isPreviewFileSurface(afterNoop!)).toBe(true);

    store.moveSurfaces(refA, ["file:src/preview.ts"], "file:README.md");
    expect(state().surfaces.map((surface) => surface.id)).toEqual([
      "file:src/preview.ts",
      "file:README.md",
      "diff",
    ]);
    const promoted = state().surfaces.find((surface) => surface.id === "file:src/preview.ts");
    expect(promoted).toBeDefined();
    expect(promoted).not.toHaveProperty("tabMode");
    expect(isPreviewFileSurface(promoted!)).toBe(false);

    store.openFile(refA, "src/next.ts", undefined, "preview");
    expect(state().surfaces.map((surface) => surface.id)).toEqual([
      "file:src/preview.ts",
      "file:README.md",
      "diff",
      "file:src/next.ts",
    ]);
  });

  // bottega: Cover minimize/restore lifecycle, auto-restore on open, and persistence pruning.
  it("minimizes, restores, auto-restores on reopen, and prunes minimized surfaces across persistence", async () => {
    const store = useRightPanelStore.getState();
    const state = () =>
      selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, refA);

    store.open(refA, "diff");
    store.openBrowser(refA, "tab-1");
    store.openFile(refA, "src/index.ts");

    store.minimizeSurfaces(refA, ["browser:tab-1"]);
    expect(state().isOpen).toBe(true);
    expect(state().minimizedSurfaceIds).toEqual(["browser:tab-1"]);

    await reloadRightPanelStore();
    expect(state().minimizedSurfaceIds).toEqual(["browser:tab-1"]);

    // Reopening a minimized browser tab restores it automatically.
    useRightPanelStore.getState().openBrowser(refA, "tab-1");
    expect(state().minimizedSurfaceIds).toBeUndefined();
    expect(state().activeSurfaceId).toBe("browser:tab-1");

    // Minimizing and then explicitly restoring works and updates activeSurfaceId.
    useRightPanelStore.getState().minimizeSurfaces(refA, ["diff", "file:src/index.ts"]);
    expect(state().minimizedSurfaceIds).toEqual(["diff", "file:src/index.ts"]);
    useRightPanelStore.getState().restoreSurfaces(refA, ["file:src/index.ts"], "file:src/index.ts");
    expect(state().minimizedSurfaceIds).toEqual(["diff"]);
    expect(state().activeSurfaceId).toBe("file:src/index.ts");

    // Closing a minimized surface prunes it from minimizedSurfaceIds.
    useRightPanelStore.getState().closeSurface(refA, "diff");
    expect(state().minimizedSurfaceIds).toBeUndefined();

    // Closing a visible surface skips a minimized neighbor and selects the next visible surface.
    useRightPanelStore.getState().open(refA, "diff");
    useRightPanelStore.getState().minimizeSurfaces(refA, ["browser:tab-1"]);
    useRightPanelStore.getState().activateSurface(refA, "file:src/index.ts");
    useRightPanelStore
      .getState()
      .reorderSurfaces(refA, ["file:src/index.ts", "browser:tab-1", "diff"]);
    useRightPanelStore.getState().closeSurface(refA, "file:src/index.ts");
    expect(state().activeSurfaceId).toBe("diff");
    expect(state().minimizedSurfaceIds).toEqual(["browser:tab-1"]);

    // Minimizing the last visible surface clears activeSurfaceId instead of pointing at a hidden card.
    useRightPanelStore.getState().minimizeSurfaces(refA, ["diff"]);
    expect(state().activeSurfaceId).toBeNull();
    expect(state().minimizedSurfaceIds).toEqual(["browser:tab-1", "diff"]);

    // Minimizing or closing another card resolves fallback focus through the container's remembered child.
    useRightPanelStore.getState().closeAllSurfaces(refA);
    useRightPanelStore.getState().openFile(refA, "src/a.ts");
    useRightPanelStore.getState().openFile(refA, "src/b.ts");
    useRightPanelStore.getState().open(refA, "diff");
    useRightPanelStore.getState().activateSurface(refA, "file:src/a.ts");
    useRightPanelStore.getState().activateSurface(refA, "diff");
    useRightPanelStore.getState().minimizeSurfaces(refA, ["diff"]);
    expect(state().activeSurfaceId).toBe("file:src/a.ts");
    useRightPanelStore.getState().restoreSurfaces(refA, ["diff"], "diff");
    useRightPanelStore.getState().closeSurface(refA, "diff");
    expect(state().activeSurfaceId).toBe("file:src/a.ts");

    // Cold reload with hydrated file A selected preserves A after activating and minimizing Diff.
    useRightPanelStore.setState((prev) => ({
      ...prev,
      byThreadKey: {
        ...prev.byThreadKey,
        "env-1:thread-B": {
          isOpen: true,
          activeSurfaceId: "file:src/a.ts",
          surfaces: [
            {
              id: "file:src/a.ts",
              kind: "file",
              relativePath: "src/a.ts",
              revealLine: null,
              revealRequestId: 1,
            },
            {
              id: "file:src/b.ts",
              kind: "file",
              relativePath: "src/b.ts",
              revealLine: null,
              revealRequestId: 2,
            },
            { id: "diff", kind: "diff" },
          ],
        },
      },
    }));
    useRightPanelStore.getState().activateSurface(refB, "diff");
    useRightPanelStore.getState().minimizeSurfaces(refB, ["diff"]);
    expect(
      selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, refB).activeSurfaceId,
    ).toBe("file:src/a.ts");

    // Without an active Multi-column card host (e.g. narrow sheet, pop-out, or default layout),
    // opening or selecting a 3rd browser is never minimized or blocked.
    useRightPanelStore.getState().closeAllSurfaces(refA);
    useRightPanelStore.getState().openBrowser(refA, "legacy-1");
    useRightPanelStore.getState().openBrowser(refA, "legacy-2");
    useRightPanelStore.getState().openBrowser(refA, "legacy-3");
    useRightPanelStore.getState().activateSurface(refA, "browser:legacy-1");
    expect(state().activeSurfaceId).toBe("browser:legacy-1");
    expect(state().minimizedSurfaceIds).toBeUndefined();
    useRightPanelStore.getState().close(refA);

    // Register an active Multi-column card host for refA -> quotas apply only while active.
    const unregisterQuotaHost = registerMultiColumnQuotaHost("env-1:thread-A", {
      getPreviewSessions: () => readThreadPreviewState(refA).sessions,
    });
    try {
      // Reopening an existing browser while the card layout is active trims legacy overflow to 2/2.
      useRightPanelStore.getState().openBrowser(refA, "legacy-1");
      expect(state().activeSurfaceId).toBe("browser:legacy-1");
      const openLegacyBrowsers = state().surfaces.filter(
        (surface) => !(state().minimizedSurfaceIds ?? []).includes(surface.id),
      );
      expect(openLegacyBrowsers).toHaveLength(2);
      expect(state().minimizedSurfaceIds).toEqual(["browser:legacy-2"]);

      useRightPanelStore.getState().closeAllSurfaces(refA);
      useRightPanelStore.getState().openBrowser(refA, "web-a");
      useRightPanelStore.getState().openBrowser(refA, "web-b");
      useRightPanelStore.getState().minimizeSurfaces(refA, ["browser:web-a"]);
      useRightPanelStore.getState().openBrowser(refA, "web-c");
      // Direct reopen via openBrowser must stay blocked at 2/2 instead of showing 3 visible browsers.
      useRightPanelStore.getState().openBrowser(refA, "web-a");
      expect(state().minimizedSurfaceIds).toEqual(["browser:web-a"]);
      expect(state().activeSurfaceId).toBe("browser:web-c");

      // Collapsing with one retained browser and toggling preview reopens the workspace without creating a second browser.
      useRightPanelStore.getState().closeAllSurfaces(refA);
      useRightPanelStore.getState().openBrowser(refA, "web-solo");
      useRightPanelStore.getState().close(refA);
      const createSpy = vi.fn();
      toggleMultiColumnPreview({
        threadRef: refA,
        previewState: readThreadPreviewState(refA),
        canOperatePreview: true,
        createBrowserSurface: createSpy,
      });
      expect(createSpy).not.toHaveBeenCalled();
      expect(state().isOpen).toBe(true);
      expect(state().surfaces.map((surface) => surface.id)).toEqual(["browser:web-solo"]);

      // Toggling Diff or Browser while hidden behind another maximized column reveals it instead of minimizing it.
      useRightPanelStore.getState().open(refA, "diff");
      const openDiffSpy = vi.fn();
      toggleMultiColumnDiff(refA, openDiffSpy, "chat");
      expect(openDiffSpy).toHaveBeenCalledTimes(1);
      expect(state().minimizedSurfaceIds).toBeUndefined();
      expect(state().activeSurfaceId).toBe("diff");
      // When Diff itself is maximized, toggling Diff minimizes it.
      toggleMultiColumnDiff(refA, openDiffSpy, "diff");
      expect(state().minimizedSurfaceIds).toEqual(["diff"]);

      toggleMultiColumnPreview({
        threadRef: refA,
        previewState: readThreadPreviewState(refA),
        canOperatePreview: true,
        createBrowserSurface: createSpy,
        maximizedColumnId: "chat",
      });
      expect(state().activeSurfaceId).toBe("browser:web-solo");
      expect(state().minimizedSurfaceIds).toEqual(["diff"]);
      // When that Browser itself is maximized, toggling Preview minimizes it.
      toggleMultiColumnPreview({
        threadRef: refA,
        previewState: readThreadPreviewState(refA),
        canOperatePreview: true,
        createBrowserSurface: createSpy,
        maximizedColumnId: "browser:web-solo",
      });
      expect(state().minimizedSurfaceIds).toEqual(["diff", "browser:web-solo"]);
    } finally {
      unregisterQuotaHost();
    }

    // Widening from narrow sheet (3 unminimized browsers) into an active card host trims overflow via reconcileMultiColumnQuotas.
    useRightPanelStore.getState().closeAllSurfaces(refA);
    useRightPanelStore.getState().openBrowser(refA, "sheet-1");
    useRightPanelStore.getState().openBrowser(refA, "sheet-2");
    useRightPanelStore.getState().openBrowser(refA, "sheet-3");
    useRightPanelStore.getState().activateSurface(refA, "browser:sheet-1");
    expect(state().minimizedSurfaceIds).toBeUndefined();
    const unregisterAfterWiden = registerMultiColumnQuotaHost("env-1:thread-A", {
      getPreviewSessions: () => readThreadPreviewState(refA).sessions,
    });
    try {
      useRightPanelStore.getState().reconcileMultiColumnQuotas(refA);
      expect(state().activeSurfaceId).toBe("browser:sheet-1");
      expect(state().minimizedSurfaceIds).toEqual(["browser:sheet-2"]);
    } finally {
      unregisterAfterWiden();
    }

    // Migration drops stale minimizedSurfaceIds that no longer belong to surfaces.
    const migrated = migratePersistedRightPanelState({
      byThreadKey: {
        "env-1:thread-A": {
          isOpen: true,
          activeSurfaceId: "diff",
          surfaces: [{ id: "diff", kind: "diff" }],
          minimizedSurfaceIds: ["diff", "diff", "missing-id"],
        },
      },
    });
    expect(migrated.byThreadKey["env-1:thread-A"]?.minimizedSurfaceIds).toEqual(["diff"]);
  });

  it("supports checkout-scoped targetThreadRef on diff, files, file, and terminal surfaces", () => {
    const store = useRightPanelStore.getState();
    const state = () =>
      selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, refA);

    // Opening diff/files/file/terminal with a targetThreadRef records the owning checkout and scopes file/files IDs.
    store.open(refA, "diff", refB);
    store.open(refA, "files", refB);
    store.navigateFolder(refA, "files:env-1:thread-B", "src/components", "src/components");
    expect(state().surfaces).toEqual([
      { id: "diff", kind: "diff", targetThreadRef: refB },
      {
        id: "file:env-1:thread-B:src/components",
        kind: "file",
        relativePath: "src/components",
        revealLine: null,
        revealRequestId: 1,
        targetThreadRef: refB,
      },
    ]);
    // Navigating back up to root from B stays in B's checkout without colliding with A's root folder.
    store.open(refA, "files", refA);
    store.navigateFolder(refA, "file:env-1:thread-B:src/components", "", "src/components");
    expect(state().surfaces).toEqual([
      { id: "diff", kind: "diff", targetThreadRef: refB },
      {
        id: "files:env-1:thread-B",
        kind: "files",
        folderTrail: "src/components",
        targetThreadRef: refB,
      },
      { id: "files:env-1:thread-A", kind: "files", targetThreadRef: refA },
    ]);

    // Identically named files across A and B do not overwrite each other; preview and keepFile stay checkout-scoped.
    store.openFile(refA, "README.md", 1, "kept", refA);
    store.openFile(refA, "README.md", 12, "preview", refB);
    expect(state().surfaces.map((surface) => surface.id)).toContain(
      "file:env-1:thread-A:README.md",
    );
    expect(state().surfaces.map((surface) => surface.id)).toContain(
      "file:env-1:thread-B:README.md",
    );
    store.keepFile(refA, "README.md", refB);
    expect(
      state().surfaces.find((surface) => surface.id === "file:env-1:thread-B:README.md"),
    ).not.toHaveProperty("tabMode");

    store.openTerminal(refA, "term-b1", refB);
    expect(state().surfaces.find((surface) => surface.id === "terminal:term-b1")).toEqual({
      id: "terminal:term-b1",
      kind: "terminal",
      resourceId: "term-b1",
      terminalIds: ["term-b1"],
      activeTerminalId: "term-b1",
      targetThreadRef: refB,
    });

    // Host thread terminal reconciliation skips refB's terminal, while execution-scoped reconciliation tracks refB.
    expect([...collectOwnedPanelTerminalIds(state().surfaces, refA)]).toEqual([]);
    const snapA = Symbol("snap-a");
    store.reconcileTerminalSurfaces(refA, [], snapA);
    expect(state().surfaces.some((surface) => surface.id === "terminal:term-b1")).toBe(true);
    const snapB = Symbol("snap-b");
    store.reconcileTerminalSurfaces(refA, ["term-b1"], snapB, refB);
    expect(state().surfaces.some((surface) => surface.id === "terminal:term-b1")).toBe(true);
    store.reconcileTerminalSurfaces(refA, [], snapB, refB);
    expect(state().surfaces.some((surface) => surface.id === "terminal:term-b1")).toBe(false);

    // Re-opening diff targeting host refA preserves explicit targetThreadRef so route switches keep A as owner.
    store.open(refA, "diff", refA);
    expect(state().surfaces.find((surface) => surface.id === "diff")).toEqual({
      id: "diff",
      kind: "diff",
      targetThreadRef: refA,
    });

    // Opening peer B's diff then host A's diff without an explicit target clears B's checkout target.
    store.open(refA, "diff", refB);
    expect(state().surfaces.find((surface) => surface.id === "diff")).toEqual({
      id: "diff",
      kind: "diff",
      targetThreadRef: refB,
    });
    store.open(refA, "diff");
    expect(state().surfaces.find((surface) => surface.id === "diff")).toEqual({
      id: "diff",
      kind: "diff",
    });

    // Legacy group placeholders must not become side conversations after reload.
    const migrated = migratePersistedRightPanelState({
      byThreadKey: {
        "env-1:thread-A": {
          isOpen: true,
          activeSurfaceId: "diff",
          surfaces: [
            { id: "diff", kind: "diff", targetThreadRef: refB },
            { id: "files", kind: "files", targetThreadRef: { environmentId: "env-1" } },
            { id: "files", kind: "files", targetThreadRef: refB },
            {
              id: "file:README.md",
              kind: "file",
              relativePath: "README.md",
              revealLine: null,
              revealRequestId: 1,
              targetThreadRef: refB,
            },
            {
              id: "thread:env-remote:peer-remote",
              kind: "thread",
              threadId: "peer-remote",
              environmentId: "env-remote",
              groupPeer: true,
            },
          ],
        },
      },
    });
    expect(migrated.byThreadKey["env-1:thread-A"]?.surfaces).toEqual([
      { id: "diff", kind: "diff", targetThreadRef: refB },
      { id: "files", kind: "files" },
      { id: "files:env-1:thread-B", kind: "files", targetThreadRef: refB },
      {
        id: "file:env-1:thread-B:README.md",
        kind: "file",
        relativePath: "README.md",
        revealLine: null,
        revealRequestId: 1,
        targetThreadRef: refB,
      },
    ]);
  });

  it("isolates cross-environment preview surfaces during host and peer reconciliation", () => {
    const store = useRightPanelStore.getState();
    const remotePeer = scopeThreadRef(EnvironmentId.make("env-remote"), ThreadId.make("peer-r"));
    const unhost = hostRightPanel(remotePeer, refA);
    try {
      store.openBrowser(refA, "tab-local");
      store.openBrowser(refA, "tab-remote", remotePeer);

      // Host server reconciliation drops missing host tabs but keeps remote-owned preview cards.
      store.reconcileBrowserSurfaces(refA, []);
      expect(
        selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, refA).surfaces,
      ).toEqual([
        {
          id: "browser:tab-remote",
          kind: "preview",
          resourceId: "tab-remote",
          targetThreadRef: remotePeer,
        },
      ]);

      // Peer server reconciliation drops the remote-owned preview card once closed on its server.
      store.reconcileBrowserSurfaces(remotePeer, []);
      expect(
        selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, refA).surfaces,
      ).toEqual([]);
    } finally {
      unhost();
    }

    // bottega: A fork can display the original conversation's editor without hosting it.
    store.openBrowser(refA, "inherited", refB);
    store.reconcileBrowserSurfaces(refB, ["inherited"]);
    expect(selectActiveRightPanelSurface(useRightPanelStore.getState().byThreadKey, refA)?.id).toBe(
      "browser:inherited",
    );
    store.reconcileBrowserSurfaces(refB, []);
    expect(
      selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, refA),
    ).toMatchObject({
      isOpen: false,
      activeSurfaceId: null,
      surfaces: [],
    });
  });
});
