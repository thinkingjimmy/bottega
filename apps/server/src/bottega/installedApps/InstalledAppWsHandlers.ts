/**
 * [INPUT]: InstalledAppService instance.
 * [OUTPUT]: WS RPC handler bindings for `installedApps.*` methods and live subscription stream.
 * [POS]: Keeps Stage 3 installed-App RPC dispatch out of inherited ws.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  InstalledAppError,
  type InstalledProjectOpen,
  type ProjectRecordsSubscribe,
  type ProjectRecordsInput,
  type InstalledProjectChange,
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
import { CurrentAppClient, type AppClient } from "../../apps/AppClients.ts";
import type { InstalledAppService } from "./InstalledAppService.ts";

export const INSTALLED_APPS_WS_RPC_TAGS = [
  WS_METHODS.installedAppsRecords,
  WS_METHODS.installedAppsRecordsSubscribe,
  WS_METHODS.installedAppsOpenProject,
  WS_METHODS.installedAppsChangeProject,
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
  client?: AppClient,
) {
  const withClient = Effect.provideService(CurrentAppClient, client);
  return {
    [WS_METHODS.installedAppsRecords]: (input: ProjectRecordsInput) =>
      installedApps?.records(input).pipe(withClient) ?? installedAppsUnavailable(),
    [WS_METHODS.installedAppsRecordsSubscribe]: (input: ProjectRecordsSubscribe) =>
      installedApps
        ?.recordsSubscribe(input)
        .pipe(Stream.provideService(CurrentAppClient, client)) ?? Stream.empty,
    [WS_METHODS.installedAppsOpenProject]: (input: InstalledProjectOpen) =>
      installedApps?.openProject(input).pipe(withClient) ?? installedAppsUnavailable(),
    [WS_METHODS.installedAppsChangeProject]: (input: InstalledProjectChange) =>
      installedApps?.changeProject(input).pipe(withClient) ?? installedAppsUnavailable(),
    [WS_METHODS.installedAppsList]: () =>
      installedApps?.list().pipe(withClient) ?? installedAppsUnavailable(),
    [WS_METHODS.installedAppsGet]: (input: InstalledAppGetInput) =>
      installedApps?.get(input).pipe(withClient) ?? installedAppsUnavailable(),
    [WS_METHODS.installedAppsPreviewInstall]: (input: InstalledAppPreviewInput) =>
      installedApps?.previewInstall(input).pipe(withClient) ?? installedAppsUnavailable(),
    [WS_METHODS.installedAppsInstall]: (input: InstalledAppInstallInput) =>
      installedApps?.install(input).pipe(withClient) ?? installedAppsUnavailable(),
    [WS_METHODS.installedAppsCheckUpdate]: (input: InstalledAppCheckUpdateInput) =>
      installedApps?.checkUpdate(input).pipe(withClient) ?? installedAppsUnavailable(),
    [WS_METHODS.installedAppsRollback]: (input: InstalledAppRollbackInput) =>
      installedApps?.rollback(input).pipe(withClient) ?? installedAppsUnavailable(),
    [WS_METHODS.installedAppsPin]: (input: InstalledAppPinInput) =>
      installedApps?.pin(input).pipe(withClient) ?? installedAppsUnavailable(),
    [WS_METHODS.installedAppsUninstall]: (input: InstalledAppUninstallInput) =>
      installedApps?.uninstall(input).pipe(withClient) ?? installedAppsUnavailable(),
    [WS_METHODS.installedAppsSubscribe]: () => installedApps?.subscribe() ?? Stream.empty,
  } as const;
}
