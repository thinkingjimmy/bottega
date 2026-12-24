/**
 * [INPUT]: Connected mobile environments advertising `capabilities.projectMove`, readable Base/App catalogs, and saved environment labels.
 * [OUTPUT]: Background coordinator syncing live project move fences/moved-out notices and persisting pinned Base/App shortcuts independently of Pinned overlay visibility.
 * [POS]: Mounted once in `apps/mobile/src/App.tsx` so open WebViews/threads react immediately and pinned shortcuts survive cold starts when a host powers off.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { AuthOrchestrationReadScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useEffect, useMemo, useRef } from "react";

import { appAtomRegistry } from "../../../state/atom-registry";
import { useEnvironments } from "../../../state/environments";
import { useEnvironmentsWithScope } from "../../../state/session";
import { useSavedEnvironmentLabels } from "../../../state/use-remote-environment-registry";
import { spaceBaseCatalogAtom, spaceOpenedAtAtom } from "../space/spaceAdapter";
import { mergePersistedPinnedAppEntriesFromCatalogs } from "./mobileProjectMove.logic";
import { mobileProjectMoveSubscribe } from "./mobileProjectMoveRpc";
import { syncMobileEnvironmentProjectMoveState } from "./mobileProjectMoveStore";
import {
  persistedPinnedAppEntriesAtom,
  persistedPinnedAppEntriesReadyAtom,
  savePersistedPinnedAppEntries,
} from "./persistedPinnedShortcuts";

function EnvironmentMobileProjectMoveSubscriber({
  environmentId,
}: {
  readonly environmentId: EnvironmentId;
}) {
  const streamResult = useAtomValue(mobileProjectMoveSubscribe({ environmentId, input: {} }));
  const lastStateRef = useRef<unknown>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- syncs stream-reduced move snapshots and events into the shared mobile project-move atom store
  useEffect(() => {
    if (!AsyncResult.isSuccess(streamResult)) return;
    if (lastStateRef.current === streamResult.value) return;
    lastStateRef.current = streamResult.value;
    syncMobileEnvironmentProjectMoveState(environmentId, streamResult.value);
  }, [environmentId, streamResult]);

  return null;
}

function PinnedShortcutsPersistenceSync() {
  const { environments } = useEnvironments();
  const environmentNames = useSavedEnvironmentLabels();
  const baseCatalogState = useAtomValue(spaceBaseCatalogAtom);
  const openedAtByKey = useAtomValue(spaceOpenedAtAtom);
  const preferencesReady = useAtomValue(persistedPinnedAppEntriesReadyAtom);

  const knownEnvironmentIds = useMemo(
    () => new Set(environments.map((env) => env.environmentId)),
    [environments],
  );

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- persists pinned Base/App shortcuts (with tableId) across online hosts independently of Pinned overlay visibility
  useEffect(() => {
    if (!preferencesReady || baseCatalogState.readyEnvironmentIds.size === 0) return;
    const existing = appAtomRegistry.get(persistedPinnedAppEntriesAtom);
    const merged = mergePersistedPinnedAppEntriesFromCatalogs({
      existing,
      catalogs: baseCatalogState.catalogs,
      readyEnvironmentIds: baseCatalogState.readyEnvironmentIds,
      knownEnvironmentIds,
      environmentNames,
      openedAtByKey,
    });
    savePersistedPinnedAppEntries(merged);
  }, [
    baseCatalogState.catalogs,
    baseCatalogState.readyEnvironmentIds,
    environmentNames,
    knownEnvironmentIds,
    openedAtByKey,
    preferencesReady,
  ]);

  return null;
}

/**
 * Subscribes to `bottega.projectMove.subscribe` on every directly connected online computer
 * supporting project moves and keeps offline pinned shortcuts persisted in the background.
 */
export function MobileProjectMoveSubscriptions() {
  const { environments } = useEnvironments();
  const readableEnvironmentIds = useEnvironmentsWithScope(environments, AuthOrchestrationReadScope);

  const subscribedEnvironmentIds = environments
    .filter(
      (env) =>
        env.entry.enabled &&
        env.connection.phase === "connected" &&
        env.serverConfig?.environment.capabilities.projectMove === true &&
        readableEnvironmentIds.has(env.environmentId),
    )
    .map((env) => env.environmentId);

  return (
    <>
      <PinnedShortcutsPersistenceSync />
      {subscribedEnvironmentIds.map((environmentId) => (
        <EnvironmentMobileProjectMoveSubscriber key={environmentId} environmentId={environmentId} />
      ))}
    </>
  );
}
