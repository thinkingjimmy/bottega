/**
 * [INPUT]: Locally staged prompts and stash feeds from connected computers.
 * [OUTPUT]: The composer's combined stash, transfer of finished entries, and atomic takes.
 * [POS]: Keeps the existing stash menu and shortcuts in sync through the environment runtime.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useAtomValue } from "@effect/atom-react";
import {
  createEnvironmentRpcCommand,
  createEnvironmentRpcSubscriptionAtomFamily,
  runAtomCommand,
} from "@t3tools/client-runtime/state/runtime";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { StashedPrompt } from "@t3tools/contracts/composerContext";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import * as Stream from "effect/Stream";
import { getMessages, msg } from "gt-react";

import { toastManager } from "~/components/ui/toast";
import { connectionAtomRuntime } from "~/connection/runtime";
import { randomUUID } from "~/lib/utils";
import {
  claimLocalStashForHost,
  holdStashForRestore,
  readLocalStashEntry,
  type PromptStashEntry,
  usePromptStashStore,
} from "~/promptStashStore";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { environmentSummaries } from "~/state/presentation";
import { localEnvironmentIdAtom } from "~/state/primaryEnvironment";
import { serverEnvironment } from "~/state/server";
import { environmentSession, sessionHasScope } from "~/state/session";

const save = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "prompt-stash:save",
  tag: WS_METHODS.promptStashSave,
});
const take = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "prompt-stash:take",
  tag: WS_METHODS.promptStashTake,
});
const feed = createEnvironmentRpcSubscriptionAtomFamily(connectionAtomRuntime, {
  label: "prompt-stash:entries",
  tag: WS_METHODS.promptStashSubscribe,
  idleTtlMs: 0,
  transform: (stream) =>
    stream.pipe(
      Stream.scan(
        (): ReadonlyMap<string, StashedPrompt> => new Map(),
        (previous, { ids, added }) => {
          const next = new Map<string, StashedPrompt>();
          for (const id of ids) {
            const entry = previous.get(id);
            if (entry) next.set(id, entry);
          }
          for (const entry of added) next.set(entry.id, entry);
          return next;
        },
      ),
      Stream.drop(1),
    ),
});

const canShare = Atom.family((id: EnvironmentId) =>
  Atom.make(
    (get) =>
      get(serverEnvironment.configValueAtom(id))?.promptStash === true &&
      sessionHasScope(get(environmentSession.sessionStateAtom(id)), AuthOrchestrationOperateScope),
  ),
);
const hostsAtom = Atom.make((get) => {
  const hosts = new Map<EnvironmentId, ReadonlyMap<string, StashedPrompt>>();
  for (const id of get(environmentSummaries.connectedEnvironmentIdsAtom)) {
    if (!get(canShare(id))) continue;
    const snapshot = get(feed({ environmentId: id, input: {} }));
    if (AsyncResult.isSuccess(snapshot)) hosts.set(id, snapshot.value);
  }
  return hosts;
});

const localAtom = Atom.make((get) => {
  get.addFinalizer(usePromptStashStore.subscribe((state) => get.setSelf(state.entries)));
  return usePromptStashStore.getState().entries;
});
const sourcesAtom = Atom.make((get) => ({
  local: get(localAtom),
  hosts: get(hostsAtom),
  primary: get(localEnvironmentIdAtom),
}));
function destination(entry: PromptStashEntry, primary: EnvironmentId | null) {
  return entry.sharingWith ?? entry.environmentId ?? entry.files?.[0]?.environmentId ?? primary;
}

const entriesAtom = Atom.make((get) => {
  const { local, hosts, primary } = get(sourcesAtom);
  const entries: PromptStashEntry[] = [];
  for (const [environmentId, host] of hosts) {
    for (const entry of host.values()) {
      // File IDs are meaningful only on the computer that supplied them.
      entries.push({
        ...entry,
        ...(entry.files ? { files: entry.files.map((file) => ({ ...file, environmentId })) } : {}),
        sharingWith: environmentId,
      });
    }
  }
  for (const entry of local) {
    const host = destination(entry, primary);
    if (!host || !hosts.get(host)?.has(entry.id)) entries.push(entry);
  }
  return entries.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
});

export const useConnectedStashEntries = () => useAtomValue(entriesAtom);
export const readConnectedStashEntries = () => appAtomRegistry.get(entriesAtom);

const saveToHost = (environmentId: EnvironmentId, entry: StashedPrompt) =>
  runAtomCommand(appAtomRegistry, save, { environmentId, input: entry }, { reportFailure: false });

function finishUpload(id: string, owner: EnvironmentId) {
  const latest = readLocalStashEntry(id);
  if (latest?.sharingWith === owner && !latest.restoreRequestId) {
    usePromptStashStore.getState().takeEntry(id);
  }
}

export function startPromptStashSync() {
  const inFlight = new Set<string>();
  const warnedFull = new Set<string>();
  return appAtomRegistry.subscribe(
    sourcesAtom,
    ({ local, hosts, primary }) => {
      for (const entry of local) {
        const owner = destination(entry, primary);
        const host = owner && hosts.get(owner);
        if (
          !owner ||
          !host ||
          entry.pendingQueueMove ||
          entry.pendingImageCount ||
          entry.restoreRequestId
        )
          continue;
        if (host.has(entry.id)) {
          finishUpload(entry.id, owner);
          warnedFull.delete(entry.id);
          continue;
        }
        if (inFlight.has(entry.id)) continue;
        inFlight.add(entry.id);
        const claimed = claimLocalStashForHost(entry.id, owner);
        if (!claimed) {
          inFlight.delete(entry.id);
          continue;
        }
        void saveToHost(owner, claimed).then(async (result) => {
          inFlight.delete(entry.id);
          if (result._tag !== "Success") return;
          if (result.value !== "full") finishUpload(entry.id, owner);
          if (result.value === "full" && !warnedFull.has(entry.id)) {
            warnedFull.add(entry.id);
            const m = await getMessages();
            toastManager.add({
              type: "warning",
              title: m(msg("Stash is full")),
              description: m(
                msg("This prompt is saved on this computer until the shared stash has room."),
              ),
            });
          }
        });
      }
    },
    { immediate: true },
  );
}

export async function takeConnectedStashEntry(entry: PromptStashEntry, canRestore?: () => boolean) {
  const m = await getMessages();
  const local = readLocalStashEntry(entry.id);
  const { hosts, primary } = appAtomRegistry.get(sourcesAtom);
  const destinationId = destination(entry, primary);
  const hostHasEntry = destinationId !== null && hosts.get(destinationId)?.has(entry.id);
  const owner = entry.sharingWith ?? local?.sharingWith ?? (hostHasEntry ? destinationId : null);
  const store = usePromptStashStore.getState();
  if (!owner) return store.takeEntry(entry.id);
  const failure = (
    message = m(msg("Couldn’t save this change. Check your connection and try again.")),
  ) => {
    toastManager.add({
      type: "error",
      title: message,
    });
    return { entry: null, durable: false };
  };
  let requestId = local?.restoreRequestId ?? randomUUID();
  if (canRestore) {
    const held = holdStashForRestore(entry, owner, requestId);
    if (!held?.restoreRequestId)
      return failure(m(msg("Browser storage is unavailable, so the change was not kept.")));
    requestId = held.restoreRequestId;
  }
  // A take can race the first upload, including an upload started in another tab.
  if (!hostHasEntry && local?.sharingWith === owner) {
    const result = await saveToHost(owner, local);
    if (result._tag !== "Success") return failure();
    if (result.value === "full") {
      return !canRestore || canRestore()
        ? store.takeEntry(entry.id)
        : { entry: null, durable: true };
    }
  }
  const result = await runAtomCommand(
    appAtomRegistry,
    take,
    {
      environmentId: owner,
      input: { id: entry.id, requestId },
    },
    { reportFailure: false },
  );
  if (result._tag !== "Success") return failure();
  if (!result.value) {
    store.takeEntry(entry.id);
    return { entry: null, durable: true };
  }
  if (canRestore && !canRestore()) return { entry: null, durable: true };
  const held = store.takeEntry(entry.id);
  return canRestore ? held : { entry, durable: true };
}
