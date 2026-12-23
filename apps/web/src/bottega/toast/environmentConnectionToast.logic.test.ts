/**
 * [INPUT]: Synthetic environment availability snapshots, active thread environment IDs, routes, and logical timestamps.
 * [OUTPUT]: Unit tests covering background host selection, offline priority, focus mutual exclusion, anti-flicker grace, recovery dismissal, and per-host dismissal.
 * [POS]: Regression suite for environmentConnectionToast.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";

import {
  activeBackgroundConnectionToastNotice,
  BACKGROUND_CONNECTION_TOAST_SHOW_DELAY_MS,
  dismissBackgroundConnectionToast,
  evaluateBackgroundConnectionHosts,
  INITIAL_BACKGROUND_CONNECTION_TOAST_STATE,
  pruneDismissedHostIds,
  shouldSuppressBackgroundConnectionToastRoute,
  stepBackgroundConnectionToast,
  updateObservedActiveHosts,
  type BackgroundConnectionHost,
} from "./environmentConnectionToast.logic";

const localMac = EnvironmentId.make("env-local-mbp");
const macMini = EnvironmentId.make("env-mac-mini");
const studio = EnvironmentId.make("env-studio");
const EMPTY_DISMISSED: ReadonlySet<EnvironmentId> = new Set();

function host(
  environmentId: EnvironmentId,
  label: string,
  availability: BackgroundConnectionHost["availability"],
  extra?: Partial<BackgroundConnectionHost>,
): BackgroundConnectionHost {
  return {
    environmentId,
    label,
    availability,
    enabled: true,
    ...extra,
  };
}

describe("environmentConnectionToast.logic", () => {
  it("suppresses cold-start sleeping offline hosts while surfacing active reconnects and dropped live hosts", () => {
    const initialHosts = [
      host(localMac, "MacBook Pro", "online"),
      host(macMini, "Mac mini", "offline"),
      host(studio, "Studio", "online"),
    ];
    let observed = updateObservedActiveHosts(new Set(), initialHosts);

    const coldStart = evaluateBackgroundConnectionHosts({
      hosts: initialHosts,
      observedActiveIds: observed,
      dismissedHostIds: EMPTY_DISMISSED,
      activeThreadEnvironmentId: localMac,
      suppressedByRoute: false,
    });
    expect(coldStart.notice).toBeNull();

    const afterStudioDrop = [
      host(localMac, "MacBook Pro", "online"),
      host(macMini, "Mac mini", "offline"),
      host(studio, "Studio", "offline"),
    ];
    observed = updateObservedActiveHosts(observed, afterStudioDrop);
    const dropped = evaluateBackgroundConnectionHosts({
      hosts: afterStudioDrop,
      observedActiveIds: observed,
      dismissedHostIds: EMPTY_DISMISSED,
      activeThreadEnvironmentId: localMac,
      suppressedByRoute: false,
    });
    expect(dropped.notice).toEqual({
      kind: "offline",
      hosts: [{ environmentId: studio, label: "Studio" }],
    });
  });

  it("prioritizes offline hosts over reconnecting ones so the recovery action stays available", () => {
    const initial = [
      host(localMac, "MacBook Pro", "online"),
      host(macMini, "Mac mini", "online"),
      host(studio, "Studio", "online"),
    ];
    const observed = updateObservedActiveHosts(new Set(), initial);
    const mixed = [
      host(localMac, "MacBook Pro", "online"),
      host(macMini, "Mac mini", "reconnecting"),
      host(studio, "Studio", "offline"),
    ];

    const evaluation = evaluateBackgroundConnectionHosts({
      hosts: mixed,
      observedActiveIds: observed,
      dismissedHostIds: EMPTY_DISMISSED,
      activeThreadEnvironmentId: localMac,
      suppressedByRoute: false,
    });
    expect(evaluation.notice).toEqual({
      kind: "offline",
      hosts: [{ environmentId: studio, label: "Studio" }],
    });
  });

  it("reports no toast for a remote-control-off computer, still reports offline, and a mixed pair reports only the offline one", () => {
    const initial = [
      host(localMac, "MacBook Pro", "online"),
      host(macMini, "Mac mini", "online"),
      host(studio, "Studio", "online"),
    ];
    const observed = updateObservedActiveHosts(new Set(), initial);

    const refusedOnly = evaluateBackgroundConnectionHosts({
      hosts: [
        host(localMac, "MacBook Pro", "online"),
        host(macMini, "Mac mini", "remoteControlOff"),
        host(studio, "Studio", "online"),
      ],
      observedActiveIds: observed,
      dismissedHostIds: EMPTY_DISMISSED,
      activeThreadEnvironmentId: localMac,
      suppressedByRoute: false,
    });
    expect(refusedOnly.notice).toBeNull();

    const mixedPair = evaluateBackgroundConnectionHosts({
      hosts: [
        host(localMac, "MacBook Pro", "online"),
        host(macMini, "Mac mini", "remoteControlOff"),
        host(studio, "Studio", "offline"),
      ],
      observedActiveIds: observed,
      dismissedHostIds: EMPTY_DISMISSED,
      activeThreadEnvironmentId: localMac,
      suppressedByRoute: false,
    });
    expect(mixedPair.notice).toEqual({
      kind: "offline",
      hosts: [{ environmentId: studio, label: "Studio" }],
    });
  });

  it("ignores short reconnect blips, shows after the grace delay, upgrades in place to offline, and closes cleanly on recovery", () => {
    const reconnectingHosts = [
      host(localMac, "MacBook Pro", "online"),
      host(macMini, "Mac mini", "reconnecting"),
    ];
    let observed = updateObservedActiveHosts(new Set(), reconnectingHosts);
    const evalReconnecting = evaluateBackgroundConnectionHosts({
      hosts: reconnectingHosts,
      observedActiveIds: observed,
      dismissedHostIds: EMPTY_DISMISSED,
      activeThreadEnvironmentId: localMac,
      suppressedByRoute: false,
    });

    let state = stepBackgroundConnectionToast(
      INITIAL_BACKGROUND_CONNECTION_TOAST_STATE,
      evalReconnecting,
      { nowMs: 1_000, deadlinePassed: false },
    );
    expect(state.phase).toBe("waiting");
    expect(activeBackgroundConnectionToastNotice(state)).toBeNull();

    // Recovering before the grace delay clears silently with zero flash.
    const onlineHosts = [
      host(localMac, "MacBook Pro", "online"),
      host(macMini, "Mac mini", "online"),
    ];
    const evalOnline = evaluateBackgroundConnectionHosts({
      hosts: onlineHosts,
      observedActiveIds: observed,
      dismissedHostIds: EMPTY_DISMISSED,
      activeThreadEnvironmentId: localMac,
      suppressedByRoute: false,
    });
    expect(
      stepBackgroundConnectionToast(state, evalOnline, { nowMs: 1_500, deadlinePassed: false }),
    ).toEqual(INITIAL_BACKGROUND_CONNECTION_TOAST_STATE);

    // When the grace period elapses, the lightweight reconnecting toast becomes visible.
    state = stepBackgroundConnectionToast(state, evalReconnecting, {
      nowMs: 1_000 + BACKGROUND_CONNECTION_TOAST_SHOW_DELAY_MS,
      deadlinePassed: true,
    });
    expect(state.phase).toBe("visible");
    expect(activeBackgroundConnectionToastNotice(state)).toEqual({
      kind: "reconnecting",
      hosts: [{ environmentId: macMini, label: "Mac mini" }],
    });

    // Transitioning to offline updates the toast in place.
    const offlineHosts = [
      host(localMac, "MacBook Pro", "online"),
      host(macMini, "Mac mini", "offline"),
    ];
    observed = updateObservedActiveHosts(observed, offlineHosts);
    const evalOffline = evaluateBackgroundConnectionHosts({
      hosts: offlineHosts,
      observedActiveIds: observed,
      dismissedHostIds: EMPTY_DISMISSED,
      activeThreadEnvironmentId: localMac,
      suppressedByRoute: false,
    });
    const offlineState = stepBackgroundConnectionToast(state, evalOffline, {
      nowMs: 5_000,
      deadlinePassed: false,
    });
    expect(offlineState.phase).toBe("visible");
    expect(activeBackgroundConnectionToastNotice(offlineState)).toEqual({
      kind: "offline",
      hosts: [{ environmentId: macMini, label: "Mac mini" }],
    });

    // Recovering closes the outage toast directly without claiming threads are already synced.
    const recoveredState = stepBackgroundConnectionToast(offlineState, evalOnline, {
      nowMs: 8_000,
      deadlinePassed: false,
    });
    expect(recoveredState).toEqual(INITIAL_BACKGROUND_CONNECTION_TOAST_STATE);
    expect(activeBackgroundConnectionToastNotice(recoveredState)).toBeNull();
  });

  it("yields immediately when focus enters the affected host and resumes when leaving", () => {
    const hosts = [
      host(localMac, "MacBook Pro", "online"),
      host(macMini, "Mac mini", "reconnecting"),
    ];
    const observed = updateObservedActiveHosts(new Set(), hosts);
    const evalBg = evaluateBackgroundConnectionHosts({
      hosts,
      observedActiveIds: observed,
      dismissedHostIds: EMPTY_DISMISSED,
      activeThreadEnvironmentId: localMac,
      suppressedByRoute: false,
    });
    let state = stepBackgroundConnectionToast(INITIAL_BACKGROUND_CONNECTION_TOAST_STATE, evalBg, {
      nowMs: 0,
      deadlinePassed: false,
      showDelayMs: 0,
    });
    expect(state.phase).toBe("visible");

    const evalFocused = evaluateBackgroundConnectionHosts({
      hosts,
      observedActiveIds: observed,
      dismissedHostIds: EMPTY_DISMISSED,
      activeThreadEnvironmentId: macMini,
      suppressedByRoute: false,
    });
    state = stepBackgroundConnectionToast(state, evalFocused, {
      nowMs: 3_000,
      deadlinePassed: false,
    });
    expect(state.phase).toBe("yielded");
    expect(activeBackgroundConnectionToastNotice(state)).toBeNull();

    state = stepBackgroundConnectionToast(state, evalBg, {
      nowMs: 4_000,
      deadlinePassed: false,
    });
    expect(state.phase).toBe("visible");
    expect(activeBackgroundConnectionToastNotice(state)).toEqual({
      kind: "reconnecting",
      hosts: [{ environmentId: macMini, label: "Mac mini" }],
    });
  });

  it("suppresses only dismissed hosts until they recover without silencing a second host that drops", () => {
    const allOnline = [
      host(localMac, "MacBook Pro", "online"),
      host(macMini, "Mac mini", "online"),
      host(studio, "Studio", "online"),
    ];
    let observed = updateObservedActiveHosts(new Set(), allOnline);
    let dismissed: ReadonlySet<EnvironmentId> = new Set();

    // Mac mini drops and user dismisses its toast.
    const miniReconnecting = [
      host(localMac, "MacBook Pro", "online"),
      host(macMini, "Mac mini", "reconnecting"),
      host(studio, "Studio", "online"),
    ];
    observed = updateObservedActiveHosts(observed, miniReconnecting);
    let state = stepBackgroundConnectionToast(
      INITIAL_BACKGROUND_CONNECTION_TOAST_STATE,
      evaluateBackgroundConnectionHosts({
        hosts: miniReconnecting,
        observedActiveIds: observed,
        dismissedHostIds: dismissed,
        activeThreadEnvironmentId: localMac,
        suppressedByRoute: false,
      }),
      { nowMs: 0, deadlinePassed: false, showDelayMs: 0 },
    );
    ({ state, dismissedHostIds: dismissed } = dismissBackgroundConnectionToast(state, dismissed));
    expect(state).toEqual(INITIAL_BACKGROUND_CONNECTION_TOAST_STATE);
    expect([...dismissed]).toEqual([macMini]);

    // Mac mini upgrading to offline stays dismissed.
    const miniOffline = [
      host(localMac, "MacBook Pro", "online"),
      host(macMini, "Mac mini", "offline"),
      host(studio, "Studio", "online"),
    ];
    dismissed = pruneDismissedHostIds(dismissed, miniOffline);
    expect(
      evaluateBackgroundConnectionHosts({
        hosts: miniOffline,
        observedActiveIds: observed,
        dismissedHostIds: dismissed,
        activeThreadEnvironmentId: localMac,
        suppressedByRoute: false,
      }).notice,
    ).toBeNull();

    // Even as Mac mini stays offline (or recovers at the exact moment Studio drops), Studio still notifies.
    const miniRecoversStudioDrops = [
      host(localMac, "MacBook Pro", "online"),
      host(macMini, "Mac mini", "online"),
      host(studio, "Studio", "reconnecting"),
    ];
    dismissed = pruneDismissedHostIds(dismissed, miniRecoversStudioDrops);
    expect([...dismissed]).toEqual([]);
    const studioEval = evaluateBackgroundConnectionHosts({
      hosts: miniRecoversStudioDrops,
      observedActiveIds: observed,
      dismissedHostIds: dismissed,
      activeThreadEnvironmentId: localMac,
      suppressedByRoute: false,
    });
    expect(studioEval.notice).toEqual({
      kind: "reconnecting",
      hosts: [{ environmentId: studio, label: "Studio" }],
    });

    // Mac mini is also re-armed after its recovery if it drops again later.
    const miniDropsAgain = [
      host(localMac, "MacBook Pro", "online"),
      host(macMini, "Mac mini", "reconnecting"),
      host(studio, "Studio", "online"),
    ];
    expect(
      evaluateBackgroundConnectionHosts({
        hosts: miniDropsAgain,
        observedActiveIds: observed,
        dismissedHostIds: dismissed,
        activeThreadEnvironmentId: localMac,
        suppressedByRoute: false,
      }).notice,
    ).toEqual({
      kind: "reconnecting",
      hosts: [{ environmentId: macMini, label: "Mac mini" }],
    });
  });

  it("suppresses connection management and onboarding routes", () => {
    expect(shouldSuppressBackgroundConnectionToastRoute("/welcome")).toBe(true);
    expect(shouldSuppressBackgroundConnectionToastRoute("/settings/access")).toBe(true);
    expect(shouldSuppressBackgroundConnectionToastRoute("/settings/connections")).toBe(true);
    expect(shouldSuppressBackgroundConnectionToastRoute("/")).toBe(false);
    expect(shouldSuppressBackgroundConnectionToastRoute("/env-1/thread-1")).toBe(false);
    expect(shouldSuppressBackgroundConnectionToastRoute("/settings/appearance")).toBe(false);
  });
});
