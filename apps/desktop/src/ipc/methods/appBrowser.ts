/**
 * [INPUT]: Desktop IPC calls for AppFrameNetworkGuard and AppBrowserManager.
 * [OUTPUT]: Validated IPC method registrations for strict App frame guarding and isolated App Browser View sessions.
 * [POS]: Desktop IPC boundary connecting the web host shell to main-process App Browser services.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as NodeURL from "node:url";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { AppBrowserManifest } from "@t3tools/contracts/bottega";
import { webContents } from "electron";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as DesktopEnvironment from "../../app/DesktopEnvironment.ts";
import * as AppBrowserManager from "../../bottega/appBrowser/AppBrowserManager.ts";
import * as AppFrameNetworkGuard from "../../bottega/appBrowser/AppFrameNetworkGuard.ts";
import * as PreviewManager from "../../preview/Manager.ts";
import * as IpcChannels from "../channels.ts";
import * as DesktopIpc from "../DesktopIpc.ts";
import { resolvePartitionScope } from "./preview.ts";

const APP_BROWSER_WEBVIEW_PREFERENCES = "contextIsolation=yes,sandbox=yes,nodeIntegration=no";

const SessionIdSchema = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(128));
const RoleSchema = Schema.Literals(["primary", "detail"]);

const watchedGuardOwners = new Set<number>();

const registerRestrictedFrame = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.APP_FRAME_GUARD_REGISTER_CHANNEL,
  payload: Schema.Struct({
    registrationId: SessionIdSchema,
    desktopChannel: Schema.optionalKey(
      Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{43}$/u)),
    ),
    frameUrl: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(4_096)),
  }),
  result: Schema.Boolean,
  handler: Effect.fn("desktop.ipc.appBrowser.registerRestrictedFrame")(function* (
    { registrationId, frameUrl, desktopChannel },
    event,
  ) {
    if (!event) return false;
    const guard = yield* AppFrameNetworkGuard.AppFrameNetworkGuard;
    const sender = webContents.fromId(event.sender.id);
    if (!sender || sender.isDestroyed()) return false;
    if (!watchedGuardOwners.has(sender.id)) {
      watchedGuardOwners.add(sender.id);
      const ownerId = sender.id;
      sender.once("destroyed", () => {
        watchedGuardOwners.delete(ownerId);
        guard.unregisterOwner(ownerId);
      });
      sender.on("did-start-navigation", (_e, _url, isInPlace, isMainFrame) => {
        if (isMainFrame && !isInPlace) {
          guard.unregisterOwner(ownerId);
        }
      });
    }
    return guard.registerFrame({
      session: sender.session,
      ownerWebContentsId: sender.id,
      registrationId,
      frameUrl,
      desktopChannel,
    });
  }),
});

const unregisterRestrictedFrame = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.APP_FRAME_GUARD_UNREGISTER_CHANNEL,
  payload: Schema.Struct({ registrationId: SessionIdSchema }),
  result: Schema.Void,
  handler: Effect.fn("desktop.ipc.appBrowser.unregisterRestrictedFrame")(function* ({
    registrationId,
  }) {
    const guard = yield* AppFrameNetworkGuard.AppFrameNetworkGuard;
    guard.unregisterFrame(registrationId);
  }),
});

const getConfig = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.APP_BROWSER_GET_CONFIG_CHANNEL,
  payload: Schema.Struct({
    environmentId: EnvironmentId,
    profileId: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(128))),
  }),
  result: Schema.Struct({
    partition: Schema.String,
    webPreferences: Schema.String,
    preloadUrl: Schema.NullOr(Schema.String),
    incognito: Schema.Boolean,
  }),
  handler: Effect.fn("desktop.ipc.appBrowser.getConfig")(function* ({ environmentId, profileId }) {
    const previewManager = yield* PreviewManager.PreviewManager;
    const environment = yield* DesktopEnvironment.DesktopEnvironment;
    const { scope, persistent, namespace } = resolvePartitionScope(environmentId, profileId);
    // Ensure the shared BrowserSession exists and passes isBrowserPartition before attaching <webview>.
    yield* previewManager.getBrowserSession(scope, persistent, namespace);
    return {
      partition: yield* previewManager.getBrowserPartition(scope, persistent, namespace),
      webPreferences: APP_BROWSER_WEBVIEW_PREFERENCES,
      preloadUrl: NodeURL.pathToFileURL(environment.previewPickPreloadPath).href,
      incognito: !persistent,
    };
  }),
});

const createSession = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.APP_BROWSER_CREATE_SESSION_CHANNEL,
  payload: Schema.Struct({
    sessionId: SessionIdSchema,
    environmentId: EnvironmentId,
    profileId: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(128))),
    appScope: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(1024)),
    manifest: AppBrowserManifest,
  }),
  result: Schema.Void,
  handler: Effect.fn("desktop.ipc.appBrowser.createSession")(function* (
    { sessionId, environmentId, profileId, appScope, manifest },
    event,
  ) {
    if (!event) return;
    const manager = yield* AppBrowserManager.AppBrowserManager;
    const { persistent } = resolvePartitionScope(environmentId, profileId);
    manager.createSession({
      sessionId,
      ownerWebContentsId: event.sender.id,
      environmentId,
      profileId,
      incognito: !persistent,
      appScope,
      manifest,
    });
  }),
});

const readThumbnail = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.APP_BROWSER_READ_THUMBNAIL_CHANNEL,
  payload: Schema.Struct({
    sessionId: SessionIdSchema,
    ref: Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{43}$/u)),
  }),
  result: Schema.NullOr(Schema.String),
  handler: Effect.fn("desktop.ipc.appBrowser.readThumbnail")(function* ({ sessionId, ref }, event) {
    const manager = yield* AppBrowserManager.AppBrowserManager;
    return event ? manager.readThumbnail(sessionId, event.sender.id, ref) : null;
  }),
});

const registerWebview = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.APP_BROWSER_REGISTER_WEBVIEW_CHANNEL,
  payload: Schema.Struct({
    sessionId: SessionIdSchema,
    role: RoleSchema,
    webContentsId: Schema.Int,
  }),
  result: Schema.Void,
  handler: Effect.fn("desktop.ipc.appBrowser.registerWebview")(function* (
    { sessionId, role, webContentsId },
    event,
  ) {
    if (!event) return;
    const manager = yield* AppBrowserManager.AppBrowserManager;
    manager.registerWebview({
      sessionId,
      ownerWebContentsId: event.sender.id,
      role,
      webContentsId,
    });
  }),
});

const setObserveState = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.APP_BROWSER_SET_OBSERVE_STATE_CHANNEL,
  payload: Schema.Struct({
    sessionId: SessionIdSchema,
    granted: Schema.Boolean,
    paused: Schema.Boolean,
    contentVisible: Schema.Boolean,
    hostOnline: Schema.Boolean,
    subscribed: Schema.Boolean,
  }),
  result: Schema.Struct({
    generation: Schema.Int,
    active: Schema.Boolean,
  }),
  handler: Effect.fn("desktop.ipc.appBrowser.setObserveState")(function* (
    { sessionId, granted, paused, contentVisible, hostOnline, subscribed },
    event,
  ) {
    if (!event) return { generation: 0, active: false };
    const manager = yield* AppBrowserManager.AppBrowserManager;
    return manager.setObserveState({
      sessionId,
      ownerWebContentsId: event.sender.id,
      flags: { granted, paused, contentVisible, hostOnline, subscribed },
    });
  }),
});

const navigate = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.APP_BROWSER_NAVIGATE_CHANNEL,
  payload: Schema.Struct({
    sessionId: SessionIdSchema,
    role: RoleSchema,
    url: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(4_096)),
  }),
  result: Schema.Void,
  handler: Effect.fn("desktop.ipc.appBrowser.navigate")(function* (
    { sessionId, role, url },
    event,
  ) {
    if (!event) return;
    const manager = yield* AppBrowserManager.AppBrowserManager;
    yield* Effect.promise(() =>
      manager.navigate({
        sessionId,
        ownerWebContentsId: event.sender.id,
        role,
        url,
      }),
    );
  }),
});

const goBack = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.APP_BROWSER_GO_BACK_CHANNEL,
  payload: Schema.Struct({ sessionId: SessionIdSchema, role: RoleSchema }),
  result: Schema.Void,
  handler: Effect.fn("desktop.ipc.appBrowser.goBack")(function* ({ sessionId, role }, event) {
    if (!event) return;
    const manager = yield* AppBrowserManager.AppBrowserManager;
    manager.goBack({ sessionId, ownerWebContentsId: event.sender.id, role });
  }),
});

const goForward = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.APP_BROWSER_GO_FORWARD_CHANNEL,
  payload: Schema.Struct({ sessionId: SessionIdSchema, role: RoleSchema }),
  result: Schema.Void,
  handler: Effect.fn("desktop.ipc.appBrowser.goForward")(function* ({ sessionId, role }, event) {
    if (!event) return;
    const manager = yield* AppBrowserManager.AppBrowserManager;
    manager.goForward({ sessionId, ownerWebContentsId: event.sender.id, role });
  }),
});

const reload = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.APP_BROWSER_RELOAD_CHANNEL,
  payload: Schema.Struct({ sessionId: SessionIdSchema, role: RoleSchema }),
  result: Schema.Void,
  handler: Effect.fn("desktop.ipc.appBrowser.reload")(function* ({ sessionId, role }, event) {
    if (!event) return;
    const manager = yield* AppBrowserManager.AppBrowserManager;
    manager.reload({ sessionId, ownerWebContentsId: event.sender.id, role });
  }),
});

const closeDetail = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.APP_BROWSER_CLOSE_DETAIL_CHANNEL,
  payload: Schema.Struct({ sessionId: SessionIdSchema }),
  result: Schema.Void,
  handler: Effect.fn("desktop.ipc.appBrowser.closeDetail")(function* ({ sessionId }, event) {
    if (!event) return;
    const manager = yield* AppBrowserManager.AppBrowserManager;
    manager.closeDetail(sessionId, event.sender.id);
  }),
});

const closeSession = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.APP_BROWSER_CLOSE_SESSION_CHANNEL,
  payload: Schema.Struct({ sessionId: SessionIdSchema }),
  result: Schema.Void,
  handler: Effect.fn("desktop.ipc.appBrowser.closeSession")(function* ({ sessionId }, event) {
    if (!event) return;
    const manager = yield* AppBrowserManager.AppBrowserManager;
    manager.closeSession(sessionId, event.sender.id);
  }),
});

const openSignInWindow = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.APP_BROWSER_OPEN_SIGN_IN_WINDOW_CHANNEL,
  payload: Schema.Struct({
    sessionId: SessionIdSchema,
    environmentId: EnvironmentId,
    profileId: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(128))),
    url: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(4_096)),
  }),
  result: Schema.Void,
  handler: Effect.fn("desktop.ipc.appBrowser.openSignInWindow")(function* (
    { sessionId, environmentId, profileId, url },
    event,
  ) {
    if (!event) return;
    const previewManager = yield* PreviewManager.PreviewManager;
    const manager = yield* AppBrowserManager.AppBrowserManager;
    const { scope, persistent, namespace } = resolvePartitionScope(environmentId, profileId);
    yield* previewManager.getBrowserSession(scope, persistent, namespace);
    const partition = yield* previewManager.getBrowserPartition(scope, persistent, namespace);
    manager.openSignInWindow({
      sessionId,
      ownerWebContentsId: event.sender.id,
      partition,
      url,
    });
  }),
});

export const methods = [
  registerRestrictedFrame,
  unregisterRestrictedFrame,
  getConfig,
  createSession,
  readThumbnail,
  registerWebview,
  setObserveState,
  navigate,
  goBack,
  goForward,
  reload,
  closeDetail,
  closeSession,
  openSignInWindow,
] as const;
