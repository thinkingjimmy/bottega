/**
 * [INPUT]: Synthetic thread switches, foreign-project surfaces, pop-out tab closes, thread deletions, LRU overflows, and project/environment changes.
 * [OUTPUT]: Unit verification of reconcileWarmPanelApps isolation, foreign-project exclusion, external close/deletion eviction, parking, explicit eviction, and deterministic DOM ordering.
 * [POS]: Unit test suite for the same-project panel App keep-alive pool.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { describe, expect, it } from "vite-plus/test";
import type { ThreadRightPanelState } from "../../rightPanelStore";
import { appSurface } from "./appFixtures";
import { EMPTY_WARM_PANEL_APPS_STATE, reconcileWarmPanelApps } from "./appPanelKeepAlive.logic";

const ENV_1 = EnvironmentId.make("env-1");
const ENV_2 = EnvironmentId.make("env-2");
const PROJECT_1 = ProjectId.make("project-1");
const PROJECT_2 = ProjectId.make("project-2");
const THREAD_A = scopeThreadRef(ENV_1, ThreadId.make("thread-a"));
const THREAD_B = scopeThreadRef(ENV_1, ThreadId.make("thread-b"));
const THREAD_C = scopeThreadRef(ENV_1, ThreadId.make("thread-c"));
const THREAD_OTHER_PROJECT = scopeThreadRef(ENV_1, ThreadId.make("thread-other-project"));
const THREAD_OTHER_PROJECT_2 = scopeThreadRef(ENV_1, ThreadId.make("thread-other-project-2"));
const THREAD_OTHER_ENV = scopeThreadRef(ENV_2, ThreadId.make("thread-other-env"));

const panelState = (surfaces: ThreadRightPanelState["surfaces"]): ThreadRightPanelState => ({
  isOpen: surfaces.length > 0,
  activeSurfaceId: surfaces[0]?.id ?? null,
  surfaces,
});

describe("reconcileWarmPanelApps", () => {
  it("reuses same-project Apps across threads and parks Apps absent on the target thread", () => {
    const base = appSurface("bottega.base", PROJECT_1);
    const ledger = appSurface("ledger", PROJECT_1);
    const ownerThreadStates = {
      [scopedThreadKey(THREAD_A)]: panelState([base]),
      [scopedThreadKey(THREAD_B)]: panelState([ledger]),
    };

    // Open Base on Thread A.
    let state = reconcileWarmPanelApps(EMPTY_WARM_PANEL_APPS_STATE, {
      projectId: PROJECT_1,
      threadRef: THREAD_A,
      surfaces: [base],
      ownerThreadStates,
    });
    expect(
      state.entries.map((entry) => [
        entry.surface.id,
        entry.active,
        entry.threadRef.threadId,
        entry.hostScopeKey,
      ]),
    ).toEqual([[base.id, true, THREAD_A.threadId, `${ENV_1}:${PROJECT_1}`]]);

    // Switch to Thread B (same project) which has no Apps open -> Base stays parked bound to Thread A.
    state = reconcileWarmPanelApps(state, {
      projectId: PROJECT_1,
      threadRef: THREAD_B,
      surfaces: [],
      ownerThreadStates,
    });
    expect(
      state.entries.map((entry) => [entry.surface.id, entry.active, entry.threadRef.threadId]),
    ).toEqual([[base.id, false, THREAD_A.threadId]]);

    // Open Ledger on Thread B -> Base remains parked, Ledger is active, order is sorted by surface.id.
    state = reconcileWarmPanelApps(state, {
      projectId: PROJECT_1,
      threadRef: THREAD_B,
      surfaces: [ledger],
      ownerThreadStates,
    });
    expect(
      state.entries.map((entry) => [entry.surface.id, entry.active, entry.threadRef.threadId]),
    ).toEqual([
      [base.id, false, THREAD_A.threadId],
      [ledger.id, true, THREAD_B.threadId],
    ]);

    // Switch back to Thread A -> Base becomes active again, Ledger parks bound to Thread B.
    state = reconcileWarmPanelApps(state, {
      projectId: PROJECT_1,
      threadRef: THREAD_A,
      surfaces: [base],
      ownerThreadStates,
    });
    expect(
      state.entries.map((entry) => [entry.surface.id, entry.active, entry.threadRef.threadId]),
    ).toEqual([
      [base.id, true, THREAD_A.threadId],
      [ledger.id, false, THREAD_B.threadId],
    ]);

    // Re-running with identical inputs returns the exact same state reference (idempotent).
    const same = reconcileWarmPanelApps(state, {
      projectId: PROJECT_1,
      threadRef: THREAD_A,
      surfaces: [base],
      ownerThreadStates,
    });
    expect(same).toBe(state);
  });

  it("evicts an App immediately when explicitly closed on the active thread or externally from its owner thread", () => {
    const base = appSurface("bottega.base", PROJECT_1);
    const ledger = appSurface("ledger", PROJECT_1);
    const bothOpen = {
      [scopedThreadKey(THREAD_A)]: panelState([base]),
      [scopedThreadKey(THREAD_B)]: panelState([ledger]),
    };

    let state = reconcileWarmPanelApps(EMPTY_WARM_PANEL_APPS_STATE, {
      projectId: PROJECT_1,
      threadRef: THREAD_A,
      surfaces: [base],
      ownerThreadStates: bothOpen,
    });
    state = reconcileWarmPanelApps(state, {
      projectId: PROJECT_1,
      threadRef: THREAD_B,
      surfaces: [ledger],
      ownerThreadStates: bothOpen,
    });
    // Closing Ledger on Thread B evicts Ledger immediately while leaving Base parked.
    state = reconcileWarmPanelApps(state, {
      projectId: PROJECT_1,
      threadRef: THREAD_B,
      surfaces: [],
      ownerThreadStates: {
        [scopedThreadKey(THREAD_A)]: panelState([base]),
        [scopedThreadKey(THREAD_B)]: panelState([]),
      },
    });
    expect(state.entries.map((entry) => [entry.surface.id, entry.active])).toEqual([
      [base.id, false],
    ]);

    // Closing parked Base on Thread A from a pop-out window immediately evicts the parked entry.
    state = reconcileWarmPanelApps(state, {
      projectId: PROJECT_1,
      threadRef: THREAD_B,
      surfaces: [],
      ownerThreadStates: {
        [scopedThreadKey(THREAD_A)]: panelState([]),
        [scopedThreadKey(THREAD_B)]: panelState([]),
      },
    });
    expect(state.entries).toEqual([]);

    // Deleting the owner thread also evicts its parked App immediately.
    state = reconcileWarmPanelApps(EMPTY_WARM_PANEL_APPS_STATE, {
      projectId: PROJECT_1,
      threadRef: THREAD_A,
      surfaces: [base],
      ownerThreadStates: { [scopedThreadKey(THREAD_A)]: panelState([base]) },
    });
    state = reconcileWarmPanelApps(state, {
      projectId: PROJECT_1,
      threadRef: THREAD_B,
      surfaces: [],
      ownerThreadStates: {},
    });
    expect(state.entries).toEqual([]);
  });

  it("never parks an App from another project under the active host project", () => {
    const foreignApp = appSurface("ledger", PROJECT_1);
    const ownerThreadStates = {
      [scopedThreadKey(THREAD_OTHER_PROJECT)]: panelState([foreignApp]),
    };

    // Suppose a restored group surface under PROJECT_2 carries a PROJECT_1 App.
    let state = reconcileWarmPanelApps(EMPTY_WARM_PANEL_APPS_STATE, {
      projectId: PROJECT_2,
      threadRef: THREAD_OTHER_PROJECT,
      surfaces: [foreignApp],
      ownerThreadStates,
    });
    expect(state.entries.map((entry) => [entry.surface.id, entry.hostScopeKey])).toEqual([
      [foreignApp.id, `${ENV_1}:${PROJECT_2}`],
    ]);

    // Switching to another thread under PROJECT_2 must NOT park the PROJECT_1 App.
    state = reconcileWarmPanelApps(state, {
      projectId: PROJECT_2,
      threadRef: THREAD_OTHER_PROJECT_2,
      surfaces: [],
      ownerThreadStates,
    });
    expect(state.entries).toEqual([]);
  });

  it("enforces the LRU cap only against parked entries and never evicts active Apps", () => {
    const a1 = appSurface("app-1", PROJECT_1);
    const a2 = appSurface("app-2", PROJECT_1);
    const a3 = appSurface("app-3", PROJECT_1);
    const ownerThreadStates = {
      [scopedThreadKey(THREAD_A)]: panelState([a1]),
      [scopedThreadKey(THREAD_B)]: panelState([a2]),
      [scopedThreadKey(THREAD_C)]: panelState([a3]),
    };

    let state = reconcileWarmPanelApps(EMPTY_WARM_PANEL_APPS_STATE, {
      projectId: PROJECT_1,
      threadRef: THREAD_A,
      surfaces: [a1],
      ownerThreadStates,
      maxEntries: 2,
    });
    state = reconcileWarmPanelApps(state, {
      projectId: PROJECT_1,
      threadRef: THREAD_B,
      surfaces: [a2],
      ownerThreadStates,
      maxEntries: 2,
    });
    // Opening a3 on Thread C overflows maxEntries=2 and evicts oldest parked entry (a1).
    state = reconcileWarmPanelApps(state, {
      projectId: PROJECT_1,
      threadRef: THREAD_C,
      surfaces: [a3],
      ownerThreadStates,
      maxEntries: 2,
    });
    expect(state.entries.map((entry) => [entry.surface.id, entry.active])).toEqual([
      [a2.id, false],
      [a3.id, true],
    ]);
  });

  it("clears all previous Apps immediately when switching projects, environments, or clearing scope", () => {
    const base1 = appSurface("bottega.base", PROJECT_1);
    const base2 = appSurface("bottega.base", PROJECT_2);

    let state = reconcileWarmPanelApps(EMPTY_WARM_PANEL_APPS_STATE, {
      projectId: PROJECT_1,
      threadRef: THREAD_A,
      surfaces: [base1],
    });
    state = reconcileWarmPanelApps(state, {
      projectId: PROJECT_2,
      threadRef: THREAD_OTHER_PROJECT,
      surfaces: [base2],
    });
    expect(state.entries.map((entry) => entry.surface.projectId)).toEqual([PROJECT_2]);

    state = reconcileWarmPanelApps(state, {
      projectId: PROJECT_1,
      threadRef: THREAD_OTHER_ENV,
      surfaces: [],
    });
    expect(state.entries).toEqual([]);

    state = reconcileWarmPanelApps(state, {
      projectId: null,
      threadRef: null,
      surfaces: [],
    });
    expect(state).toBe(EMPTY_WARM_PANEL_APPS_STATE);
  });
});
