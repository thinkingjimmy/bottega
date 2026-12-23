/**
 * [INPUT]: Connected environment runtime, project catalog, Space folder RPC methods, and permission scopes.
 * [OUTPUT]: Space folder query/subscription atoms, mutation commands, and the multi-environment useSpaceFolderCatalog hook.
 * [POS]: Web-only Space folder RPC binding and live catalog subscription layer.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { AuthOrchestrationOperateScope, AuthOrchestrationReadScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { SpaceFolderCatalogSnapshot } from "@t3tools/contracts/bottega";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import {
  createEnvironmentRpcCommand,
  createEnvironmentRpcQueryAtomFamily,
  createEnvironmentRpcSubscriptionAtomFamily,
} from "@t3tools/client-runtime/state/runtime";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { connectionAtomRuntime } from "~/connection/runtime";
import { environmentAtomList, environmentIdsKey } from "~/state/environmentAtomList";
import { useConnectedEnvironmentIds } from "~/state/environments";
import { primaryEnvironmentIdAtom } from "~/state/primaryEnvironment";
import { environmentProjects } from "~/state/projects";
import { useEnvironmentsWithScope } from "~/state/session";
import { directoryEnvironmentIds } from "../directory/AppDirectory.logic";
import {
  buildSpaceFolderIndex,
  classifySpaceFolderQueryResult,
  type SpaceFolderEnvironmentStatus,
  type SpaceFolderIndex,
} from "./spaceFolders.logic";

export type { SpaceFolderEnvironmentStatus };

const EMPTY_SNAPSHOT: SpaceFolderCatalogSnapshot = {
  folders: [],
  memberships: [],
};

const spaceFolderChanges = createEnvironmentRpcSubscriptionAtomFamily(connectionAtomRuntime, {
  label: "bottega:space-folders:changes",
  tag: WS_METHODS.spaceFoldersSubscribe,
  idleTtlMs: 0,
});

const spaceFolderListTrigger = Atom.family((environmentId: EnvironmentId) => {
  const changes = spaceFolderChanges({ environmentId, input: {} });
  let version = 0;
  let lastEventId: string | undefined;
  return Atom.make((get) => {
    const change = AsyncResult.getOrElse(get(changes), () => null);
    if (change !== null && change.eventId !== lastEventId) {
      lastEventId = change.eventId;
      version += 1;
    }
    return {
      version,
      projects: get(environmentProjects.projectsAtom).filter(
        (project) => project.environmentId === environmentId,
      ),
    };
  });
});

const spaceFolderList = createEnvironmentRpcQueryAtomFamily(connectionAtomRuntime, {
  label: "bottega:space-folders:list",
  tag: WS_METHODS.spaceFoldersList,
  refreshTrigger: ({ environmentId }) => spaceFolderListTrigger(environmentId),
});

export const createSpaceFolder = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "bottega:space-folders:create",
  tag: WS_METHODS.spaceFoldersCreate,
});

export const updateSpaceFolder = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "bottega:space-folders:update",
  tag: WS_METHODS.spaceFoldersUpdate,
});

export const deleteSpaceFolder = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "bottega:space-folders:delete",
  tag: WS_METHODS.spaceFoldersDelete,
});

export const moveSpaceFolderItems = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "bottega:space-folders:move-items",
  tag: WS_METHODS.spaceFoldersMoveItems,
});

const listedSpaceFolders = environmentAtomList("bottega:space-folders:catalog", (environmentId) =>
  spaceFolderList({ environmentId, input: {} }),
);

export interface SpaceFolderCatalogState {
  readonly index: SpaceFolderIndex;
  readonly readableEnvironmentIds: ReadonlyArray<EnvironmentId>;
  readonly writableEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly environmentStatusById: ReadonlyMap<EnvironmentId, SpaceFolderEnvironmentStatus>;
  readonly waitingEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly pending: boolean;
  readonly failed: boolean;
}

export function useSpaceFolderCatalog(): SpaceFolderCatalogState {
  const primary = useAtomValue(primaryEnvironmentIdAtom);
  const connected = useConnectedEnvironmentIds();
  const candidates = directoryEnvironmentIds(primary, connected);
  const candidateRecords = candidates.map((environmentId) => ({ environmentId }));
  const readableSet = useEnvironmentsWithScope(candidateRecords, AuthOrchestrationReadScope);
  const writableEnvironmentIds = useEnvironmentsWithScope(
    candidateRecords,
    AuthOrchestrationOperateScope,
  );
  const readableEnvironmentIds = candidates.filter((environmentId) =>
    readableSet.has(environmentId),
  );
  const results = useAtomValue(listedSpaceFolders(environmentIdsKey(readableEnvironmentIds)));

  const environmentStatusById = new Map<EnvironmentId, SpaceFolderEnvironmentStatus>();
  const waitingEnvironmentIds = new Set<EnvironmentId>();
  const groups = readableEnvironmentIds.map((environmentId, index) => {
    const result = results[index]!;
    const { status, waiting } = classifySpaceFolderQueryResult(result);
    environmentStatusById.set(environmentId, status);
    if (waiting) {
      waitingEnvironmentIds.add(environmentId);
    }
    return {
      environmentId,
      snapshot: AsyncResult.getOrElse(result, () => EMPTY_SNAPSHOT),
      pending: status === "pending",
      failed: status === "failed",
    };
  });

  return {
    index: buildSpaceFolderIndex(groups),
    readableEnvironmentIds,
    writableEnvironmentIds,
    environmentStatusById,
    waitingEnvironmentIds,
    pending: groups.some((group) => group.pending),
    failed: groups.length > 0 && groups.every((group) => group.failed),
  };
}
