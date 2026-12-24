/**
 * [INPUT]: An open App/Base route target (with optional stable `tableId`), live move notices, direct environment presentations, scopes, and foreground returns.
 * [OUTPUT]: Reactive hook running `resolveMovedTarget` on source offline or `moved_out` states with cancellation guards and manual recheck support.
 * [POS]: Bridges `resolveMovedTarget` to `AppRouteScreen` while enforcing Connect non-traversal and zero auto-reconnect.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { AuthOrchestrationReadScope } from "@t3tools/contracts/auth";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { resolveEnvironmentMachineKind } from "@t3tools/contracts/server";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import { appAtomRegistry } from "../../../state/atom-registry";
import { useEnvironments } from "../../../state/environments";
import { environmentProjects } from "../../../state/projects";
import { useEnvironmentsWithScope } from "../../../state/session";
import { foregroundReturnsAtom } from "../../../state/threads";
import { mobileApps } from "../mobileApps";
import { mobileProjectMoveListApps, mobileProjectMoveListOrigins } from "./mobileProjectMoveRpc";
import { useMobileProjectMovedOutNotice } from "./mobileProjectMoveStore";
import {
  EMPTY_MOVED_TARGET_INTERACTION_STATE,
  beginMovedTargetOpen,
  finishMovedTargetOpen,
  movedTargetMatchKey,
  resolveMovedTarget,
  revalidateMatchedTargetForOpen,
  selectActiveMovedTargetFallback,
  selectMovedTargetResolutionState,
  selectOriginQueryEnvironments,
  shouldProbeMovedTarget,
  syncMovedTargetInteractionState,
  type MobileDirectEnvironment,
  type MobileMovedTargetMatch,
  type MobileMovedTargetResolution,
  type MobileMovedTargetTableFallback,
} from "./resolveMovedTarget";

async function listTargetTables(environmentId: EnvironmentId, projectId: ProjectId) {
  const result = await runAtomCommand(
    appAtomRegistry,
    mobileApps.bridgeRpc.tables,
    { environmentId, input: { projectId } },
    { reportFailure: false, reportDefect: false },
  );
  if (result._tag !== "Success") {
    throw new Error("Could not load target tables");
  }
  return result.value;
}

async function listTargetApps(environmentId: EnvironmentId, projectId: ProjectId) {
  const result = await runAtomCommand(
    appAtomRegistry,
    mobileProjectMoveListApps,
    { environmentId, input: {} },
    { reportFailure: false, reportDefect: false },
  );
  if (result._tag !== "Success") {
    throw new Error("Could not load target apps");
  }
  return result.value.filter((app) => app.projectId === projectId);
}

export function useMobileMovedTargetResolution(input: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly appId: string;
  readonly route?: string | undefined;
  readonly tableId?: string | undefined;
  readonly tableName?: string | undefined;
  readonly projectName?: string | undefined;
  readonly appName?: string | undefined;
  readonly fallbackSourceLabel?: string | undefined;
  readonly hasLoadedApp: boolean;
  readonly enabled?: boolean | undefined;
}) {
  const enabled = input.enabled !== false;
  const { environments } = useEnvironments();
  const readableEnvironmentIds = useEnvironmentsWithScope(environments, AuthOrchestrationReadScope);
  const foregroundReturns = useAtomValue(foregroundReturnsAtom);
  const knownMovedOutNotice = useMobileProjectMovedOutNotice(input.environmentId, input.projectId);

  const [recheckSeq, setRecheckSeq] = useState(0);
  const [state, setState] = useState<{
    readonly entryKey: string | null;
    readonly probeKey: string | null;
    readonly resolution: MobileMovedTargetResolution | null;
  }>({ entryKey: null, probeKey: null, resolution: null });

  const directEnvironments: readonly MobileDirectEnvironment[] = environments.map((env) => ({
    environmentId: env.environmentId,
    label: env.label,
    enabled: env.entry.enabled,
    connected: env.connection.phase === "connected",
    canRead: readableEnvironmentIds.has(env.environmentId),
    supportsProjectMove: env.serverConfig?.environment.capabilities.projectMove === true,
    machine: resolveEnvironmentMachineKind(env.serverConfig),
  }));

  const sourceEnv = environments.find((env) => env.environmentId === input.environmentId);
  const sourceConnected = sourceEnv?.connection.phase === "connected";
  const sourceConnecting = sourceEnv?.connection.phase === "connecting";
  const sourceEnabled = sourceEnv ? sourceEnv.entry.enabled : false;
  const originCandidates = selectOriginQueryEnvironments(directEnvironments, input.environmentId);

  const decision = enabled
    ? shouldProbeMovedTarget({
        sourceConnected,
        sourceMovedOut: knownMovedOutNotice !== null,
        sourceConnecting,
        sourceEnabled,
        hasLoadedApp: input.hasLoadedApp,
        hasOriginQueryCandidate: originCandidates.length > 0,
      })
    : { shouldProbe: false, allowUnconfirmedFallback: false };

  const envSignature = directEnvironments
    .map(
      (env) =>
        `${env.environmentId}:${env.enabled ? 1 : 0}:${env.connected ? 1 : 0}:${env.canRead ? 1 : 0}:${env.supportsProjectMove ? 1 : 0}`,
    )
    .join("|");

  const entryKey = JSON.stringify([
    input.environmentId,
    input.projectId,
    input.appId,
    input.route ?? "",
    input.tableId ?? "",
  ]);

  const probeKey = decision.shouldProbe
    ? JSON.stringify([
        entryKey,
        knownMovedOutNotice?.moveId ?? "",
        envSignature,
        foregroundReturns,
        recheckSeq,
      ])
    : null;

  const readResolveSnapshot = useEffectEvent(() => ({
    entry: {
      environmentId: input.environmentId,
      projectId: input.projectId,
      appId: input.appId,
      route: input.route,
      tableId: input.tableId,
      tableName: input.tableName,
      projectName: input.projectName,
      appName: input.appName,
    },
    directEnvironments,
    knownMovedOutNotice,
    fallbackSourceLabel: input.fallbackSourceLabel,
  }));

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- probes directly connected online hosts for moved-project origins when source is offline or moved_out
  useEffect(() => {
    if (probeKey === null) return;
    let cancelled = false;
    const snapshot = readResolveSnapshot();
    void resolveMovedTarget(
      {
        entry: snapshot.entry,
        environments: snapshot.directEnvironments,
        knownMovedOutNotice: snapshot.knownMovedOutNotice,
        fallbackSourceLabel: snapshot.fallbackSourceLabel,
      },
      {
        listOrigins: async (environmentId) => {
          const result = await runAtomCommand(
            appAtomRegistry,
            mobileProjectMoveListOrigins,
            { environmentId, input: {} },
            { reportFailure: false, reportDefect: false },
          );
          return result._tag === "Success" ? result.value.origins : [];
        },
        listTables: listTargetTables,
        listApps: listTargetApps,
        resolveProjectTitle: (environmentId, projectId) =>
          appAtomRegistry.get(
            environmentProjects.projectAtom(scopeProjectRef(environmentId, projectId)),
          )?.title,
      },
    ).then((resolution) => {
      if (cancelled) return;
      setState({ entryKey, probeKey, resolution });
    });

    return () => {
      cancelled = true;
    };
  }, [entryKey, probeKey]);

  const recheck = () => {
    setRecheckSeq((seq) => seq + 1);
  };

  const confirmMatchedTarget = (match: MobileMovedTargetMatch) =>
    revalidateMatchedTargetForOpen(
      {
        match,
        environments: directEnvironments,
        sourceEnvironmentId: input.environmentId,
      },
      {
        listTables: listTargetTables,
        listApps: listTargetApps,
      },
    );

  const visible = selectMovedTargetResolutionState({
    probeKey,
    entryKey,
    state,
    allowUnconfirmedFallback: decision.allowUnconfirmedFallback,
  });

  const matchKey = movedTargetMatchKey(visible.resolution);
  const [interaction, setInteraction] = useState(EMPTY_MOVED_TARGET_INTERACTION_STATE);
  const syncedInteraction = syncMovedTargetInteractionState(interaction, { probeKey, matchKey });
  if (syncedInteraction !== interaction) {
    setInteraction(syncedInteraction);
  }
  const interactionRef = useRef(syncedInteraction);
  const mountedRef = useRef(true);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps imperative Open confirmation lifecycle synced with the latest probe and match state
  useEffect(() => {
    interactionRef.current = syncedInteraction;
  }, [syncedInteraction]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tracks mount lifetime so in-flight pre-open table revalidation never updates state after unmount
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      interactionRef.current = {
        ...interactionRef.current,
        openRequestSeq: interactionRef.current.openRequestSeq + 1,
        activeOpenRequestSeq: null,
      };
    };
  }, []);

  const openMatchedTarget = async (options?: {
    readonly retainConfirmedFallback?: boolean | undefined;
  }): Promise<MobileMovedTargetMatch | MobileMovedTargetTableFallback | null> => {
    const current = syncMovedTargetInteractionState(interactionRef.current, {
      probeKey,
      matchKey,
    });
    if (
      visible.checking ||
      current.activeOpenRequestSeq !== null ||
      visible.resolution?.kind !== "matched" ||
      matchKey === null ||
      probeKey === null
    ) {
      return null;
    }
    const match = visible.resolution;
    const begun = beginMovedTargetOpen(current);
    interactionRef.current = begun.state;
    setInteraction(begun.state);

    const confirmed = await confirmMatchedTarget(match).finally(() => {
      if (!mountedRef.current) return;
      if (interactionRef.current.activeOpenRequestSeq === begun.requestSeq) {
        const cleared = { ...interactionRef.current, activeOpenRequestSeq: null };
        interactionRef.current = cleared;
        setInteraction(cleared);
      }
    });
    if (!mountedRef.current) return null;

    const finished = finishMovedTargetOpen(
      interactionRef.current,
      begun.requestSeq,
      confirmed.kind === "table_fallback" && options?.retainConfirmedFallback
        ? confirmed
        : undefined,
    );
    interactionRef.current = finished.state;
    setInteraction(finished.state);
    if (finished.stale) return null;

    if (confirmed.kind === "unconfirmed") {
      recheck();
      return null;
    }
    return confirmed;
  };

  return {
    checking: visible.checking,
    resolution: visible.resolution,
    opening: syncedInteraction.activeOpenRequestSeq !== null,
    activeFallback: selectActiveMovedTargetFallback({
      checking: visible.checking,
      resolution: visible.resolution,
      interaction: syncedInteraction,
    }),
    recheck,
    openMatchedTarget,
  } as const;
}
