/**
 * [INPUT]: The environment connection runtime, the project catalog, App RPC schemas, and permission grants.
 * [OUTPUT]: App queries, Base access, typed commands, deleted artifact cleanup and database subscription atoms.
 * [POS]: Shared App state for the sidebar, pages, and iframe bridges.
 * [PROTOCOL]: Update this header when making changes.
 */

import { createAppRpc } from "@t3tools/client-runtime/bottega/app-rpc";
import * as Effect from "effect/Effect";
import { connectionAtomRuntime } from "../../connection/runtime";
import { environmentProjects } from "../../state/projects";
import { forgetDeletedArtifact } from "../panel/closedCardLifecycle";

export { runAppCommand } from "@t3tools/client-runtime/bottega/app-rpc";

export const {
  appList,
  appDetail,
  appChanges,
  installedAppsChanges,
  getProjectFileAccess,
  setProjectFileAccess,
  getAppAccess,
  appErrors,
  pinApp,
  clearAppErrors,
  appVersions,
  restoreApp,
  resolveAiSelections,
  saveAppAiSettings,
  createBlankTable,
  renameTable,
  trashTable,
  restoreTable,
  openArtifactChanges,
  openArtifactList,
  projectDesign,
  createOpenArtifact,
  updateOpenArtifact,
  deleteOpenArtifact: deleteArtifact,
  restoreOpenArtifact,
  activateOpenArtifact,
  openOpenArtifact,
  setOpenArtifactToolbar,
  resolveOpenArtifactChat,
  baseAccess,
  appDataList,
  appDataDelete,
  appDataExec,
  appDataPreviewRetentionPolicy,
  appDataApplyRetentionPolicy,
  appDataChanges,
  installedAppsList,
  installedAppsGet,
  installedAppsGetAccess,
  installedAppsPreviewInstall,
  installedAppsOpenProject,
  installedAppsChangeProject,
  installedAppsInstall,
  installedAppsCheckUpdate,
  installedAppsRollback,
  installedAppsPin,
  installedAppsUninstall,
  openArtifactTemplatesInstalled,
  openArtifactTemplatesCatalog,
  fetchOpenArtifactTemplatesCatalog,
  fetchOpenArtifactTemplateImage,
  previewOpenArtifactTemplateInstall,
  installOpenArtifactTemplate,
  previewOpenArtifactTemplateUpdate,
  applyOpenArtifactTemplateUpdate,
  uninstallOpenArtifactTemplate,
  submitOpenArtifactTemplate,
  getOpenArtifactTemplateSubmissionStatus,
  answerOpenArtifactTemplateInstallRequest,
  bridgeRpc,
} = createAppRpc(connectionAtomRuntime, environmentProjects.projectsAtom);

// Only a successful deletion is authoritative. A partial or offline catalog can omit live cards.
export const deleteOpenArtifact: typeof deleteArtifact = {
  ...deleteArtifact,
  run: (registry, request) =>
    deleteArtifact
      .run(registry, request)
      .pipe(
        Effect.tap(({ deleted }) =>
          Effect.sync(() => forgetDeletedArtifact(request.environmentId, deleted)),
        ),
      ),
};
