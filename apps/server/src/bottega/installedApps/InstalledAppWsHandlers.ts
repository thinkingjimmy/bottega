/**
 * [INPUT]: InstalledAppService instance.
 * [OUTPUT]: WS RPC handler bindings for `installedApps.*` methods and live subscription stream.
 * [POS]: Keeps Stage 3 installed-App RPC dispatch out of inherited ws.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  InstalledAppError,
  type InstalledAppCheckUpdateInput,
  type InstalledAppGetInput,
  type InstalledAppInstallInput,
  type InstalledAppPinInput,
  type InstalledAppPreviewInput,
  type InstalledAppRollbackInput,
  type InstalledAppUninstallInput,
} from "@t3tools/contracts/bottega";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import type { InstalledAppService } from "./InstalledAppService.ts";

export const INSTALLED_APPS_WS_RPC_TAGS = [
  WS_METHODS.installedAppsList,
  WS_METHODS.installedAppsGet,
  WS_METHODS.installedAppsPreviewInstall,
  WS_METHODS.installedAppsInstall,
  WS_METHODS.installedAppsCheckUpdate,
  WS_METHODS.installedAppsRollback,
  WS_METHODS.installedAppsPin,
  WS_METHODS.installedAppsUninstall,
  WS_METHODS.installedAppsSubscribe,
] as const;

const installedAppsUnavailable = () =>
  Effect.fail(
    new InstalledAppError({
      code: "install_failed",
      message: "Installed App management is unavailable on this host.",
    }),
  );

export function makeInstalledAppsWsHandlers(
  installedApps: InstalledAppService["Service"] | undefined,
) {
  return {
    [WS_METHODS.installedAppsList]: () => installedApps?.list() ?? installedAppsUnavailable(),
    [WS_METHODS.installedAppsGet]: (input: InstalledAppGetInput) =>
      installedApps?.get(input) ?? installedAppsUnavailable(),
    [WS_METHODS.installedAppsPreviewInstall]: (input: InstalledAppPreviewInput) =>
      installedApps?.previewInstall(input) ?? installedAppsUnavailable(),
    [WS_METHODS.installedAppsInstall]: (input: InstalledAppInstallInput) =>
      installedApps?.install(input) ?? installedAppsUnavailable(),
    [WS_METHODS.installedAppsCheckUpdate]: (input: InstalledAppCheckUpdateInput) =>
      installedApps?.checkUpdate(input) ?? installedAppsUnavailable(),
    [WS_METHODS.installedAppsRollback]: (input: InstalledAppRollbackInput) =>
      installedApps?.rollback(input) ?? installedAppsUnavailable(),
    [WS_METHODS.installedAppsPin]: (input: InstalledAppPinInput) =>
      installedApps?.pin(input) ?? installedAppsUnavailable(),
    [WS_METHODS.installedAppsUninstall]: (input: InstalledAppUninstallInput) =>
      installedApps?.uninstall(input) ?? installedAppsUnavailable(),
    [WS_METHODS.installedAppsSubscribe]: () => installedApps?.subscribe() ?? Stream.empty,
  } as const;
}
