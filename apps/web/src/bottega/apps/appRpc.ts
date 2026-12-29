/**
 * [INPUT]: The environment connection runtime, the project catalog, App RPC schemas, and permission grants.
 * [OUTPUT]: App queries, Base access, typed commands, and database subscription atoms.
 * [POS]: Shared App state for the sidebar, pages, and iframe bridges.
 * [PROTOCOL]: Update this header when making changes.
 */

import { createAppRpc } from "@t3tools/client-runtime/bottega/app-rpc";
import { connectionAtomRuntime } from "../../connection/runtime";
import { environmentProjects } from "../../state/projects";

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
  deleteOpenArtifact,
  restoreOpenArtifact,
  activateOpenArtifact,
  openOpenArtifact,
  setOpenArtifactToolbar,
  resolveOpenArtifactChat,
  baseAccess,
  appDataList,
  appDataGet,
  appDataDelete,
  appDataQuery,
  appDataExec,
  appDataTables,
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
