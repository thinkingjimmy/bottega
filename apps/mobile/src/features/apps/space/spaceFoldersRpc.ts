/**
 * [INPUT]: Mobile connection runtime, environment project catalog, and Space Folder WS RPC method tags.
 * [OUTPUT]: Reactive Space Folder list query, PubSub change subscription, and typed CRUD/move/resolve RPC commands.
 * [POS]: Mobile-local Space Folder RPC bindings used by spaceAdapter without altering shared client-runtime packages.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentSupervisor } from "@t3tools/client-runtime/connection";
import { subscribe, type EnvironmentSubscriptionRpcTag } from "@t3tools/client-runtime/rpc";
import {
  createEnvironmentRpcCommand,
  createEnvironmentRpcQueryAtomFamily,
  createEnvironmentSubscriptionAtomFamily,
} from "@t3tools/client-runtime/state/runtime";
import { WS_METHODS, type EnvironmentId, type SpaceFolderChanged } from "@t3tools/contracts";
import { AsyncResult, Atom } from "effect/reactivity";
import type * as Stream from "effect/Stream";

import { connectionAtomRuntime } from "../../../connection/runtime";
import { environmentProjects } from "../../../state/projects";

const changes = createEnvironmentSubscriptionAtomFamily(connectionAtomRuntime, {
  label: "bottega:space-folders:changes",
  idleTtlMs: 0,
  subscribe: (input: Record<string, never>) =>
    // Cast locally because packages/client-runtime's EnvironmentSubscriptionRpcTag does not list spaceFolders.subscribe yet.
    subscribe(
      WS_METHODS.spaceFoldersSubscribe as EnvironmentSubscriptionRpcTag,
      input as never,
    ) as unknown as Stream.Stream<
      SpaceFolderChanged,
      unknown,
      EnvironmentSupervisor.EnvironmentSupervisor
    >,
});

const listTrigger = Atom.family((environmentId: EnvironmentId) => {
  const stream = changes({ environmentId, input: {} });
  let version = 0;
  let lastEventId: string | undefined;
  return Atom.make((get) => {
    const change = AsyncResult.getOrElse(get(stream), () => null);
    if (change && change.eventId !== lastEventId) {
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

const list = createEnvironmentRpcQueryAtomFamily(connectionAtomRuntime, {
  label: "bottega:space-folders:list",
  tag: WS_METHODS.spaceFoldersList,
  refreshTrigger: ({ environmentId }) => listTrigger(environmentId),
});

const create = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "bottega:space-folders:create",
  tag: WS_METHODS.spaceFoldersCreate,
});

const update = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "bottega:space-folders:update",
  tag: WS_METHODS.spaceFoldersUpdate,
});

const remove = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "bottega:space-folders:delete",
  tag: WS_METHODS.spaceFoldersDelete,
});

const moveItems = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "bottega:space-folders:move-items",
  tag: WS_METHODS.spaceFoldersMoveItems,
});

export const mobileSpaceFoldersRpc = {
  changes,
  list,
  create,
  update,
  delete: remove,
  moveItems,
} as const;
