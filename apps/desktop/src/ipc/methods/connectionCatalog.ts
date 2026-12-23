/**
 * [INPUT]: The secure desktop catalog and the sender's registered App window.
 * [OUTPUT]: Workspace and App-window catalog reads with a recoverable Keychain-unavailable result.
 * [POS]: Electron IPC boundary for persisted connection records.
 * [PROTOCOL]: Update this header when making changes.
 */

import { catalogForEnvironment, ConnectionCatalogDocument } from "@t3tools/client-runtime/platform";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { DesktopConnectionCatalogRead } from "@t3tools/contracts/ipc";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Electron from "electron";

import * as DesktopConnectionCatalogStore from "../../app/DesktopConnectionCatalogStore.ts";
import { DesktopSavedEnvironmentSecretProtectionError } from "../../settings/DesktopSavedEnvironments.ts";
import { appWindowEnvironmentId } from "../../window/AppWindow.ts";
import * as IpcChannels from "../channels.ts";
import * as DesktopIpc from "../DesktopIpc.ts";
import * as SshOnboardingClaims from "../SshOnboardingClaims.ts";

const catalogJson = Schema.fromJsonString(ConnectionCatalogDocument);
const decodeCatalog = Schema.decodeEffect(catalogJson);
const encodeCatalog = Schema.encodeEffect(catalogJson);
const isProtectionFailure = Schema.is(
  Schema.Union([
    DesktopConnectionCatalogStore.DesktopConnectionCatalogStoreProtectionError,
    DesktopSavedEnvironmentSecretProtectionError,
  ]),
);

// bottega: Only protection failures permit local startup with the remote catalog unavailable.
const readWorkspaceCatalog = Effect.gen(function* () {
  const store = yield* DesktopConnectionCatalogStore.DesktopConnectionCatalogStore;
  const platform = yield* HostProcess.Platform;
  return yield* store.get.pipe(
    Effect.map(Option.getOrNull),
    Effect.catchIf(
      (error) =>
        platform === "darwin" &&
        (isProtectionFailure(error) ||
          (error._tag === "DesktopConnectionCatalogStoreMigrationError" &&
            isProtectionFailure(error.cause))),
      () => Effect.succeed(false as const),
    ),
  );
});

export const readAppWindowCatalog = Effect.fn("desktop.ipc.connectionCatalog.readAppWindow")(
  function* (environmentId: EnvironmentId) {
    const raw = yield* readWorkspaceCatalog;
    if (typeof raw !== "string") return raw;
    const catalog = yield* decodeCatalog(raw);
    return catalogForEnvironment(catalog, environmentId);
  },
);

export const getConnectionCatalog = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.GET_CONNECTION_CATALOG_CHANNEL,
  payload: Schema.Void,
  result: DesktopConnectionCatalogRead,
  handler: () => readWorkspaceCatalog.pipe(Effect.withSpan("desktop.ipc.connectionCatalog.get")),
});

// bottega: The popup cannot choose an environment or read the entire catalog.
export const getAppWindowConnectionCatalog = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.GET_APP_WINDOW_CONNECTION_CATALOG_CHANNEL,
  payload: Schema.Void,
  result: DesktopConnectionCatalogRead,
  handler: Effect.fn("desktop.ipc.connectionCatalog.getAppWindow")(function* (_, event) {
    const environmentId = appWindowEnvironmentId(event);
    if (!environmentId) return null;
    const catalog = yield* readAppWindowCatalog(environmentId);
    return catalog ? yield* encodeCatalog(catalog) : catalog;
  }),
});

export const setConnectionCatalog = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.SET_CONNECTION_CATALOG_CHANNEL,
  payload: Schema.Union([
    Schema.String,
    Schema.Struct({ catalog: Schema.String, sshTunnelClaim: Schema.String }),
  ]),
  result: Schema.Boolean,
  handler: Effect.fn("desktop.ipc.connectionCatalog.set")(function* (input, event) {
    const store = yield* DesktopConnectionCatalogStore.DesktopConnectionCatalogStore;
    if (typeof input === "string") return yield* store.set(input);
    const renderer = event === undefined ? undefined : Electron.webContents.fromId(event.sender.id);
    return renderer === undefined
      ? false
      : yield* SshOnboardingClaims.save(renderer, input.sshTunnelClaim, store.set(input.catalog));
  }),
});
