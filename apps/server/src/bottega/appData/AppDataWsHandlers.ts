/**
 * [INPUT]: ProjectDb and AppDataService instances.
 * [OUTPUT]: WS RPC handler bindings for Stage 2 ProjectDb primitives and isolated AppData container RPCs.
 * [POS]: Keeps isolated appData and Stage 2 database RPC dispatch out of inherited ws.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  ProjectDbError,
  type BaseAccessPacket,
  type AppDataApplyRetentionInput,
  type AppDataCreateInput,
  type AppDataDeleteInput,
  type AppDataExecInput,
  type AppDataGetInput,
  type AppDataGetMetadataInput,
  type AppDataGrantProjectInput,
  type AppDataListGrantsInput,
  type AppDataListInput,
  type AppDataMigrateInput,
  type AppDataPreviewRetentionInput,
  type AppDataQueryInput,
  type AppDataRevokeProjectInput,
  type AppDataSetTableVisibilityInput,
  type AppDataSubscribeInput,
  type AppDataTablesInput,
  type AppDataTransactionInput,
  type AppDataUpdateRowInput,
  type ProjectDbApplyRetentionInput,
  type ProjectDbGetMetadataInput,
  type ProjectDbPreviewRetentionInput,
  type ProjectDbSetTableVisibilityInput,
  type ProjectDbTransactionInput,
} from "@t3tools/contracts/bottega";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import type { ProjectDb } from "../../projectDb/ProjectDb.ts";
import type { BaseAccessService } from "../baseAccess/BaseAccessService.ts";
import type { AuthenticatedSession } from "../../auth/EnvironmentAuth.ts";
import type { AppDataService } from "./AppDataService.ts";

const baseVerificationFailure = new ProjectDbError({
  code: "invalid_request",
  message: "Base verification failed.",
});
export const APP_DATA_WS_RPC_TAGS = [
  WS_METHODS.projectDbTransaction,
  WS_METHODS.projectDbSetTableVisibility,
  WS_METHODS.projectDbGetMetadata,
  WS_METHODS.projectDbPreviewRetentionPolicy,
  WS_METHODS.projectDbApplyRetentionPolicy,
  WS_METHODS.baseAccess,
  WS_METHODS.appDataList,
  WS_METHODS.appDataCreate,
  WS_METHODS.appDataGet,
  WS_METHODS.appDataDelete,
  WS_METHODS.appDataQuery,
  WS_METHODS.appDataExec,
  WS_METHODS.appDataTransaction,
  WS_METHODS.appDataUpdateRow,
  WS_METHODS.appDataMigrate,
  WS_METHODS.appDataTables,
  WS_METHODS.appDataSetTableVisibility,
  WS_METHODS.appDataGetMetadata,
  WS_METHODS.appDataPreviewRetentionPolicy,
  WS_METHODS.appDataApplyRetentionPolicy,
  WS_METHODS.appDataListGrants,
  WS_METHODS.appDataGrantProject,
  WS_METHODS.appDataRevokeProject,
  WS_METHODS.appDataSubscribe,
  WS_METHODS.appDataSubscribeLibrary,
] as const;

const appDataUnavailable = () =>
  Effect.fail(
    new ProjectDbError({
      code: "db_error",
      message: "Isolated app data storage is unavailable on this host.",
    }),
  );

export function makeAppDataWsHandlers(deps: {
  readonly projectDb: ProjectDb["Service"];
  readonly session?: AuthenticatedSession;
  readonly baseAccess?: BaseAccessService["Service"] | undefined;
  readonly appData: AppDataService["Service"] | undefined;
}) {
  const { projectDb, appData } = deps;
  const upgrade = () =>
    Effect.fail(
      new ProjectDbError({
        code: "invalid_request",
        message: "Update Bottega to manage scoped Base access.",
      }),
    );
  return {
    [WS_METHODS.projectDbTransaction]: (input: ProjectDbTransactionInput) =>
      projectDb.transaction(input),
    [WS_METHODS.projectDbSetTableVisibility]: (input: ProjectDbSetTableVisibilityInput) =>
      projectDb.setTableVisibility(input),
    [WS_METHODS.projectDbGetMetadata]: (input: ProjectDbGetMetadataInput) =>
      projectDb.getMetadata(input),
    [WS_METHODS.projectDbPreviewRetentionPolicy]: (input: ProjectDbPreviewRetentionInput) =>
      projectDb.previewRetentionPolicy(input),
    [WS_METHODS.projectDbApplyRetentionPolicy]: (input: ProjectDbApplyRetentionInput) =>
      projectDb.applyRetentionPolicy(input),
    [WS_METHODS.baseAccess]: (input: BaseAccessPacket) =>
      deps.session && deps.baseAccess
        ? deps.baseAccess.packet(deps.session, input).pipe(
            // Packet failures must not expose the input, keys or verification details.
            Effect.mapError(() => baseVerificationFailure),
          )
        : upgrade(),
    [WS_METHODS.appDataList]: (input: AppDataListInput) =>
      appData?.list(input) ?? appDataUnavailable(),
    [WS_METHODS.appDataCreate]: (input: AppDataCreateInput) =>
      appData?.create(input) ?? appDataUnavailable(),
    [WS_METHODS.appDataGet]: (input: AppDataGetInput) =>
      appData?.get(input) ?? appDataUnavailable(),
    [WS_METHODS.appDataDelete]: (input: AppDataDeleteInput) =>
      appData?.delete(input) ?? appDataUnavailable(),
    [WS_METHODS.appDataQuery]: (input: AppDataQueryInput) =>
      appData?.query(input) ?? appDataUnavailable(),
    [WS_METHODS.appDataExec]: (input: AppDataExecInput) =>
      appData?.exec(input) ?? appDataUnavailable(),
    [WS_METHODS.appDataTransaction]: (input: AppDataTransactionInput) =>
      appData?.transaction(input) ?? appDataUnavailable(),
    [WS_METHODS.appDataUpdateRow]: (input: AppDataUpdateRowInput) =>
      appData?.updateRow(input) ?? appDataUnavailable(),
    [WS_METHODS.appDataMigrate]: (input: AppDataMigrateInput) =>
      appData?.migrate(input) ?? appDataUnavailable(),
    [WS_METHODS.appDataTables]: (input: AppDataTablesInput) =>
      appData?.tables(input) ?? appDataUnavailable(),
    [WS_METHODS.appDataSetTableVisibility]: (input: AppDataSetTableVisibilityInput) =>
      appData?.setTableVisibility(input) ?? appDataUnavailable(),
    [WS_METHODS.appDataGetMetadata]: (input: AppDataGetMetadataInput) =>
      appData?.getMetadata(input) ?? appDataUnavailable(),
    [WS_METHODS.appDataPreviewRetentionPolicy]: (input: AppDataPreviewRetentionInput) =>
      appData?.previewRetentionPolicy(input) ?? appDataUnavailable(),
    [WS_METHODS.appDataApplyRetentionPolicy]: (input: AppDataApplyRetentionInput) =>
      appData?.applyRetentionPolicy(input) ?? appDataUnavailable(),
    [WS_METHODS.appDataListGrants]: (_input: AppDataListGrantsInput) => upgrade(),
    [WS_METHODS.appDataGrantProject]: (_input: AppDataGrantProjectInput) => upgrade(),
    [WS_METHODS.appDataRevokeProject]: (_input: AppDataRevokeProjectInput) => upgrade(),
    [WS_METHODS.appDataSubscribe]: (input: AppDataSubscribeInput) =>
      appData?.subscribe(input) ?? Stream.empty,
    [WS_METHODS.appDataSubscribeLibrary]: () => appData?.subscribeLibrary() ?? Stream.empty,
  } as const;
}
