/**
 * [INPUT]: Live environment presentations, Connect same-account scope, peer links, project move RPC atoms, and optional in-process test override context.
 * [OUTPUT]: Static React hooks (useProjectMoveTargets, useProjectMoveEnvironmentsState, useProjectMoveStreamState, useProjectMoveOrigins, useProjectMoveCanOperate, useProjectMoveCommands) and ProjectMoveTestContext.
 * [POS]: Single dependency-injection seam enabling zero-mock browser tests of real project move controllers and stream subscriptions while remaining fully React Compiler compatible.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { AuthOrchestrationOperateScope, AuthOrchestrationReadScope } from "@t3tools/contracts/auth";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ProjectMoveOriginMapping } from "@t3tools/contracts/bottega";
import type * as AsyncResult from "effect/reactivity/AsyncResult";
import { createContext, useContext, useSyncExternalStore } from "react";

import { bridgeRpc } from "~/bottega/apps/appRpc";
import { useConnectSameAccountScope } from "~/bottega/connect/ThreadHandoffConnectLink";
import {
  useConnectedEnvironmentIds,
  useEnvironments,
  usePrimaryEnvironmentId,
  useRetainedRelayEnvironments,
  type EnvironmentPresentation,
} from "~/state/environments";
import { peerLinkEnvironment } from "~/state/peerLinks";
import { useEnvironmentQuery } from "~/state/query";
import { useEnvironmentsWithScope } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";

import {
  resolveProjectMoveTargets,
  type ProjectMoveTargetCandidate,
  type ReducedEnvironmentProjectMoveState,
} from "./projectMove.logic";
import {
  projectMoveAcceptProposal,
  projectMoveCancel,
  projectMoveDeclineProposal,
  projectMoveExportReadOnlyArchive,
  projectMoveListOrigins,
  projectMovePreflight,
  projectMoveRecheck,
  projectMoveStart,
  projectMoveSubscribe,
} from "./projectMoveRpc";

export interface ProjectMoveEnvironmentSummary {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly connection: Pick<EnvironmentPresentation["connection"], "phase">;
  readonly serverConfig: EnvironmentPresentation["serverConfig"];
}

export interface ProjectMoveEnvironmentsState {
  readonly environments: ReadonlyArray<ProjectMoveEnvironmentSummary>;
  readonly primaryEnvironmentId: EnvironmentId | null;
  readonly connectedEnvironmentIds: ReadonlyArray<EnvironmentId>;
  readonly readableEnvironmentIds: ReadonlySet<EnvironmentId>;
}

function useProductionCommands() {
  const preflight = useAtomCommand(projectMovePreflight, { reportFailure: false });
  const start = useAtomCommand(projectMoveStart, { reportFailure: false });
  const cancel = useAtomCommand(projectMoveCancel, { reportFailure: false });
  const recheck = useAtomCommand(projectMoveRecheck, { reportFailure: false });
  const exportArchive = useAtomCommand(projectMoveExportReadOnlyArchive, { reportFailure: false });
  const acceptProposal = useAtomCommand(projectMoveAcceptProposal, { reportFailure: false });
  const declineProposal = useAtomCommand(projectMoveDeclineProposal, { reportFailure: false });
  const listTables = useAtomCommand(bridgeRpc.tables, { reportFailure: false });
  return {
    preflight,
    start,
    cancel,
    recheck,
    exportArchive,
    acceptProposal,
    declineProposal,
    listTables,
  };
}

export type ProjectMoveCommands = ReturnType<typeof useProductionCommands>;

export interface ProjectMoveTestSnapshot {
  readonly getTargets: (
    sourceEnvironmentId: EnvironmentId,
  ) => ReadonlyArray<ProjectMoveTargetCandidate>;
  readonly getEnvironmentsState: () => ProjectMoveEnvironmentsState;
  readonly getStreamState: (
    environmentId: EnvironmentId,
  ) => AsyncResult.AsyncResult<ReducedEnvironmentProjectMoveState, unknown>;
  readonly getOrigins: (
    environmentId: EnvironmentId | null,
  ) => ReadonlyArray<ProjectMoveOriginMapping> | undefined;
  readonly canOperate: (environmentId: EnvironmentId | null) => boolean;
  readonly commands: ProjectMoveCommands;
}

export interface ProjectMoveTestWorld {
  readonly subscribe: (listener: () => void) => () => void;
  readonly getSnapshot: () => ProjectMoveTestSnapshot;
}

const noopSubscribe = () => () => {};
const nullSnapshot = (): ProjectMoveTestSnapshot | null => null;

export const ProjectMoveTestContext = createContext<ProjectMoveTestWorld | null>(null);

function useTestWorld(): ProjectMoveTestSnapshot | null {
  const world = useContext(ProjectMoveTestContext);
  return useSyncExternalStore(
    world ? world.subscribe : noopSubscribe,
    world ? world.getSnapshot : nullSnapshot,
  );
}

export function useProjectMoveTargets(
  sourceEnvironmentId: EnvironmentId,
): ReadonlyArray<ProjectMoveTargetCandidate> {
  const world = useTestWorld();
  const { environments } = useEnvironments();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const writableEnvironmentIds = useEnvironmentsWithScope(
    environments,
    AuthOrchestrationOperateScope,
  );
  const connectScope = useConnectSameAccountScope();
  const retainedRelayEnvs = useRetainedRelayEnvironments();
  const sourcePeerLinks = useEnvironmentQuery(
    world ? null : peerLinkEnvironment.list({ environmentId: sourceEnvironmentId, input: {} }),
  );

  if (world) {
    return world.getTargets(sourceEnvironmentId);
  }

  const sameAccountEnvironmentIds = new Set<EnvironmentId>();
  if (connectScope.primarySameAccountId != null) {
    sameAccountEnvironmentIds.add(connectScope.primarySameAccountId);
  }
  for (const id of connectScope.connect.keys()) {
    sameAccountEnvironmentIds.add(EnvironmentId.make(id));
  }

  const discoveredConnectMachines = [...retainedRelayEnvs.values()].map((env) => ({
    environmentId: env.environment.environmentId,
    label: env.environment.label,
    online: env.availability === "online",
  }));

  return resolveProjectMoveTargets({
    sourceEnvironmentId,
    primaryEnvironmentId,
    environments,
    writableEnvironmentIds,
    sameAccountEnvironmentIds,
    discoveredConnectMachines,
    sourcePeerLinks: sourcePeerLinks.data?.links,
  });
}

export function useProjectMoveEnvironmentsState(): ProjectMoveEnvironmentsState {
  const world = useTestWorld();
  const { environments } = useEnvironments();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const connectedEnvironmentIds = useConnectedEnvironmentIds();
  const readableEnvironmentIds = useEnvironmentsWithScope(environments, AuthOrchestrationReadScope);
  if (world) {
    return world.getEnvironmentsState();
  }
  return {
    environments,
    primaryEnvironmentId,
    connectedEnvironmentIds,
    readableEnvironmentIds,
  };
}

export function useProjectMoveStreamState(
  environmentId: EnvironmentId,
): AsyncResult.AsyncResult<ReducedEnvironmentProjectMoveState, unknown> {
  const world = useTestWorld();
  const live = useAtomValue(projectMoveSubscribe({ environmentId, input: {} }));
  return world ? world.getStreamState(environmentId) : live;
}

export function useProjectMoveOrigins(
  environmentId: EnvironmentId | null,
): ReadonlyArray<ProjectMoveOriginMapping> | undefined {
  const world = useTestWorld();
  const query = useEnvironmentQuery(
    world || environmentId === null ? null : projectMoveListOrigins({ environmentId, input: {} }),
  );
  return world ? world.getOrigins(environmentId) : query.data?.origins;
}

export function useProjectMoveCanOperate(environmentId: EnvironmentId | null): boolean {
  const world = useTestWorld();
  const permitted = useAtomValue(
    projectMoveAcceptProposal.permissionAtom(environmentId ?? ("" as EnvironmentId)),
  );
  return world ? world.canOperate(environmentId) : permitted;
}

export function useProjectMoveCommands(): ProjectMoveCommands {
  const world = useTestWorld();
  const production = useProductionCommands();
  return world ? world.commands : production;
}
