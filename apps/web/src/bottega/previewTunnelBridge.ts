/**
 * [INPUT]: DesktopPreviewBridge, environment catalog and prepared-connection atoms, server capabilities, and readPreviewTunnelAccess.
 * [OUTPUT]: `startBottegaPreviewTunnelBridge` — answers main-process tunnel access requests with ticket expiry and mux capability metadata, and invalidates main's ticket/mux caches whenever an environment's route changes or the environment is removed.
 * [POS]: Keeps Bottega's preview tunnel capability resolution and route-change cache invalidation outside inherited ElectronBrowserHost.tsx.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { PreparedConnection } from "@t3tools/client-runtime/connection";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { DesktopPreviewBridge } from "@t3tools/contracts/ipc";
import type { ServerConfig } from "@t3tools/contracts/server";
import * as Option from "effect/Option";
import type * as Atom from "effect/reactivity/Atom";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";

import { environmentCatalog } from "~/connection/catalog";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { readPreviewTunnelAccess } from "~/state/previewTunnel";
import { serverEnvironment } from "~/state/server";
import { environmentSession } from "~/state/session";

export interface BottegaPreviewTunnelBridgeDeps {
  readonly registry: AtomRegistry.AtomRegistry;
  readonly catalogAtom: Atom.Atom<{
    readonly entries: ReadonlyMap<EnvironmentId, unknown>;
  }>;
  readonly preparedConnectionAtom: (
    environmentId: EnvironmentId,
  ) => Atom.Atom<Option.Option<PreparedConnection>>;
  readonly serverConfigAtom: (environmentId: EnvironmentId) => Atom.Atom<ServerConfig | null>;
  readonly readAccess: typeof readPreviewTunnelAccess;
}

const DEFAULT_DEPS: BottegaPreviewTunnelBridgeDeps = {
  registry: appAtomRegistry,
  catalogAtom: environmentCatalog.catalogValueAtom,
  preparedConnectionAtom: environmentSession.preparedConnectionValueAtom,
  serverConfigAtom: serverEnvironment.configValueAtom,
  readAccess: readPreviewTunnelAccess,
};

function preparedConnectionRouteKey(prepared: PreparedConnection | null): string | null {
  if (prepared === null) return null;
  const authKey =
    prepared.httpAuthorization === null
      ? "none"
      : prepared.httpAuthorization._tag === "Bearer"
        ? `Bearer:${prepared.httpAuthorization.token}`
        : `Dpop:${prepared.httpAuthorization.directConnection?.httpBaseUrl ?? "relay"}`;
  return `${prepared.target._tag}\0${prepared.httpBaseUrl}\0${prepared.socketUrl}\0${authKey}`;
}

export function startBottegaPreviewTunnelBridge(
  preview: DesktopPreviewBridge,
  deps: BottegaPreviewTunnelBridgeDeps = DEFAULT_DEPS,
): () => void {
  const invalidateMain = (environmentId: EnvironmentId) => {
    const invalidate = preview.invalidateTunnel;
    if (!invalidate) return;
    void invalidate(environmentId).catch(() => undefined);
  };

  const watchers = new Map<
    EnvironmentId,
    { lastKey: string | null; readonly unsubscribe: () => void }
  >();

  const watchEnvironment = (environmentId: EnvironmentId) => {
    if (watchers.has(environmentId)) return;
    const atom = deps.preparedConnectionAtom(environmentId);
    const entry = {
      lastKey: preparedConnectionRouteKey(Option.getOrNull(deps.registry.get(atom))),
      unsubscribe: () => {},
    };
    const unsubscribe = deps.registry.subscribe(atom, (next) => {
      const nextKey = preparedConnectionRouteKey(Option.getOrNull(next));
      if (nextKey === entry.lastKey) return;
      const previousKey = entry.lastKey;
      entry.lastKey = nextKey;
      // Invalidate whenever a known route changes or drops, including switches while the old ticket is still unexpired.
      if (previousKey !== null) {
        invalidateMain(environmentId);
      }
    });
    entry.unsubscribe = unsubscribe;
    watchers.set(environmentId, entry);
  };

  const syncCatalog = (catalog: { readonly entries: ReadonlyMap<EnvironmentId, unknown> }) => {
    for (const environmentId of catalog.entries.keys()) {
      watchEnvironment(environmentId);
    }
    for (const [environmentId, watcher] of watchers) {
      if (catalog.entries.has(environmentId)) continue;
      watcher.unsubscribe();
      watchers.delete(environmentId);
      invalidateMain(environmentId);
    }
  };

  const stopCatalog = deps.registry.subscribe(deps.catalogAtom, syncCatalog, {
    immediate: true,
  });

  const stopAccessRequests = preview.onTunnelAccessRequest(
    ({ requestId, environmentId, rejectedUrl }) => {
      watchEnvironment(environmentId);
      void deps
        .readAccess(environmentId, rejectedUrl === undefined ? undefined : { rejectedUrl })
        .then((access) => {
          const config = deps.registry.get(deps.serverConfigAtom(environmentId));
          const muxSupported = config?.environment.capabilities.previewTunnelMux === true;
          return preview.resolveTunnelAccess(
            requestId,
            access?.url ?? null,
            access ? { expiresAtMillis: access.expiresAtMillis, muxSupported } : undefined,
          );
        });
    },
  );

  return () => {
    stopAccessRequests();
    stopCatalog();
    for (const watcher of watchers.values()) {
      watcher.unsubscribe();
    }
    watchers.clear();
  };
}
