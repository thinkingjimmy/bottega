/**
 * [INPUT]: A source App/Base entry (with optional stable `tableId`), known mobile environments with direct connection/scope state, optional source `moved_out` notice, and origin/table/app lookup functions.
 * [OUTPUT]: Exact 3-state offline/moved-out resolution (`matched`, `table_fallback`, or `unconfirmed`) enforcing Connect non-traversal, no auto-reconnect, and no name-based guessing.
 * [POS]: Core mobile relocation engine used when resuming a stale open page or tapping a pinned shortcut after a project moves between computers.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import {
  BASE_TABLE_LIST_ROUTE,
  BOTTEGA_BASE_APP_ID,
  baseTableFromRoute,
  baseTableRoute,
  type AppSummary,
  type MovedOutProjectNotice,
  type ProjectDbTablesResult,
  type ProjectMoveOriginMapping,
} from "@t3tools/contracts/bottega";
import type { EnvironmentMachineKind } from "@t3tools/contracts/environment";

export interface MobileDirectEnvironment {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly enabled: boolean;
  readonly connected: boolean;
  readonly canRead: boolean;
  readonly supportsProjectMove: boolean;
  readonly machine?: EnvironmentMachineKind | undefined;
}

export interface MobileMovedTargetEntry {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly appId: string;
  readonly route?: string | undefined;
  readonly tableId?: string | undefined;
  readonly tableName?: string | undefined;
  readonly projectName?: string | undefined;
  readonly appName?: string | undefined;
}

export type MobileMovedTableSummary = Pick<
  ProjectDbTablesResult[number],
  "name" | "tableId" | "rowCount"
>;

export type MobileMovedTargetMatch = {
  readonly kind: "matched";
  readonly entryKind: "base_table" | "base_overview" | "app";
  readonly targetEnvironmentId: EnvironmentId;
  readonly targetEnvironmentLabel: string;
  readonly targetMachine: EnvironmentMachineKind;
  readonly targetProjectId: ProjectId;
  readonly sourceProjectTitle?: string | undefined;
  readonly targetProjectTitle: string;
  readonly sourceLabel: string;
  readonly appId: string;
  readonly route: string;
  readonly tableId?: string | undefined;
  readonly tableName?: string | undefined;
  readonly previousTableName?: string | undefined;
  readonly tableRowCount?: number | undefined;
  readonly appName?: string | undefined;
};

export type MobileMovedTargetTableFallbackReason =
  | "missing_table_id"
  | "table_deleted"
  | "table_lookup_failed"
  | "app_deleted";

export type MobileMovedTargetTableFallback = {
  readonly kind: "table_fallback";
  readonly reason: MobileMovedTargetTableFallbackReason;
  readonly targetEnvironmentId: EnvironmentId;
  readonly targetEnvironmentLabel: string;
  readonly targetMachine: EnvironmentMachineKind;
  readonly targetProjectId: ProjectId;
  readonly targetProjectTitle: string;
  readonly sourceLabel: string;
  readonly appId: typeof BOTTEGA_BASE_APP_ID;
  readonly route: typeof BASE_TABLE_LIST_ROUTE;
  readonly originalTableName?: string | undefined;
  readonly originalAppName?: string | undefined;
};

export type MobileMovedTargetUnconfirmedReason =
  | "no_origin_match"
  | "target_disconnected"
  | "target_unauthorized"
  | "target_unreachable";

export type MobileMovedTargetUnconfirmed = {
  readonly kind: "unconfirmed";
  readonly reason: MobileMovedTargetUnconfirmedReason;
  readonly sourceLabel: string;
  readonly sourceMachine: EnvironmentMachineKind;
  readonly projectTitle: string;
  readonly knownTargetEnvironmentId?: EnvironmentId | undefined;
  readonly knownTargetLabel?: string | undefined;
};

export type MobileMovedTargetResolution =
  | MobileMovedTargetMatch
  | MobileMovedTargetTableFallback
  | MobileMovedTargetUnconfirmed;

export interface ResolveMovedTargetDeps {
  readonly listOrigins: (
    environmentId: EnvironmentId,
  ) => Promise<ReadonlyArray<ProjectMoveOriginMapping>>;
  readonly listTables: (
    environmentId: EnvironmentId,
    projectId: ProjectId,
  ) => Promise<ReadonlyArray<MobileMovedTableSummary>>;
  readonly listApps?: (
    environmentId: EnvironmentId,
    projectId: ProjectId,
  ) => Promise<ReadonlyArray<Pick<AppSummary, "projectId" | "appId" | "name">>>;
  readonly resolveProjectTitle?: (
    environmentId: EnvironmentId,
    projectId: ProjectId,
  ) => string | undefined;
}

export function hasDirectOnlineReadAccess(env: MobileDirectEnvironment | undefined): boolean {
  return env !== undefined && env.enabled && env.connected && env.canRead;
}

export function selectOriginQueryEnvironments(
  environments: ReadonlyArray<MobileDirectEnvironment>,
  sourceEnvironmentId: EnvironmentId,
): ReadonlyArray<MobileDirectEnvironment> {
  return environments.filter(
    (env) =>
      env.environmentId !== sourceEnvironmentId &&
      hasDirectOnlineReadAccess(env) &&
      env.supportsProjectMove,
  );
}

/**
 * Decides whether mobile should probe directly connected online computers for a moved project.
 * Triggers whenever the source reports `moved_out` or is not connected.
 */
export function shouldProbeMovedTarget(input: {
  readonly sourceConnected: boolean;
  readonly sourceMovedOut: boolean;
  readonly sourceConnecting: boolean;
  readonly sourceEnabled: boolean;
  readonly hasLoadedApp: boolean;
  readonly hasOriginQueryCandidate: boolean;
}): {
  readonly shouldProbe: boolean;
  readonly allowUnconfirmedFallback: boolean;
} {
  if (input.sourceMovedOut) {
    return { shouldProbe: true, allowUnconfirmedFallback: true };
  }
  if (input.sourceConnected) {
    return { shouldProbe: false, allowUnconfirmedFallback: false };
  }
  if (!input.sourceEnabled) {
    return { shouldProbe: true, allowUnconfirmedFallback: true };
  }
  if (input.sourceConnecting && !input.hasOriginQueryCandidate) {
    return { shouldProbe: false, allowUnconfirmedFallback: false };
  }
  return {
    shouldProbe: input.hasOriginQueryCandidate || !input.hasLoadedApp || !input.sourceConnecting,
    allowUnconfirmedFallback: !input.sourceConnecting,
  };
}

/**
 * Requires the current `probeKey` before exposing an actionable `matched` or `table_fallback`
 * resolution so stale matches cannot remain clickable while permissions or connectivity revalidate.
 */
export function selectMovedTargetResolutionState(input: {
  readonly probeKey: string | null;
  readonly entryKey: string;
  readonly state: {
    readonly entryKey: string | null;
    readonly probeKey: string | null;
    readonly resolution: MobileMovedTargetResolution | null;
  };
  readonly allowUnconfirmedFallback: boolean;
}): {
  readonly checking: boolean;
  readonly resolution: MobileMovedTargetResolution | null;
} {
  if (input.probeKey === null) {
    return { checking: false, resolution: null };
  }
  const hasFreshResolution =
    input.state.entryKey === input.entryKey && input.state.probeKey === input.probeKey;
  const checking = !hasFreshResolution;
  if (hasFreshResolution) {
    const resolution =
      input.state.resolution?.kind === "unconfirmed" && !input.allowUnconfirmedFallback
        ? null
        : input.state.resolution;
    return { checking: false, resolution };
  }
  // Keep an existing unconfirmed screen mounted while "Check again" is re-probing.
  if (
    input.state.entryKey === input.entryKey &&
    input.state.resolution?.kind === "unconfirmed" &&
    input.allowUnconfirmedFallback
  ) {
    return { checking: true, resolution: input.state.resolution };
  }
  return { checking, resolution: null };
}

export interface MobileMovedTargetInteractionState {
  readonly probeKey: string | null;
  readonly matchKey: string | null;
  readonly openRequestSeq: number;
  readonly activeOpenRequestSeq: number | null;
  readonly confirmedFallback: MobileMovedTargetTableFallback | null;
}

export const EMPTY_MOVED_TARGET_INTERACTION_STATE: MobileMovedTargetInteractionState = {
  probeKey: null,
  matchKey: null,
  openRequestSeq: 0,
  activeOpenRequestSeq: null,
  confirmedFallback: null,
};

export function movedTargetMatchKey(resolution: MobileMovedTargetResolution | null): string | null {
  if (resolution?.kind !== "matched") return null;
  return `${resolution.targetEnvironmentId}:${resolution.targetProjectId}:${resolution.appId}:${resolution.tableId ?? ""}:${resolution.route}`;
}

/**
 * Invalidates in-flight Open requests whenever the active probe or matched target changes, and
 * clears any previously confirmed pre-open fallback on probe change so reconnecting with a
 * restored `probeKey` never revives stale pending state or stale fallbacks.
 */
export function syncMovedTargetInteractionState(
  state: MobileMovedTargetInteractionState,
  input: {
    readonly probeKey: string | null;
    readonly matchKey: string | null;
  },
): MobileMovedTargetInteractionState {
  if (state.probeKey === input.probeKey && state.matchKey === input.matchKey) {
    return state;
  }
  const probeChanged = state.probeKey !== input.probeKey;
  return {
    probeKey: input.probeKey,
    matchKey: input.matchKey,
    openRequestSeq: state.openRequestSeq + 1,
    activeOpenRequestSeq: null,
    confirmedFallback: probeChanged ? null : state.confirmedFallback,
  };
}

export function beginMovedTargetOpen(state: MobileMovedTargetInteractionState): {
  readonly state: MobileMovedTargetInteractionState;
  readonly requestSeq: number;
} {
  const requestSeq = state.openRequestSeq + 1;
  return {
    requestSeq,
    state: {
      ...state,
      openRequestSeq: requestSeq,
      activeOpenRequestSeq: requestSeq,
    },
  };
}

export function finishMovedTargetOpen(
  state: MobileMovedTargetInteractionState,
  requestSeq: number,
  confirmedFallback?: MobileMovedTargetTableFallback | null,
): {
  readonly state: MobileMovedTargetInteractionState;
  readonly stale: boolean;
} {
  if (state.openRequestSeq !== requestSeq) {
    return {
      stale: true,
      state:
        state.activeOpenRequestSeq === requestSeq
          ? { ...state, activeOpenRequestSeq: null }
          : state,
    };
  }
  return {
    stale: false,
    state: {
      ...state,
      activeOpenRequestSeq: null,
      ...(confirmedFallback !== undefined ? { confirmedFallback } : {}),
    },
  };
}

export function selectActiveMovedTargetFallback(input: {
  readonly checking: boolean;
  readonly resolution: MobileMovedTargetResolution | null;
  readonly interaction: MobileMovedTargetInteractionState;
}): MobileMovedTargetTableFallback | null {
  if (input.resolution?.kind === "table_fallback") {
    return input.resolution;
  }
  if (!input.checking && input.resolution?.kind === "matched") {
    return input.interaction.confirmedFallback;
  }
  return null;
}

function unconfirmedReasonForTarget(
  targetEnv: MobileDirectEnvironment | undefined,
): MobileMovedTargetUnconfirmedReason {
  if (targetEnv === undefined) return "target_disconnected";
  if (!targetEnv.enabled) return "target_disconnected";
  if (targetEnv.connected && !targetEnv.canRead) return "target_unauthorized";
  return "target_unreachable";
}

function pickLatestOriginMatch(
  matches: ReadonlyArray<{
    readonly env: MobileDirectEnvironment;
    readonly origin: ProjectMoveOriginMapping;
  }>,
): {
  readonly env: MobileDirectEnvironment;
  readonly origin: ProjectMoveOriginMapping;
} | null {
  if (matches.length === 0) return null;
  const sorted = [...matches].sort((left, right) => {
    const movedCmp = right.origin.movedAt.localeCompare(left.origin.movedAt);
    if (movedCmp !== 0) return movedCmp;
    return left.env.environmentId.localeCompare(right.env.environmentId);
  });
  return sorted[0] ?? null;
}

/**
 * Resolves where a moved project and its Base table or custom App now live, without ever
 * traversing through another host, auto-reconnecting a disabled computer, or guessing by name.
 */
export async function resolveMovedTarget(
  input: {
    readonly entry: MobileMovedTargetEntry;
    readonly environments: ReadonlyArray<MobileDirectEnvironment>;
    readonly knownMovedOutNotice?: MovedOutProjectNotice | null | undefined;
    readonly fallbackSourceLabel?: string | undefined;
  },
  deps: ResolveMovedTargetDeps,
): Promise<MobileMovedTargetResolution> {
  const { entry, environments, knownMovedOutNotice } = input;
  const envById = new Map(environments.map((env) => [env.environmentId, env] as const));
  const sourceEnv = envById.get(entry.environmentId);
  const sourceLabel =
    sourceEnv?.label.trim() || input.fallbackSourceLabel?.trim() || String(entry.environmentId);
  const sourceMachine: EnvironmentMachineKind = sourceEnv?.machine ?? "laptop";
  const fallbackProjectTitle =
    entry.projectName?.trim() ||
    knownMovedOutNotice?.workspaceRoot.split(/[/\\]/).filter(Boolean).at(-1) ||
    "";

  let targetEnv: MobileDirectEnvironment | undefined;
  let targetProjectId: ProjectId | undefined;
  let resolvedSourceLabel = sourceLabel;

  // Path 1: Source environment directly reported `moved_out`.
  // Still enforce Connect non-traversal: the phone must hold direct online read access to target.
  if (knownMovedOutNotice) {
    const candidateTarget = envById.get(knownMovedOutNotice.targetEnvironmentId);
    if (!hasDirectOnlineReadAccess(candidateTarget)) {
      return {
        kind: "unconfirmed",
        reason: unconfirmedReasonForTarget(candidateTarget),
        sourceLabel,
        sourceMachine,
        projectTitle: fallbackProjectTitle,
        knownTargetEnvironmentId: knownMovedOutNotice.targetEnvironmentId,
        knownTargetLabel: knownMovedOutNotice.targetLabel,
      };
    }
    targetEnv = candidateTarget;
    targetProjectId = knownMovedOutNotice.targetProjectId;
  } else {
    // Path 2: Source environment is offline/unreachable.
    // Query ONLY directly accessible, online environments that advertise `capabilities.projectMove`.
    const candidates = selectOriginQueryEnvironments(environments, entry.environmentId);
    const originMatches: Array<{
      readonly env: MobileDirectEnvironment;
      readonly origin: ProjectMoveOriginMapping;
    }> = [];

    const results = await Promise.all(
      candidates.map(async (env) => {
        try {
          const origins = await deps.listOrigins(env.environmentId);
          return { env, origins };
        } catch {
          return { env, origins: [] as ReadonlyArray<ProjectMoveOriginMapping> };
        }
      }),
    );

    for (const { env, origins } of results) {
      for (const origin of origins) {
        if (
          origin.sourceEnvironmentId === entry.environmentId &&
          origin.sourceProjectId === entry.projectId
        ) {
          originMatches.push({ env, origin });
        }
      }
    }

    const best = pickLatestOriginMatch(originMatches);
    if (!best) {
      return {
        kind: "unconfirmed",
        reason: "no_origin_match",
        sourceLabel,
        sourceMachine,
        projectTitle: fallbackProjectTitle,
      };
    }

    targetEnv = best.env;
    targetProjectId = best.origin.projectId;
    resolvedSourceLabel = best.origin.sourceLabel.trim() || sourceLabel;
  }

  if (!targetEnv || !targetProjectId) {
    return {
      kind: "unconfirmed",
      reason: "no_origin_match",
      sourceLabel,
      sourceMachine,
      projectTitle: fallbackProjectTitle,
    };
  }

  const targetMachine: EnvironmentMachineKind = targetEnv.machine ?? "desktop";
  const sourceProjectTitle = fallbackProjectTitle || undefined;
  const targetProjectTitle =
    deps.resolveProjectTitle?.(targetEnv.environmentId, targetProjectId)?.trim() ||
    fallbackProjectTitle ||
    String(targetProjectId);

  const isBase = entry.appId === BOTTEGA_BASE_APP_ID;
  const requestedTableName =
    entry.tableName?.trim() || (entry.route ? baseTableFromRoute(entry.route) : undefined);
  const savedTableId = entry.tableId?.trim() || undefined;

  if (isBase) {
    const isTableEntry = requestedTableName !== undefined || savedTableId !== undefined;
    if (!isTableEntry) {
      return {
        kind: "matched",
        entryKind: "base_overview",
        targetEnvironmentId: targetEnv.environmentId,
        targetEnvironmentLabel: targetEnv.label,
        targetMachine,
        targetProjectId,
        ...(sourceProjectTitle ? { sourceProjectTitle } : {}),
        targetProjectTitle,
        sourceLabel: resolvedSourceLabel,
        appId: BOTTEGA_BASE_APP_ID,
        route: "",
      };
    }

    // Legacy shortcut or route missing `tableId`: never guess by table name; fall back to TableList.
    if (savedTableId === undefined) {
      return {
        kind: "table_fallback",
        reason: "missing_table_id",
        targetEnvironmentId: targetEnv.environmentId,
        targetEnvironmentLabel: targetEnv.label,
        targetMachine,
        targetProjectId,
        targetProjectTitle,
        sourceLabel: resolvedSourceLabel,
        appId: BOTTEGA_BASE_APP_ID,
        route: BASE_TABLE_LIST_ROUTE,
        ...(requestedTableName ? { originalTableName: requestedTableName } : {}),
      };
    }

    let targetTables: ReadonlyArray<MobileMovedTableSummary>;
    try {
      targetTables = await deps.listTables(targetEnv.environmentId, targetProjectId);
    } catch {
      return {
        kind: "table_fallback",
        reason: "table_lookup_failed",
        targetEnvironmentId: targetEnv.environmentId,
        targetEnvironmentLabel: targetEnv.label,
        targetMachine,
        targetProjectId,
        targetProjectTitle,
        sourceLabel: resolvedSourceLabel,
        appId: BOTTEGA_BASE_APP_ID,
        route: BASE_TABLE_LIST_ROUTE,
        ...(requestedTableName ? { originalTableName: requestedTableName } : {}),
      };
    }

    // Match STRICTLY by durable `tableId`, never by table name (even if a same-named table exists).
    const matchedTable = targetTables.find((table) => table.tableId?.trim() === savedTableId);
    if (!matchedTable) {
      return {
        kind: "table_fallback",
        reason: "table_deleted",
        targetEnvironmentId: targetEnv.environmentId,
        targetEnvironmentLabel: targetEnv.label,
        targetMachine,
        targetProjectId,
        targetProjectTitle,
        sourceLabel: resolvedSourceLabel,
        appId: BOTTEGA_BASE_APP_ID,
        route: BASE_TABLE_LIST_ROUTE,
        ...(requestedTableName ? { originalTableName: requestedTableName } : {}),
      };
    }

    const renamed = requestedTableName !== undefined && matchedTable.name !== requestedTableName;
    return {
      kind: "matched",
      entryKind: "base_table",
      targetEnvironmentId: targetEnv.environmentId,
      targetEnvironmentLabel: targetEnv.label,
      targetMachine,
      targetProjectId,
      ...(sourceProjectTitle ? { sourceProjectTitle } : {}),
      targetProjectTitle,
      sourceLabel: resolvedSourceLabel,
      appId: BOTTEGA_BASE_APP_ID,
      route: baseTableRoute(matchedTable.name),
      tableId: savedTableId,
      tableName: matchedTable.name,
      ...(renamed ? { previousTableName: requestedTableName } : {}),
      ...(typeof matchedTable.rowCount === "number"
        ? { tableRowCount: matchedTable.rowCount }
        : {}),
    };
  }

  // Custom project App: verify `appId` matches on the target project when app listing is supplied.
  if (deps.listApps) {
    let targetApps: ReadonlyArray<Pick<AppSummary, "projectId" | "appId" | "name">>;
    try {
      targetApps = await deps.listApps(targetEnv.environmentId, targetProjectId);
    } catch {
      return {
        kind: "unconfirmed",
        reason: "target_unreachable",
        sourceLabel: resolvedSourceLabel,
        sourceMachine,
        projectTitle: targetProjectTitle,
        knownTargetEnvironmentId: targetEnv.environmentId,
        knownTargetLabel: targetEnv.label,
      };
    }
    const matchedApp = targetApps.find(
      (app) => app.projectId === targetProjectId && app.appId === entry.appId,
    );
    if (!matchedApp) {
      return {
        kind: "table_fallback",
        reason: "app_deleted",
        targetEnvironmentId: targetEnv.environmentId,
        targetEnvironmentLabel: targetEnv.label,
        targetMachine,
        targetProjectId,
        targetProjectTitle,
        sourceLabel: resolvedSourceLabel,
        appId: BOTTEGA_BASE_APP_ID,
        route: BASE_TABLE_LIST_ROUTE,
        ...(entry.appName?.trim() ? { originalAppName: entry.appName.trim() } : {}),
      };
    }
    return {
      kind: "matched",
      entryKind: "app",
      targetEnvironmentId: targetEnv.environmentId,
      targetEnvironmentLabel: targetEnv.label,
      targetMachine,
      targetProjectId,
      ...(sourceProjectTitle ? { sourceProjectTitle } : {}),
      targetProjectTitle,
      sourceLabel: resolvedSourceLabel,
      appId: matchedApp.appId,
      appName: matchedApp.name,
      route: entry.route ?? "",
    };
  }

  return {
    kind: "matched",
    entryKind: "app",
    targetEnvironmentId: targetEnv.environmentId,
    targetEnvironmentLabel: targetEnv.label,
    targetMachine,
    targetProjectId,
    ...(sourceProjectTitle ? { sourceProjectTitle } : {}),
    targetProjectTitle,
    sourceLabel: resolvedSourceLabel,
    appId: entry.appId,
    ...(entry.appName?.trim() ? { appName: entry.appName.trim() } : {}),
    route: entry.route ?? "",
  };
}

/**
 * Re-verifies direct target access and resolves the current Base table name by `tableId` (or
 * custom App existence) immediately before opening so renames or deletions after the initial
 * probe never open the wrong table.
 */
export async function revalidateMatchedTargetForOpen(
  input: {
    readonly match: MobileMovedTargetMatch;
    readonly environments: ReadonlyArray<MobileDirectEnvironment>;
    readonly sourceEnvironmentId: EnvironmentId;
  },
  deps: Pick<ResolveMovedTargetDeps, "listTables" | "listApps">,
): Promise<MobileMovedTargetResolution> {
  const { match, environments, sourceEnvironmentId } = input;
  const envById = new Map(environments.map((env) => [env.environmentId, env] as const));
  const sourceEnv = envById.get(sourceEnvironmentId);
  const sourceMachine: EnvironmentMachineKind = sourceEnv?.machine ?? "laptop";
  const targetEnv = envById.get(match.targetEnvironmentId);

  if (!hasDirectOnlineReadAccess(targetEnv)) {
    return {
      kind: "unconfirmed",
      reason: unconfirmedReasonForTarget(targetEnv),
      sourceLabel: match.sourceLabel,
      sourceMachine,
      projectTitle: match.sourceProjectTitle ?? match.targetProjectTitle,
      knownTargetEnvironmentId: match.targetEnvironmentId,
      knownTargetLabel: match.targetEnvironmentLabel,
    };
  }

  if (match.entryKind === "base_table") {
    const savedTableId = match.tableId?.trim() || undefined;
    const originalTableName = match.previousTableName ?? match.tableName;
    if (!savedTableId) {
      return {
        kind: "table_fallback",
        reason: "missing_table_id",
        targetEnvironmentId: match.targetEnvironmentId,
        targetEnvironmentLabel: match.targetEnvironmentLabel,
        targetMachine: match.targetMachine,
        targetProjectId: match.targetProjectId,
        targetProjectTitle: match.targetProjectTitle,
        sourceLabel: match.sourceLabel,
        appId: BOTTEGA_BASE_APP_ID,
        route: BASE_TABLE_LIST_ROUTE,
        ...(originalTableName ? { originalTableName } : {}),
      };
    }

    let targetTables: ReadonlyArray<MobileMovedTableSummary>;
    try {
      targetTables = await deps.listTables(match.targetEnvironmentId, match.targetProjectId);
    } catch {
      return {
        kind: "table_fallback",
        reason: "table_lookup_failed",
        targetEnvironmentId: match.targetEnvironmentId,
        targetEnvironmentLabel: match.targetEnvironmentLabel,
        targetMachine: match.targetMachine,
        targetProjectId: match.targetProjectId,
        targetProjectTitle: match.targetProjectTitle,
        sourceLabel: match.sourceLabel,
        appId: BOTTEGA_BASE_APP_ID,
        route: BASE_TABLE_LIST_ROUTE,
        ...(originalTableName ? { originalTableName } : {}),
      };
    }

    const matchedTable = targetTables.find((table) => table.tableId?.trim() === savedTableId);
    if (!matchedTable) {
      return {
        kind: "table_fallback",
        reason: "table_deleted",
        targetEnvironmentId: match.targetEnvironmentId,
        targetEnvironmentLabel: match.targetEnvironmentLabel,
        targetMachine: match.targetMachine,
        targetProjectId: match.targetProjectId,
        targetProjectTitle: match.targetProjectTitle,
        sourceLabel: match.sourceLabel,
        appId: BOTTEGA_BASE_APP_ID,
        route: BASE_TABLE_LIST_ROUTE,
        ...(originalTableName ? { originalTableName } : {}),
      };
    }

    return {
      ...match,
      route: baseTableRoute(matchedTable.name),
      tableId: savedTableId,
      tableName: matchedTable.name,
      ...(typeof matchedTable.rowCount === "number"
        ? { tableRowCount: matchedTable.rowCount }
        : {}),
    };
  }

  if (match.entryKind === "app" && deps.listApps) {
    let targetApps: ReadonlyArray<Pick<AppSummary, "projectId" | "appId" | "name">>;
    try {
      targetApps = await deps.listApps(match.targetEnvironmentId, match.targetProjectId);
    } catch {
      return {
        kind: "unconfirmed",
        reason: "target_unreachable",
        sourceLabel: match.sourceLabel,
        sourceMachine,
        projectTitle: match.sourceProjectTitle ?? match.targetProjectTitle,
        knownTargetEnvironmentId: match.targetEnvironmentId,
        knownTargetLabel: match.targetEnvironmentLabel,
      };
    }
    const matchedApp = targetApps.find(
      (app) => app.projectId === match.targetProjectId && app.appId === match.appId,
    );
    if (!matchedApp) {
      return {
        kind: "table_fallback",
        reason: "app_deleted",
        targetEnvironmentId: match.targetEnvironmentId,
        targetEnvironmentLabel: match.targetEnvironmentLabel,
        targetMachine: match.targetMachine,
        targetProjectId: match.targetProjectId,
        targetProjectTitle: match.targetProjectTitle,
        sourceLabel: match.sourceLabel,
        appId: BOTTEGA_BASE_APP_ID,
        route: BASE_TABLE_LIST_ROUTE,
        ...(match.appName ? { originalAppName: match.appName } : {}),
      };
    }
    return {
      ...match,
      appName: matchedApp.name,
    };
  }

  return match;
}
