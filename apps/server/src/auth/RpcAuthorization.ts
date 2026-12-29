/**
 * [INPUT]: WebSocket method names, request payloads and the client's environment grants.
 * [OUTPUT]: Required scopes and authorization checks for server RPC handlers.
 * [POS]: Enforces the environment's access rules at its WebSocket boundary.
 * [PROTOCOL]: Update this header when making changes.
 */
import { AssetCreateUrlInput } from "@t3tools/contracts/assets";
import {
  authScopeRequiredResponse,
  AuthAccessReadScope,
  AuthSettingsWriteScope,
  AuthProvidersManageScope,
  AuthEnvironmentMaintainScope,
  AuthFilesystemReadScope,
  AuthFilesystemWriteScope,
  AuthDiagnosticsReadScope,
  AuthOrchestrationOperateScope,
  AuthOrchestrationReadScope,
  AuthPreviewOperateScope,
  AuthRelayReadScope,
  AuthRelayWriteScope,
  AuthTerminalOperateScope,
  AuthTerminalReadScope,
  type AuthEnvironmentScope,
  EnvironmentAuthorizationError,
} from "@t3tools/contracts/auth";
import { ProjectMoveExportReadOnlyArchiveInput } from "@t3tools/contracts/bottega";
import {
  CLIENT_GUARDED_RPC_SCOPES,
  clientRpcRequiredScopes,
} from "@t3tools/contracts/clientRpcPermissions";
import type { DeviceListInput } from "@t3tools/contracts/device";
import {
  ORCHESTRATION_V2_WS_METHODS,
  type OrchestrationV2Command,
  type OrchestrationV2ThreadLaunchInput,
} from "@t3tools/contracts/orchestrationV2";
import { ProjectMutation } from "@t3tools/contracts/project";
import { ProviderInstanceMutation } from "@t3tools/contracts/providerInstance";
import { RpcScopeAuthorization, WS_METHODS, WsRpcGroup } from "@t3tools/contracts/rpc";
import { SecretRequestAnswerInput, SecretStorePastedInput } from "@t3tools/contracts/secretRequest";
import {
  ServerSettingsPatch,
  requiredScopesForServerSettingsPatch,
  requiredScopesForProjectMutation,
} from "@t3tools/contracts/settings";
import { containsSecretReference } from "@t3tools/contracts/settingsSecretValue";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Layer from "effect/Layer";
import type * as RpcGroup from "effect/rpc/RpcGroup";
import { isProviderSignOutPrompt } from "../orchestration-v2/CommandPolicy.ts";

type WsRpcMethod = RpcGroup.Rpcs<typeof WsRpcGroup>["_tag"];

export const RPC_REQUIRED_SCOPES = {
  ...CLIENT_GUARDED_RPC_SCOPES,
  [ORCHESTRATION_V2_WS_METHODS.dispatchCommand]: AuthOrchestrationOperateScope,
  [ORCHESTRATION_V2_WS_METHODS.getWorkflowScript]: AuthOrchestrationReadScope,
  [ORCHESTRATION_V2_WS_METHODS.getNativeChildWork]: AuthOrchestrationReadScope,
  [ORCHESTRATION_V2_WS_METHODS.stopWorkflow]: AuthOrchestrationOperateScope,
  [ORCHESTRATION_V2_WS_METHODS.forceStopThread]: AuthOrchestrationOperateScope,
  [ORCHESTRATION_V2_WS_METHODS.getTurnDiff]: AuthOrchestrationReadScope,
  [ORCHESTRATION_V2_WS_METHODS.getFullThreadDiff]: AuthOrchestrationReadScope,
  [ORCHESTRATION_V2_WS_METHODS.searchThreads]: AuthOrchestrationReadScope,
  [ORCHESTRATION_V2_WS_METHODS.searchThread]: AuthOrchestrationReadScope,
  [ORCHESTRATION_V2_WS_METHODS.searchThreadStream]: AuthOrchestrationReadScope,
  [ORCHESTRATION_V2_WS_METHODS.getArchivedShellSnapshot]: AuthOrchestrationReadScope,
  [ORCHESTRATION_V2_WS_METHODS.getThreadFamily]: AuthOrchestrationReadScope,
  [ORCHESTRATION_V2_WS_METHODS.getThreadTitles]: AuthOrchestrationReadScope,
  // bottega: Only aggregate context counts leave the environment.
  [ORCHESTRATION_V2_WS_METHODS.getContextBreakdown]: AuthOrchestrationReadScope,
  [ORCHESTRATION_V2_WS_METHODS.getThreadLinkMetadata]: AuthOrchestrationReadScope,
  [ORCHESTRATION_V2_WS_METHODS.getWorktreeThreadIds]: AuthOrchestrationReadScope,
  [ORCHESTRATION_V2_WS_METHODS.getOlderSettledThreads]: AuthOrchestrationReadScope,
  [ORCHESTRATION_V2_WS_METHODS.getThreadProjection]: AuthOrchestrationReadScope,
  [ORCHESTRATION_V2_WS_METHODS.getTurnItem]: AuthOrchestrationReadScope,
  [ORCHESTRATION_V2_WS_METHODS.launchThread]: AuthOrchestrationOperateScope,
  [ORCHESTRATION_V2_WS_METHODS.subscribeShell]: AuthOrchestrationReadScope,
  [ORCHESTRATION_V2_WS_METHODS.subscribeThread]: AuthOrchestrationReadScope,
  [ORCHESTRATION_V2_WS_METHODS.subscribeCommandOutput]: AuthOrchestrationReadScope,
  [ORCHESTRATION_V2_WS_METHODS.subscribePromptSuggestion]: AuthOrchestrationReadScope,
  [WS_METHODS.projectsMutate]: AuthOrchestrationOperateScope,
  [WS_METHODS.serverProbe]: AuthOrchestrationReadScope,
  [WS_METHODS.serverGetConfig]: AuthOrchestrationReadScope,
  [WS_METHODS.serverGetNpmRelease]: AuthOrchestrationReadScope,
  [WS_METHODS.serverRefreshProviders]: AuthOrchestrationReadScope,
  [WS_METHODS.serverUpdateProvider]: AuthProvidersManageScope,
  [WS_METHODS.providerAuthStart]: AuthProvidersManageScope,
  [WS_METHODS.providerConsumeResetCredit]: AuthProvidersManageScope,
  [WS_METHODS.providerAuthComplete]: AuthProvidersManageScope,
  [WS_METHODS.providerMcpSignInStart]: AuthProvidersManageScope,
  [WS_METHODS.mcpGatewaySignInStart]: AuthProvidersManageScope,
  [WS_METHODS.mcpGatewaySignInComplete]: AuthProvidersManageScope,
  [WS_METHODS.mcpGatewaySignOut]: AuthProvidersManageScope,
  [WS_METHODS.mcpGatewayServers]: AuthOrchestrationReadScope,
  [WS_METHODS.mcpServerIcons]: AuthOrchestrationReadScope,
  [WS_METHODS.providerMcpSignInComplete]: AuthProvidersManageScope,
  [WS_METHODS.chatGptReconnectProfile]: AuthProvidersManageScope,
  [WS_METHODS.chatGptImportProfile]: AuthProvidersManageScope,
  [WS_METHODS.chatGptHandoffSubscribe]: AuthProvidersManageScope,
  [WS_METHODS.providerAuthRespond]: AuthProvidersManageScope,
  [WS_METHODS.providerAuthCancel]: AuthProvidersManageScope,
  [WS_METHODS.providerAuthRemoveMethod]: AuthProvidersManageScope,
  [WS_METHODS.providerAuthLogout]: AuthProvidersManageScope,
  [WS_METHODS.providerAuthSubscribe]: AuthProvidersManageScope,
  [WS_METHODS.providerInstallStart]: AuthProvidersManageScope,
  [WS_METHODS.providerInstallCancel]: AuthProvidersManageScope,
  [WS_METHODS.providerInstallSubscribe]: AuthOrchestrationReadScope,
  [WS_METHODS.providerInstallRemove]: AuthProvidersManageScope,
  [WS_METHODS.serverUpdateServer]: AuthEnvironmentMaintainScope,
  [WS_METHODS.serverUpdateServerWithProgress]: AuthEnvironmentMaintainScope,
  [WS_METHODS.serverCommitDesktopUpdate]: AuthEnvironmentMaintainScope,
  [WS_METHODS.serverUpsertKeybinding]: AuthSettingsWriteScope,
  [WS_METHODS.serverRemoveKeybinding]: AuthSettingsWriteScope,
  [WS_METHODS.serverGetStorageCleanupReport]: AuthOrchestrationReadScope,
  [WS_METHODS.serverGetDatabaseStorage]: AuthOrchestrationReadScope,
  [WS_METHODS.serverGetSettings]: AuthOrchestrationReadScope,
  [WS_METHODS.toolsList]: AuthOrchestrationReadScope,
  // Other agents' configs can name private URLs and commands; only someone who manages agents sees them.
  [WS_METHODS.toolsAgentMcpServers]: AuthProvidersManageScope,
  [WS_METHODS.peerLinksList]: AuthAccessReadScope,
  // Names only, so a client that reads threads can open a linked environment's.
  [WS_METHODS.peerLinksNames]: AuthOrchestrationReadScope,
  // A linked environment's thread is read as this one's own are.
  [WS_METHODS.peerLinksSubscribeThread]: AuthOrchestrationReadScope,
  [WS_METHODS.peerLinksThreadHistoryPage]: AuthOrchestrationReadScope,
  [WS_METHODS.peerLinksThreadItem]: AuthOrchestrationReadScope,
  // Moving a thread drives the linked environment through this one's link.
  [WS_METHODS.threadHandoffOptions]: AuthOrchestrationReadScope,
  [WS_METHODS.threadHandoffStart]: AuthOrchestrationOperateScope,
  [WS_METHODS.threadHandoffCancel]: AuthOrchestrationOperateScope,
  [WS_METHODS.threadHandoffAdopt]: AuthOrchestrationOperateScope,
  [WS_METHODS.serverUpdateSettings]: AuthSettingsWriteScope,
  [WS_METHODS.serverSearchAcpRegistry]: AuthOrchestrationReadScope,
  [WS_METHODS.serverPrepareAcpRegistryAgent]: AuthProvidersManageScope,
  [WS_METHODS.serverUninstallAcpRegistryManagedBinary]: AuthProvidersManageScope,
  [WS_METHODS.serverAcceptAcpRegistryUrlAuth]: AuthProvidersManageScope,
  [WS_METHODS.serverListAcpRegistrySessions]: AuthOrchestrationReadScope,
  [WS_METHODS.serverImportAcpRegistrySession]: AuthOrchestrationOperateScope,
  [WS_METHODS.serverDeleteAcpRegistrySession]: AuthOrchestrationOperateScope,
  [WS_METHODS.serverListAcpRegistryProviders]: AuthOrchestrationReadScope,
  [WS_METHODS.serverGetProviderRuntimeModeLimits]: AuthOrchestrationReadScope,
  [WS_METHODS.serverSetAcpRegistryProvider]: AuthProvidersManageScope,
  [WS_METHODS.serverDisableAcpRegistryProvider]: AuthProvidersManageScope,
  [WS_METHODS.serverLogoutAcpRegistry]: AuthProvidersManageScope,
  [WS_METHODS.serverDiscoverSourceControl]: AuthOrchestrationReadScope,
  [WS_METHODS.serverGetTraceDiagnostics]: AuthDiagnosticsReadScope,
  [WS_METHODS.serverGetProcessDiagnostics]: AuthDiagnosticsReadScope,
  // Thread load balancing reads host load, so it needs thread scope rather than diagnostics scope.
  [WS_METHODS.serverGetHostResources]: AuthOrchestrationReadScope,
  [WS_METHODS.serverGetProcessResourceHistory]: AuthDiagnosticsReadScope,
  [WS_METHODS.serverGetResourceTelemetryHistory]: AuthDiagnosticsReadScope,
  [WS_METHODS.serverRetryResourceTelemetry]: AuthDiagnosticsReadScope,
  [WS_METHODS.serverGetUsageSummary]: AuthDiagnosticsReadScope,
  [WS_METHODS.serverRefreshUsageRates]: AuthDiagnosticsReadScope,
  [WS_METHODS.serverSignalProcess]: AuthEnvironmentMaintainScope,
  [WS_METHODS.serverReportClientActivity]: AuthOrchestrationReadScope,
  [WS_METHODS.scheduledTasksSubscribe]: AuthOrchestrationReadScope,
  [WS_METHODS.homeWidgetsSubscribe]: AuthOrchestrationReadScope,
  [WS_METHODS.workflowsSubscribe]: AuthOrchestrationReadScope,
  [WS_METHODS.workflowsCounts]: AuthOrchestrationReadScope,
  [WS_METHODS.workflowsGet]: AuthOrchestrationReadScope,
  [WS_METHODS.workflowsAbout]: AuthOrchestrationReadScope,
  [WS_METHODS.workflowsGetDefinition]: AuthFilesystemReadScope,
  [WS_METHODS.secretsAnswerRequest]: AuthOrchestrationOperateScope,
  [WS_METHODS.secretsStorePasted]: AuthOrchestrationOperateScope,
  [WS_METHODS.agentFeedbackAnswerRequest]: AuthOrchestrationOperateScope,
  // Delivery logs hold request bodies, so they need the same scope as the URL.
  [WS_METHODS.scheduledTasksListWebhookDeliveries]: AuthOrchestrationOperateScope,
  [WS_METHODS.scheduledTasksGetWebhookDelivery]: AuthOrchestrationOperateScope,
  [WS_METHODS.cloudGetRelayClientStatus]: AuthRelayReadScope,
  [WS_METHODS.cloudInstallRelayClient]: AuthRelayWriteScope,
  [WS_METHODS.pullRequestsList]: AuthOrchestrationReadScope,
  [WS_METHODS.pullRequestsListStats]: AuthOrchestrationReadScope,
  [WS_METHODS.pullRequestsFilterOptions]: AuthOrchestrationReadScope,
  [WS_METHODS.pullRequestsSummary]: AuthOrchestrationReadScope,
  [WS_METHODS.pullRequestsRouting]: AuthOrchestrationReadScope,
  [WS_METHODS.pullRequestsRoutingIdentity]: AuthOrchestrationReadScope,
  [WS_METHODS.pullRequestsStack]: AuthOrchestrationReadScope,
  [WS_METHODS.pullRequestsLinkedThreads]: AuthOrchestrationReadScope,
  [WS_METHODS.pullRequestsDetail]: AuthOrchestrationReadScope,
  [WS_METHODS.issuesList]: AuthOrchestrationReadScope,
  [WS_METHODS.issuesSummaries]: AuthOrchestrationReadScope,
  [WS_METHODS.issuesDetail]: AuthOrchestrationReadScope,
  [WS_METHODS.issuesComments]: AuthOrchestrationReadScope,
  [WS_METHODS.issuesTemplates]: AuthOrchestrationReadScope,
  [WS_METHODS.issuesCandidates]: AuthOrchestrationReadScope,
  [WS_METHODS.issuesLinkedThreads]: AuthOrchestrationReadScope,
  [WS_METHODS.guestShareList]: AuthOrchestrationReadScope,
  [WS_METHODS.issueTrackersList]: AuthOrchestrationReadScope,
  [WS_METHODS.issueTrackersConnect]: AuthSettingsWriteScope,
  [WS_METHODS.issueTrackersBindProject]: AuthSettingsWriteScope,
  [WS_METHODS.pullRequestsPreview]: AuthOrchestrationReadScope,
  [WS_METHODS.pullRequestsChecks]: AuthOrchestrationReadScope,
  [WS_METHODS.pullRequestsActivity]: AuthOrchestrationReadScope,
  [WS_METHODS.pullRequestsArtifacts]: AuthOrchestrationReadScope,
  [WS_METHODS.pullRequestsReviewGuide]: AuthOrchestrationReadScope,
  [WS_METHODS.pullRequestsThreadComments]: AuthOrchestrationReadScope,
  [WS_METHODS.pullRequestsDiffFileContents]: AuthOrchestrationReadScope,
  [WS_METHODS.pullRequestsFilesViewed]: AuthOrchestrationReadScope,
  [WS_METHODS.pullRequestsChangeBreakdown]: AuthOrchestrationReadScope,
  [WS_METHODS.pullRequestsInvalidate]: AuthOrchestrationReadScope,
  [WS_METHODS.pullRequestsReportState]: AuthOrchestrationReadScope,
  [WS_METHODS.pullRequestsSubscribeRefreshes]: AuthOrchestrationReadScope,
  [WS_METHODS.pullRequestsSubscribeLinkedThreadRefreshes]: AuthOrchestrationReadScope,
  [WS_METHODS.pullRequestsReviewerCandidates]: AuthOrchestrationReadScope,
  [WS_METHODS.pullRequestsLabelCandidates]: AuthOrchestrationReadScope,
  [WS_METHODS.sourceControlLookupRepository]: AuthOrchestrationReadScope,
  [WS_METHODS.sourceControlPublishHost]: AuthOrchestrationReadScope,
  [WS_METHODS.sourceControlAppAccess]: AuthOrchestrationReadScope,
  [WS_METHODS.sourceControlStarred]: AuthOrchestrationReadScope,
  [WS_METHODS.subscribeProjectClones]: AuthOrchestrationReadScope,
  [WS_METHODS.projectsListEntries]: AuthFilesystemReadScope,
  [WS_METHODS.projectsListIgnoredFiles]: AuthFilesystemReadScope,
  [WS_METHODS.projectsReadFile]: AuthFilesystemReadScope,
  [WS_METHODS.projectsSearchContents]: AuthFilesystemReadScope,
  [WS_METHODS.projectsSearchEntries]: AuthFilesystemReadScope,
  [WS_METHODS.projectsWriteFile]: AuthFilesystemWriteScope,
  [WS_METHODS.projectsEnsureScratch]: AuthOrchestrationOperateScope,
  [WS_METHODS.projectsCreateNew]: AuthOrchestrationOperateScope,
  // bottega: Read-only sessions may inspect and subscribe, while writes require operate.
  // bottega: Authorize and classify App-specific Base calls independently.
  [WS_METHODS.appDbQuery]: AuthOrchestrationReadScope,
  [WS_METHODS.appDbExec]: AuthOrchestrationOperateScope,
  [WS_METHODS.appDbTransaction]: AuthOrchestrationOperateScope,
  [WS_METHODS.appDbUpdateRow]: AuthOrchestrationOperateScope,
  [WS_METHODS.appDbMigrate]: AuthOrchestrationOperateScope,
  [WS_METHODS.appDbTables]: AuthOrchestrationReadScope,
  [WS_METHODS.appDbSetTableVisibility]: AuthOrchestrationOperateScope,
  [WS_METHODS.appDbGetMetadata]: AuthOrchestrationReadScope,
  [WS_METHODS.appDbPreviewRetentionPolicy]: AuthOrchestrationReadScope,
  [WS_METHODS.appDbApplyRetentionPolicy]: AuthOrchestrationOperateScope,
  [WS_METHODS.appDbSubscribe]: AuthOrchestrationReadScope,
  [WS_METHODS.projectDbQuery]: AuthOrchestrationReadScope,
  [WS_METHODS.projectDbExec]: AuthOrchestrationOperateScope,
  [WS_METHODS.projectDbTransaction]: AuthOrchestrationOperateScope,
  [WS_METHODS.projectDbUpdateRow]: AuthOrchestrationOperateScope,
  [WS_METHODS.projectDbMigrate]: AuthOrchestrationOperateScope,
  [WS_METHODS.projectDbTables]: AuthOrchestrationReadScope,
  [WS_METHODS.projectDbSetTableVisibility]: AuthOrchestrationOperateScope,
  [WS_METHODS.projectDbGetMetadata]: AuthOrchestrationReadScope,
  [WS_METHODS.projectDbPreviewRetentionPolicy]: AuthOrchestrationReadScope,
  [WS_METHODS.projectDbApplyRetentionPolicy]: AuthOrchestrationOperateScope,
  [WS_METHODS.projectDbCreateBlankTable]: AuthOrchestrationOperateScope,
  [WS_METHODS.projectDbRenameTable]: AuthOrchestrationOperateScope,
  [WS_METHODS.projectDbTrashTable]: AuthOrchestrationOperateScope,
  [WS_METHODS.projectDbRestoreTable]: AuthOrchestrationOperateScope,
  [WS_METHODS.projectDbSubscribe]: AuthOrchestrationReadScope,
  // bottega: Isolated App dataset containers follow read and operate scopes.
  [WS_METHODS.appDataList]: AuthOrchestrationReadScope,
  [WS_METHODS.appDataCreate]: AuthOrchestrationOperateScope,
  [WS_METHODS.appDataGet]: AuthOrchestrationReadScope,
  [WS_METHODS.appDataDelete]: AuthOrchestrationOperateScope,
  [WS_METHODS.appDataQuery]: AuthOrchestrationReadScope,
  [WS_METHODS.appDataExec]: AuthOrchestrationOperateScope,
  [WS_METHODS.appDataTransaction]: AuthOrchestrationOperateScope,
  [WS_METHODS.appDataUpdateRow]: AuthOrchestrationOperateScope,
  [WS_METHODS.appDataMigrate]: AuthOrchestrationOperateScope,
  [WS_METHODS.appDataTables]: AuthOrchestrationReadScope,
  [WS_METHODS.appDataSetTableVisibility]: AuthOrchestrationOperateScope,
  [WS_METHODS.appDataGetMetadata]: AuthOrchestrationReadScope,
  [WS_METHODS.appDataPreviewRetentionPolicy]: AuthOrchestrationReadScope,
  [WS_METHODS.appDataApplyRetentionPolicy]: AuthOrchestrationOperateScope,
  // bottega: The service checks the combination required by each encrypted action.
  [WS_METHODS.baseAccess]: AuthOrchestrationReadScope,
  [WS_METHODS.appDataListGrants]: AuthOrchestrationReadScope,
  [WS_METHODS.appDataGrantProject]: AuthOrchestrationOperateScope,
  [WS_METHODS.appDataRevokeProject]: AuthOrchestrationOperateScope,
  [WS_METHODS.appDataSubscribe]: AuthOrchestrationReadScope,
  [WS_METHODS.appDataSubscribeLibrary]: AuthOrchestrationReadScope,
  // bottega: Installed external App package operations follow read and operate scopes.
  // bottega: Project installation changes.
  // bottega: Authorize and classify App-specific Base calls independently.
  [WS_METHODS.installedAppsRecords]: AuthFilesystemReadScope,
  [WS_METHODS.installedAppsRecordsSubscribe]: AuthFilesystemReadScope,
  [WS_METHODS.installedAppsOpenProject]: AuthFilesystemReadScope,
  [WS_METHODS.installedAppsChangeProject]: AuthOrchestrationOperateScope,
  [WS_METHODS.installedAppsList]: AuthOrchestrationReadScope,
  [WS_METHODS.installedAppsGet]: AuthOrchestrationReadScope,
  [WS_METHODS.installedAppsPreviewInstall]: AuthOrchestrationReadScope,
  [WS_METHODS.installedAppsInstall]: AuthOrchestrationOperateScope,
  [WS_METHODS.installedAppsCheckUpdate]: AuthOrchestrationReadScope,
  [WS_METHODS.installedAppsRollback]: AuthOrchestrationOperateScope,
  [WS_METHODS.installedAppsPin]: AuthOrchestrationOperateScope,
  [WS_METHODS.installedAppsUninstall]: AuthOrchestrationOperateScope,
  [WS_METHODS.installedAppsSubscribe]: AuthOrchestrationReadScope,
  // bottega: Open Artifact library follows read, operate, and preview scopes.
  [WS_METHODS.openArtifactsList]: AuthOrchestrationReadScope,
  [WS_METHODS.openArtifactsProjectDesign]: AuthOrchestrationReadScope,
  [WS_METHODS.openArtifactsCreate]: AuthOrchestrationOperateScope,
  [WS_METHODS.openArtifactsUpdate]: AuthOrchestrationOperateScope,
  [WS_METHODS.openArtifactsDelete]: AuthOrchestrationOperateScope,
  [WS_METHODS.openArtifactsRestore]: AuthOrchestrationOperateScope,
  [WS_METHODS.openArtifactsOpen]: AuthPreviewOperateScope,
  // bottega: Match the existing preview operations.
  [WS_METHODS.openArtifactsActivate]: AuthPreviewOperateScope,
  [WS_METHODS.openArtifactsSetToolbar]: AuthPreviewOperateScope,
  [WS_METHODS.openArtifactsResolveChat]: AuthOrchestrationOperateScope,
  [WS_METHODS.openArtifactsSubscribe]: AuthOrchestrationReadScope,
  // bottega: Open Artifact official template browsing, installation, updates, submission, and in-chat card answers.
  [WS_METHODS.openArtifactsTemplatesCatalog]: AuthOrchestrationReadScope,
  [WS_METHODS.openArtifactsTemplatesInstalled]: AuthOrchestrationReadScope,
  [WS_METHODS.openArtifactsTemplatesImage]: AuthOrchestrationReadScope,
  [WS_METHODS.openArtifactsTemplatesPreviewInstall]: AuthOrchestrationOperateScope,
  [WS_METHODS.openArtifactsTemplatesInstall]: AuthOrchestrationOperateScope,
  [WS_METHODS.openArtifactsTemplatesPreviewUpdate]: AuthOrchestrationOperateScope,
  [WS_METHODS.openArtifactsTemplatesApplyUpdate]: AuthOrchestrationOperateScope,
  [WS_METHODS.openArtifactsTemplatesUninstall]: AuthOrchestrationOperateScope,
  [WS_METHODS.openArtifactsTemplatesSubmit]: AuthOrchestrationOperateScope,
  [WS_METHODS.openArtifactsTemplatesSubmissionStatus]: AuthOrchestrationReadScope,
  [WS_METHODS.openArtifactsTemplatesAnswerInstallRequest]: AuthOrchestrationOperateScope,
  // bottega: Space folders and default Design System follow read and operate scopes.
  [WS_METHODS.spaceFoldersList]: AuthOrchestrationReadScope,
  [WS_METHODS.spaceFoldersCreate]: AuthOrchestrationOperateScope,
  [WS_METHODS.spaceFoldersUpdate]: AuthOrchestrationOperateScope,
  [WS_METHODS.spaceFoldersDelete]: AuthOrchestrationOperateScope,
  [WS_METHODS.spaceFoldersMoveItems]: AuthOrchestrationOperateScope,
  [WS_METHODS.spaceFoldersResolveDefaultDesignSystem]: AuthOrchestrationReadScope,
  [WS_METHODS.spaceFoldersSubscribe]: AuthOrchestrationReadScope,
  // bottega: Project move operations separate mutating commands from read-only status/origin queries.
  [WS_METHODS.projectMovePreflight]: AuthOrchestrationOperateScope,
  [WS_METHODS.projectMoveStart]: AuthOrchestrationOperateScope,
  [WS_METHODS.projectMoveCancel]: AuthOrchestrationOperateScope,
  [WS_METHODS.projectMoveRecheck]: AuthOrchestrationOperateScope,
  [WS_METHODS.projectMoveGetStatus]: AuthOrchestrationReadScope,
  [WS_METHODS.projectMoveSubscribe]: AuthOrchestrationReadScope,
  [WS_METHODS.projectMoveListMovedOut]: AuthOrchestrationReadScope,
  [WS_METHODS.projectMoveListOrigins]: AuthOrchestrationReadScope,
  [WS_METHODS.projectMoveExportReadOnlyArchive]: AuthOrchestrationReadScope,
  [WS_METHODS.projectMoveAcceptProposal]: AuthOrchestrationOperateScope,
  [WS_METHODS.projectMoveDeclineProposal]: AuthOrchestrationOperateScope,
  // bottega: In-Place Action Cards separate read/subscribe from human execution.
  [WS_METHODS.actionsListForScope]: AuthOrchestrationReadScope,
  [WS_METHODS.actionsExecute]: AuthOrchestrationOperateScope,
  [WS_METHODS.actionsSubscribe]: AuthOrchestrationReadScope,
  // bottega: Inline Questions separate read/subscribe from mutating ask/cancel/retry/resolve/delete/promote calls.
  [WS_METHODS.inlineQuestionGetDriverReadiness]: AuthOrchestrationReadScope,
  [WS_METHODS.inlineQuestionListSummary]: AuthOrchestrationReadScope,
  [WS_METHODS.inlineQuestionGetDetail]: AuthOrchestrationReadScope,
  [WS_METHODS.inlineQuestionAsk]: AuthOrchestrationOperateScope,
  [WS_METHODS.inlineQuestionCancel]: AuthOrchestrationOperateScope,
  [WS_METHODS.inlineQuestionRetry]: AuthOrchestrationOperateScope,
  [WS_METHODS.inlineQuestionMarkRead]: AuthOrchestrationOperateScope,
  [WS_METHODS.inlineQuestionSetResolved]: AuthOrchestrationOperateScope,
  [WS_METHODS.inlineQuestionDelete]: AuthOrchestrationOperateScope,
  [WS_METHODS.inlineQuestionPromoteToSideChat]: AuthOrchestrationOperateScope,
  [WS_METHODS.inlineQuestionSubscribe]: AuthOrchestrationReadScope,
  [WS_METHODS.appsList]: AuthOrchestrationReadScope,
  // bottega: Grant management and App file access require file scopes.
  [WS_METHODS.appsGetProjectFileAccess]: AuthFilesystemReadScope,
  [WS_METHODS.appsSetProjectFileAccess]: AuthFilesystemWriteScope,
  [WS_METHODS.appsWorkspaceRead]: AuthFilesystemReadScope,
  [WS_METHODS.appsWorkspaceWrite]: AuthFilesystemWriteScope,
  [WS_METHODS.appsGet]: AuthOrchestrationReadScope,
  [WS_METHODS.appsVersions]: AuthOrchestrationReadScope,
  [WS_METHODS.appsMigrationWarnings]: AuthOrchestrationReadScope,
  // bottega: Preflight uses the same scope as structured generation.
  [WS_METHODS.appsResolveAiSelections]: AuthOrchestrationOperateScope,
  [WS_METHODS.appsGetSettings]: AuthOrchestrationReadScope,
  [WS_METHODS.appsAiLog]: AuthOrchestrationReadScope,
  [WS_METHODS.appsSubscribe]: AuthOrchestrationReadScope,
  [WS_METHODS.appsErrors]: AuthOrchestrationReadScope,
  [WS_METHODS.appsReportError]: AuthOrchestrationReadScope,
  [WS_METHODS.shellOpenInEditor]: AuthOrchestrationOperateScope,
  [WS_METHODS.filesystemBrowse]: AuthFilesystemReadScope,
  [WS_METHODS.workspaceListFolders]: AuthFilesystemReadScope,
  // The command text comes out of a file in the project folder.
  [WS_METHODS.workspaceLayoutCommands]: AuthFilesystemReadScope,
  [WS_METHODS.workspaceScanFolders]: AuthFilesystemReadScope,
  [WS_METHODS.workspaceTaskFolder]: AuthFilesystemReadScope,
  [WS_METHODS.filesystemGetMetadata]: AuthFilesystemReadScope,
  [WS_METHODS.agentSessionsScan]: AuthOrchestrationReadScope,
  [WS_METHODS.agentSessionsImport]: AuthOrchestrationOperateScope,
  [WS_METHODS.assetsCreateUrl]: AuthOrchestrationReadScope,
  // bottega: Direct inline HTML reads use the same orchestration read scope as attachment URL mints.
  [WS_METHODS.assetsReadInlineHtml]: AuthOrchestrationReadScope,
  [WS_METHODS.assetsPersistChatAttachments]: AuthOrchestrationOperateScope,
  [WS_METHODS.attachmentsCreateUploadUrl]: AuthOrchestrationOperateScope,
  [WS_METHODS.attachmentsDelete]: AuthOrchestrationOperateScope,
  [WS_METHODS.providerUploadFeedback]: AuthOrchestrationOperateScope,
  [WS_METHODS.mcpAppsCallTool]: AuthOrchestrationOperateScope,
  [WS_METHODS.mcpAppsToolInfo]: AuthOrchestrationReadScope,
  [WS_METHODS.mcpAppsReadResource]: AuthOrchestrationReadScope,
  [WS_METHODS.mcpAppsUpdateModelContext]: AuthOrchestrationOperateScope,
  [WS_METHODS.subscribeVcsStatus]: AuthOrchestrationReadScope,
  [WS_METHODS.subscribeVcsBranch]: AuthOrchestrationReadScope,
  [WS_METHODS.vcsRefreshBranch]: AuthOrchestrationReadScope,
  [WS_METHODS.subscribeWorktreeSetup]: AuthOrchestrationReadScope,
  [WS_METHODS.worktreeSetupCancel]: AuthOrchestrationOperateScope,
  [WS_METHODS.subscribeResourceTelemetry]: AuthDiagnosticsReadScope,
  [WS_METHODS.vcsRefreshStatus]: AuthOrchestrationReadScope,
  [WS_METHODS.gitResolvePullRequest]: AuthOrchestrationReadScope,
  [WS_METHODS.vcsListRefs]: AuthOrchestrationReadScope,
  [WS_METHODS.reviewGetBranchCommits]: AuthFilesystemReadScope,
  [WS_METHODS.reviewGetDiffPreview]: AuthFilesystemReadScope,
  [WS_METHODS.reviewGetDiffFileContents]: AuthFilesystemReadScope,
  [WS_METHODS.terminalOpen]: AuthTerminalOperateScope,
  [WS_METHODS.terminalAttach]: AuthTerminalOperateScope,
  [WS_METHODS.terminalObserve]: AuthTerminalReadScope,
  [WS_METHODS.terminalWrite]: AuthTerminalOperateScope,
  [WS_METHODS.terminalResize]: AuthTerminalOperateScope,
  [WS_METHODS.terminalClear]: AuthTerminalOperateScope,
  [WS_METHODS.terminalClose]: AuthTerminalOperateScope,
  [WS_METHODS.subscribeTerminalMetadata]: AuthTerminalReadScope,
  [WS_METHODS.previewOpen]: AuthPreviewOperateScope,
  // bottega: Resolving an artifact card URL requires the same preview permission as opening it.
  [WS_METHODS.previewResolveArtifact]: AuthPreviewOperateScope,
  [WS_METHODS.previewResize]: AuthPreviewOperateScope,
  [WS_METHODS.previewAdjust]: AuthPreviewOperateScope,
  [WS_METHODS.previewClose]: AuthPreviewOperateScope,
  [WS_METHODS.previewList]: AuthOrchestrationReadScope,
  [WS_METHODS.previewClearProfile]: AuthPreviewOperateScope,
  [WS_METHODS.previewReportProfiles]: AuthPreviewOperateScope,
  [WS_METHODS.previewReportStatus]: AuthPreviewOperateScope,
  [WS_METHODS.previewStopLocalServer]: AuthTerminalOperateScope,
  [WS_METHODS.subscribePreviewEvents]: AuthOrchestrationReadScope,
  [WS_METHODS.subscribeHtmlPreviewTheme]: AuthOrchestrationReadScope,
  [WS_METHODS.subscribeDiscoveredLocalServers]: AuthOrchestrationReadScope,
  [WS_METHODS.deviceConfigure]: AuthSettingsWriteScope,
  [WS_METHODS.deviceTestHost]: AuthSettingsWriteScope,
  [WS_METHODS.deviceEasAccount]: AuthSettingsWriteScope,
  [WS_METHODS.deviceSimlockIdentity]: AuthSettingsWriteScope,
  [WS_METHODS.deviceList]: AuthOrchestrationReadScope,
  [WS_METHODS.deviceOpen]: AuthOrchestrationOperateScope,
  [WS_METHODS.deviceClose]: AuthOrchestrationOperateScope,
  [WS_METHODS.deviceShutdown]: AuthOrchestrationOperateScope,
  // bottega: Deleting a simulator requires operate permission on the environment.
  [WS_METHODS.deviceDelete]: AuthOrchestrationOperateScope,
  // bottega: Inspecting host Android AVD directories is part of Settings → Devices configuration.
  [WS_METHODS.deviceInspectAndroidAvdDirectory]: AuthSettingsWriteScope,
  [WS_METHODS.deviceDetail]: AuthOrchestrationReadScope,
  [WS_METHODS.deviceAction]: AuthOrchestrationOperateScope,
  [WS_METHODS.subscribeDeviceState]: AuthOrchestrationReadScope,
  [WS_METHODS.subscribeServerConfig]: AuthOrchestrationReadScope,
  [WS_METHODS.subscribeServerLifecycle]: AuthOrchestrationReadScope,
  // bottega: Only the current Connect session can receive its check time.
  [WS_METHODS.subscribeConnectChecks]: AuthOrchestrationReadScope,
  [WS_METHODS.subscribeAuthAccess]: AuthAccessReadScope,
} as const satisfies Readonly<Record<WsRpcMethod, AuthEnvironmentScope>>;

export function requiredScopeForRpcMethod(method: string): AuthEnvironmentScope {
  if (!Object.hasOwn(RPC_REQUIRED_SCOPES, method)) {
    throw new Error(`RPC method ${method} has no declared authorization scope.`);
  }
  const requiredScope = RPC_REQUIRED_SCOPES[method as WsRpcMethod];
  if (requiredScope === undefined) {
    throw new Error(`RPC method ${method} has no declared authorization scope.`);
  }
  return requiredScope;
}

export const rpcAuthorizationError = (requiredScope: AuthEnvironmentScope) =>
  new EnvironmentAuthorizationError({
    message: `The authenticated token is missing required scope: ${requiredScope}.`,
    ...authScopeRequiredResponse(requiredScope),
  });

const SettingsUpdate = Schema.Struct({
  patch: ServerSettingsPatch,
  providerInstanceMutation: Schema.optionalKey(ProviderInstanceMutation),
});
// Middleware receives the payload already decoded, so it is checked against the decoded shape.
const decodeSettingsUpdate = Schema.decodeUnknownSync(Schema.toType(SettingsUpdate));

const requiredScopesForSettingsUpdate = (payload: unknown) => {
  const input = decodeSettingsUpdate(payload);
  const scopes = requiredScopesForServerSettingsPatch(input.patch);
  if (input.providerInstanceMutation === undefined) return scopes;
  return Object.values(input.patch).every((value) => value === undefined)
    ? [AuthProvidersManageScope]
    : [...new Set([...scopes, AuthProvidersManageScope])];
};

const decodeProjectMutation = Schema.decodeUnknownSync(ProjectMutation);
const decodeProjectMoveExportReadOnlyArchive = Schema.decodeUnknownSync(
  ProjectMoveExportReadOnlyArchiveInput,
);
const decodeAssetCreateUrlInput = Schema.decodeUnknownSync(AssetCreateUrlInput);
const decodeSecretRequestAnswer = Schema.decodeUnknownSync(SecretRequestAnswerInput);
const decodeSecretStorePasted = Schema.decodeUnknownSync(SecretStorePastedInput);

/**
 * A queued edit that omits `attachments` keeps the queued ones, which a payload cannot show;
 * ThreadMessageIntake.dispatchCommand decides that case.
 */
const sendsProviderSignOutPrompt = (method: string, payload: unknown): boolean => {
  if (method === ORCHESTRATION_V2_WS_METHODS.launchThread) {
    const message = (payload as OrchestrationV2ThreadLaunchInput).initialMessage;
    return message !== undefined && isProviderSignOutPrompt(message);
  }
  if (method !== ORCHESTRATION_V2_WS_METHODS.dispatchCommand) return false;
  const command = payload as OrchestrationV2Command;
  switch (command.type) {
    case "message.dispatch":
      return isProviderSignOutPrompt(command);
    case "queued-run.edit":
      return (
        command.attachments !== undefined &&
        isProviderSignOutPrompt({ text: command.text, attachments: command.attachments })
      );
    case "delegated_task.request":
      return isProviderSignOutPrompt({ text: command.task, attachments: [] });
    default:
      return false;
  }
};

const requiredScopesForRpcCall = (
  method: string,
  payload: unknown,
): ReadonlyArray<AuthEnvironmentScope> => {
  if (method === WS_METHODS.serverRetryResourceTelemetry) {
    return [AuthEnvironmentMaintainScope, AuthDiagnosticsReadScope];
  }
  if (method === WS_METHODS.assetsCreateUrl) {
    const { resource } = decodeAssetCreateUrlInput(payload);
    return [
      resource._tag === "workspace-file" ||
      resource._tag === "media-file" ||
      resource._tag === "draft-workspace-file" ||
      (resource._tag === "native-app-icon" && resource.app._tag === "app-path")
        ? AuthFilesystemReadScope
        : AuthOrchestrationReadScope,
    ];
  }
  if (method === WS_METHODS.serverUpdateSettings) return requiredScopesForSettingsUpdate(payload);
  // bottega: Inspecting host AVD directories reads arbitrary host paths during settings configuration.
  if (method === WS_METHODS.deviceInspectAndroidAvdDirectory) {
    return [AuthSettingsWriteScope, AuthFilesystemReadScope];
  }
  // bottega: Opening an Open Artifact preview also returns library metadata and a signed thumbnail URL.
  if (method === WS_METHODS.openArtifactsOpen) {
    return [AuthPreviewOperateScope, AuthOrchestrationReadScope];
  }
  // These send the credential they are given to a URL the caller names, as a saved setting would.
  if (
    (method === WS_METHODS.deviceSimlockIdentity ||
      method === WS_METHODS.deviceEasAccount ||
      method === WS_METHODS.serverListTextGeneratorModels) &&
    containsSecretReference(payload)
  ) {
    return [AuthSettingsWriteScope, AuthProvidersManageScope];
  }
  // A reference answer has the server read a secret the caller names, as a saved reference does.
  // Typed values can use any field names, so the answer's type decides, not its shape.
  if (
    method === WS_METHODS.secretsAnswerRequest &&
    decodeSecretRequestAnswer(payload).answer.type === "reference"
  ) {
    return [AuthOrchestrationOperateScope, AuthProvidersManageScope];
  }
  if (method === WS_METHODS.secretsStorePasted && "reference" in decodeSecretStorePasted(payload)) {
    return [AuthOrchestrationOperateScope, AuthProvidersManageScope];
  }
  if (method === WS_METHODS.projectsMutate) {
    return requiredScopesForProjectMutation(decodeProjectMutation(payload));
  }
  // bottega: Writing a read-only project move export to a caller-selected host path requires filesystem:write.
  if (method === WS_METHODS.projectMoveExportReadOnlyArchive) {
    return decodeProjectMoveExportReadOnlyArchive(payload).destinationPath !== undefined
      ? [AuthOrchestrationReadScope, AuthFilesystemWriteScope]
      : [AuthOrchestrationReadScope];
  }
  const guarded = clientRpcRequiredScopes(method, payload);
  const scopes = guarded.length > 0 ? guarded : [requiredScopeForRpcMethod(method)];
  return sendsProviderSignOutPrompt(method, payload)
    ? [...scopes, AuthProvidersManageScope]
    : scopes;
};

export const layer = (scopes: ReadonlyArray<AuthEnvironmentScope>) =>
  Layer.succeed(RpcScopeAuthorization)((effect, { rpc, payload }) => {
    const requiredScopes = requiredScopesForRpcCall(rpc._tag, payload);
    const requiredScope = requiredScopes.find((scope) => !scopes.includes(scope));
    if (requiredScope !== undefined) return Effect.fail(rpcAuthorizationError(requiredScope));
    // bottega: No hook observes authorized requests; it existed to count feature use.
    return effect;
  });

/** Retrying can install or restart tools even though ordinary listing is readable. */
export const requiredScopeForDeviceList = (input: DeviceListInput): AuthEnvironmentScope =>
  input.retryHostId || input.updateTool
    ? AuthOrchestrationOperateScope
    : AuthOrchestrationReadScope;
