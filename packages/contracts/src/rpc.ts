/**
 * [INPUT]: Domain schemas, typed errors, and Effect RPC.
 * [OUTPUT]: The WebSocket RPC group shared by host and clients.
 * [POS]: Connects wire method names to payloads, results, and authorization errors.
 * [PROTOCOL]: Update this header when making changes.
 */
// bottega: Resolve the target before an app can send a task.
import { ModelSelection } from "./modelSelection.ts";
import {
  OrchestrationV2SearchThreadError,
  OrchestrationV2SearchThreadInput,
  OrchestrationV2SearchThreadResult,
  OrchestrationV2SearchThreadsInput,
  OrchestrationV2SearchThreadsResult,
} from "./orchestrationV2.ts";
import { OrchestrationDispatchCommandError } from "./orchestrationDispatch.ts";
import {
  AgentMcpServers,
  AgentToolsList,
  AgentToolsListError,
  AgentToolsListInput,
} from "./agentTools.ts";
import {
  McpAppCallToolInput,
  McpAppCallToolResult,
  McpAppReadResourceInput,
  McpAppReadResourceResult,
  McpAppRequestError,
  McpAppToolInfo,
  McpAppToolInfoInput,
  McpAppUpdateModelContextInput,
} from "./mcpApps.ts";
import {
  PeerLink,
  PeerLinkClientPairingInput,
  PeerLinkLinkPairingInput,
  PeerLinkClientPairingResult,
  PeerLinkCreateInput,
  PeerLinkError,
  PeerLinkName,
  // bottega: Retry only the retired session even if a replacement is active.
  PeerRevocation,
  PeerLinkRemoveInput,
  PeerLinkRemoveResult,
  PeerLinkRequestAnswerInput,
  PeerLinkRequestError,
  ThreadHandoffError,
  PeerLinkSummary,
  PeerLinkThreadHistoryInput,
  PeerLinkSubscribeThreadInput,
  PeerLinkThreadItemInput,
  PeerLinkThreadReadError,
} from "./peerLink.ts";
import {
  ChatGptReconnectProfileInput,
  ChatGptReconnectProfile,
  ChatGptImportProfileInput,
  ChatGptHandoffInput,
  ChatGptHandoffState,
} from "./providerSetup.ts";
// bottega: Share the App runtime RPC schemas.
import * as Apps from "./bottega.ts";
import * as Schema from "effect/Schema";
import * as Rpc from "effect/rpc/Rpc";
import * as RpcGroup from "effect/rpc/RpcGroup";
import * as RpcMiddleware from "effect/rpc/RpcMiddleware";
import {
  EnvironmentId,
  IsoDateTime,
  NonNegativeInt,
  ProjectId,
  ThreadId,
  TrimmedNonEmptyString,
  TurnItemId,
} from "./baseSchemas.ts";
import { SecretSourceCheckResult } from "./settingsSecretValue.ts";
import { SecretReference } from "./secretReference.ts";
import {
  ProviderAuthCancelInput,
  ProviderAuthCompleteInput,
  ProviderAuthState,
  ProviderAuthStartInput,
  ProviderAuthRemoveMethodInput,
  ProviderAuthRespondInput,
  ProviderInstallCancelInput,
  ProviderInstallState,
  ProviderSetupError,
  ProviderSetupInput,
} from "./providerSetup.ts";

import {
  AcpRegistryAcceptUrlAuthInput,
  AcpRegistryAcceptUrlAuthResult,
  AcpRegistryDeleteSessionInput,
  AcpRegistryDeleteSessionResult,
  AcpRegistryDisableProviderInput,
  AcpRegistryDisableProviderResult,
  AcpRegistryImportSessionInput,
  AcpRegistryImportSessionResult,
  AcpRegistryListSessionsInput,
  AcpRegistryListSessionsResult,
  AcpRegistryListProvidersInput,
  AcpRegistryListProvidersResult,
  AcpRegistryLogoutInput,
  AcpRegistryLogoutResult,
  AcpRegistryManagedBinaryUninstallInput,
  AcpRegistryManagedBinaryUninstallResult,
  AcpRegistryOperationError,
  AcpRegistryPrepareInput,
  AcpRegistryPrepareResult,
  AcpRegistrySearchInput,
  AcpRegistrySearchResult,
  AcpRegistrySetProviderInput,
  AcpRegistrySetProviderResult,
} from "./acpRegistry.ts";
import { ExternalLauncherError, LaunchEditorInput } from "./editor.ts";
// bottega: Connected composers share completed stash entries through the host.
import { SharedStashedPrompt } from "./composerContext.ts";
import { PromptStashError, PromptStashId, PromptStashSaveResult } from "./bottega.ts";
// bottega: Project database RPCs share their payloads with the Base toolkit.
import {
  ProjectDbChanged,
  ProjectDbError,
  ProjectDbExecInput,
  ProjectDbExecResult,
  ProjectDbUpdateRowInput,
  ProjectDbUpdateRowResult,
  ProjectDbMigrateInput,
  ProjectDbMigrateResult,
  ProjectDbQueryInput,
  ProjectDbQueryResult,
  ProjectDbSubscribeInput,
  ProjectDbTablesInput,
  ProjectDbTablesResult,
  // bottega: Resolve persisted Open Artifact cards directly for on-device tunnel viewing.
  PreviewResolveArtifactInput,
  PreviewResolveArtifactResult,
  // bottega: Inspect local Android AVD directory presets and custom paths.
  DeviceInspectAndroidAvdDirectoryInput,
  DeviceInspectAndroidAvdDirectoryResult,
} from "./bottega.ts";
import {
  AuthAccessStreamError,
  AuthAccessStreamEvent,
  EnvironmentAuthorizationError,
} from "./auth.ts";
import { ClientActivityReportInput } from "./background.ts";
import {
  FilesystemGetMetadataInput,
  FilesystemGetMetadataResult,
  FilesystemBrowseInput,
  FilesystemBrowseResult,
  FilesystemBrowseError,
} from "./filesystem.ts";
import {
  WorkspaceFoldersError,
  TaskFolder,
  TaskFolderError,
  WorkspaceAddTaskFolderRepositoryInput,
  WorkspaceApproveLayoutCommandsInput,
  WorkspaceLayoutCommandsInput,
  WorkspaceLayoutCommandsResult,
  WorkspaceListFoldersInput,
  WorkspaceListFoldersResult,
  WorkspaceScanFoldersInput,
  WorkspaceScanFoldersResult,
  WorkspaceTaskFolderInput,
  WorkspaceTaskFolderResult,
} from "./workspaceFolders.ts";
import {
  AgentSessionImportInput,
  AgentSessionImportProjectChangedError,
  AgentSessionImportProjectNotFoundError,
  AgentSessionImportResult,
  AgentSessionScanInput,
  AgentSessionScanResult,
  AgentSessionScanError,
} from "./agentSessions.ts";
import {
  AssetAccessError,
  AssetCreateUrlInput,
  AssetCreateUrlResult,
  AttachmentCreateUploadUrlInput,
  AttachmentCreateUploadUrlResult,
  AttachmentDeleteInput,
  AttachmentUploadSigningKeyError,
} from "./assets.ts";
import {
  PersistChatAttachmentsError,
  PersistChatAttachmentsInput,
  PersistChatAttachmentsResult,
} from "./chatAttachment.ts";
import {
  OrchestrationGetFullThreadDiffError,
  OrchestrationGetTurnDiffError,
} from "./checkpointDiff.ts";
import {
  WorktreeSetupCancelInput,
  WorktreeSetupCancelResult,
  WorktreeSetupStreamEvent,
  WorktreeSetupSubscribeInput,
} from "./worktreeSetup.ts";
import {
  GitActionProgressEvent,
  VcsSwitchRefInput,
  VcsSwitchRefResult,
  GitCommandError,
  VcsCreateRefInput,
  VcsCreateRefResult,
  VcsCreateWorktreeInput,
  VcsCreateWorktreeResult,
  VcsInitInput,
  VcsListRefsInput,
  VcsListRefsResult,
  GitManagerServiceError,
  GitPreparePullRequestThreadInput,
  GitPreparePullRequestThreadResult,
  VcsPullInput,
  GitPullRequestRefInput,
  VcsPullResult,
  VcsRemoveWorktreeInput,
  GitResolvePullRequestResult,
  GitRunStackedActionInput,
  VcsStatusInput,
  VcsBranchStatus,
  VcsStatusSubscriptionInput,
  VcsRefreshStatusResponse,
  VcsStatusStreamEvent,
} from "./git.ts";
import {
  ReviewBranchCommitsInput,
  ReviewBranchCommitsResult,
  ReviewDiffFileContentsInput,
  ReviewDiffFileContentsResult,
  ReviewDiffPreviewError,
  ReviewDiffPreviewInput,
  ReviewDiffPreviewResult,
} from "./review.ts";
import { KeybindingsConfigError } from "./keybindings.ts";
import { OrchestrationSearchThreadsError } from "./threadSearch.ts";
import {
  ProviderMcpSignInCompleteInput,
  ProviderMcpSignInCompleteResult,
  ProviderMcpSignInError,
  ProviderMcpSignInStartInput,
  ProviderMcpSignInStartResult,
  McpGatewayServerInput,
  McpGatewaySignOutInput,
  McpGatewayServers,
  McpGatewayServersInput,
  McpServerIcons,
  McpGatewaySignInCompleteInput,
  McpGatewaySignInStartResult,
  ProviderUploadFeedbackError,
  ProviderUploadFeedbackInput,
  ProviderUploadFeedbackResult,
} from "./provider.ts";
import { ProviderInstanceId, ProviderInstanceMutation } from "./providerInstance.ts";
import {
  IssueCandidates,
  IssueCandidatesInput,
  IssueCommentInput,
  IssueCommentsPage,
  IssueCommentsPageInput,
  IssueCreateInput,
  IssueCreateResult,
  IssueDetail,
  IssueLinkedThreadsResult,
  IssueDetailInput,
  IssueListInput,
  IssueListResult,
  IssueOperationError,
  IssueReactionInput,
  IssueScopeRef,
  IssueSetStateInput,
  IssueSummariesInput,
  IssueSummary,
  IssueTemplateList,
  IssueTrackerBindProjectInput,
  IssueTrackerConnectInput,
  IssueTrackerConnection,
  IssueTrackerConnectionError,
  IssueTrackerConnectionList,
  IssueUnavailableError,
  IssueUpdateInput,
  ThreadIssueKey,
} from "./issue.ts";
import {
  GuestShareCreateError,
  GuestShareCreateInput,
  GuestShareCreateResult,
  GuestShareListResult,
} from "./guestShare.ts";
import { PullRequestReviewGuideResult } from "./pullRequestReviewGuide.ts";
import {
  PullRequestActionInput,
  PullRequestActivity,
  PullRequestArtifacts,
  PullRequestArtifactsInput,
  PullRequestChangeBreakdown,
  PullRequestCommentInput,
  PullRequestCommentUpdateInput,
  PullRequestDetail,
  PullRequestPreview,
  PullRequestChecks,
  PullRequestDiffFileContentsInput,
  PullRequestDiffFileContentsResult,
  PullRequestFilesViewedResult,
  PullRequestInvalidateInput,
  PullRequestRefreshSignal,
  PullRequestReportStateInput,
  PullRequestSubscribeRefreshesInput,
  PullRequestListInput,
  PullRequestListResult,
  PullRequestListStatsInput,
  PullRequestListStatsResult,
  PullRequestFilterOptions,
  PullRequestFilterOptionsInput,
  PullRequestOperationError,
  PullRequestReactionInput,
  PullRequestRef,
  // bottega: Review generation can be pinned to a user-approved service.
  GenerateReviewGuideInput,
  PullRequestRoutingResult,
  PullRequestRoutingIdentityInput,
  PullRequestRoutingIdentityResult,
  PullRequestStack,
  PullRequestLinkedThreadsResult,
  PullRequestSummary,
  PullRequestReviewerCandidateList,
  PullRequestReviewerCandidatesInput,
  PullRequestReviewerRequestInput,
  PullRequestLabelCandidateList,
  PullRequestLabelChangeInput,
  PullRequestSetFilesViewedInput,
  PullRequestSubmitReviewInput,
  PullRequestThreadCommentsInput,
  PullRequestThreadCommentsResult,
  PullRequestThreadReplyInput,
  PullRequestThreadResolutionInput,
  PullRequestUnavailableError,
  PullRequestUpdateInput,
} from "./pullRequest.ts";
import {
  RelayClientInstallFailedError,
  RelayClientInstallProgressEventSchema,
  RelayClientStatusSchema,
} from "./relayClient.ts";
import {
  ORCHESTRATION_V2_WS_METHODS,
  OrchestrationGetWorkflowScriptError,
  OrchestrationV2GetNativeChildWorkError,
  OrchestrationV2StopWorkflowError,
  OrchestrationV2ForceStopThreadError,
  OrchestrationV2DispatchCommandError,
  OrchestrationV2GetShellSnapshotError,
  OrchestrationV2CommandOutputError,
  OrchestrationV2GetThreadProjectionError,
  OrchestrationV2RpcSchemas,
  OrchestrationV2ThreadHistoryPage,
  OrchestrationV2ThreadHandoff,
  OrchestrationV2ThreadLaunchError,
} from "./orchestrationV2.ts";
import {
  ProjectCreateNewInput,
  ProjectCreateNewResult,
  ProjectCreateFromThreadInput,
  ProjectCreateFromThreadResult,
  ProjectEnsureScratchResult,
  ProjectListEntriesError,
  ProjectListEntriesInput,
  ProjectListEntriesResult,
  ProjectListIgnoredFilesInput,
  ProjectListIgnoredFilesResult,
  ProjectReadFileError,
  ProjectReadFileInput,
  ProjectReadFileResult,
  ProjectSearchContentsError,
  ProjectSearchContentsInput,
  ProjectSearchContentsResult,
  ProjectSearchEntriesError,
  ProjectSearchEntriesInput,
  ProjectSearchEntriesResult,
  ProjectWriteFileError,
  ProjectWriteFileInput,
  ProjectWriteFileResult,
} from "./project.ts";
import {
  TerminalAttachInput,
  TerminalObserveInput,
  TerminalAttachStreamEvent,
  TerminalClearInput,
  TerminalCloseInput,
  TerminalError,
  TerminalMetadataStreamEvent,
  TerminalOpenInput,
  TerminalResizeInput,
  TerminalSessionSnapshot,
  TerminalWriteInput,
} from "./terminal.ts";
import {
  DiscoveredLocalServerList,
  ConfiguredLocalServerUrls,
  HtmlPreviewTheme,
  // bottega: Resolve persisted Open Artifact cards directly for on-device tunnel viewing.
  OpenArtifactUnavailableError,
  PreviewCloseInput,
  PreviewError,
  PreviewEvent,
  PreviewListInput,
  PreviewListResult,
  PreviewClearProfileError,
  PreviewClearProfileInput,
  PreviewReportProfilesInput,
  PreviewStopLocalServerError,
  PreviewStopLocalServerInput,
  PreviewOpenInput,
  PreviewReportOffscreenInput,
  PreviewReportStatusInput,
  PreviewResizeInput,
  PreviewAdjustInput,
  PreviewSessionSnapshot,
} from "./preview.ts";
import {
  DeviceActionInput,
  DeviceCloseInput,
  DeviceConfigureInput,
  // bottega: Single-simulator deletion contract.
  DeviceDeleteInput,
  DeviceDeleteResult,
  DeviceDetail,
  DeviceDetailInput,
  DeviceError,
  DeviceListInput,
  SshDeviceHostConfig,
  DeviceEasAccount,
  DeviceEasAccountError,
  DeviceEasAccountInput,
  DeviceSimlockIdentity,
  DeviceSimlockIdentityError,
  DeviceSimlockIdentityInput,
  DeviceHostSummary,
  DeviceOpenInput,
  DeviceServiceState,
  DeviceSession,
  DeviceShutdownInput,
} from "./device.ts";
import {
  ServerConfigStreamEvent,
  DesktopUpdateCommitInput,
  OtlpEndpointCheckInput,
  ServerPrepareTriageError,
  ServerPrepareTriageInput,
  ServerPrepareTriageResult,
  OtlpEndpointCheckResult,
  ServerConfig,
  ServerProviderUpdateError,
  ServerProviderUpdateInput,
  ServerLifecycleStreamEvent,
  ServerRemoveKeybindingInput,
  ServerRemoveKeybindingResult,
  ServerProviderUpdatedPayload,
  ProviderRuntimeModeLimitsInput,
  ProviderRuntimeModeLimitsResult,
  ServerSelfUpdateError,
  ServerNpmRelease,
  ServerNpmReleaseError,
  ServerNpmReleaseInput,
  ServerSelfUpdateInput,
  ServerSelfUpdateProgressEvent,
  ServerSelfUpdateResult,
  ServerTraceDiagnosticsResult,
  ServerProcessDiagnosticsResult,
  ServerProcessResourceHistoryInput,
  ServerProcessResourceHistoryResult,
  ServerSignalProcessInput,
  ServerSignalProcessResult,
  ServerUpsertKeybindingInput,
  ServerUpsertKeybindingResult,
} from "./server.ts";
import {
  HostResourcesSnapshot,
  ResourceTelemetryHistory,
  ResourceTelemetryHistoryInput,
  ResourceTelemetryRetryResult,
  ResourceTelemetrySnapshot,
} from "./resourceTelemetry.ts";
import {
  UsageLimitSourceError,
  ProviderConsumeResetCreditInput,
  ProviderConsumeResetCreditResult,
} from "./providerUsageLimits.ts";
import { UsagePricing, UsageReadError, UsageSummary, UsageSummaryInput } from "./usage.ts";
import {
  StorageCleanupReport,
  DatabaseReclaimError,
  DatabaseStorageStatus,
  ServerSettings,
  ServerSettingsError,
  ServerSettingsUpdateResult,
  ClientServerSettingsPatch,
  ListTextGeneratorModelsInput,
  ListTextGeneratorModelsResult,
  TextGeneratorError,
} from "./settings.ts";
import {
  WorkflowAnswerInput,
  WorkflowRequestError,
  WorkflowDefinitionChangeResult,
  WorkflowDefinitionDeleteInput,
  WorkflowDefinitionFiles,
  WorkflowDefinitionGetInput,
  WorkflowDefinitionSaveInput,
  WorkflowRunCancelInput,
  WorkflowRunDetail,
  WorkflowRunGetInput,
  WorkflowRunResumeInput,
  WorkflowRunsAbout,
  WorkflowRunsAboutInput,
  WorkflowCounts,
  WorkflowRunsUpdate,
  WorkflowRunsSubscribeInput,
} from "./workflow.ts";
import {
  ScheduledTaskDeleteInput,
  ScheduledTaskDeleteResult,
  ScheduledTaskError,
  ScheduledTaskListInput,
  ScheduledTaskListResult,
  ScheduledTaskRunNowInput,
  ScheduledTaskRotateWebhookTokenInput,
  ScheduledTaskListWebhookDeliveriesInput,
  ScheduledTaskListWebhookDeliveriesResult,
  ScheduledTaskGetWebhookDeliveryInput,
  ScheduledTaskGetWebhookDeliveryResult,
  ScheduledTaskRunNowResult,
  ScheduledTaskSetEnabledInput,
  ScheduledTaskUpsertInput,
  ScheduledTaskMutationResult,
} from "./scheduledTask.ts";
import {
  HomeWidgetApplyEditsInput,
  HomeWidgetApplyEditsResult,
  HomeWidgetDeleteInput,
  HomeWidgetDeleteResult,
  HomeWidgetError,
  HomeWidgetListInput,
  HomeWidgetListResult,
} from "./homeWidget.ts";
import {
  SecretRequestAnswerInput,
  SecretRequestError,
  SecretStorePastedInput,
  SecretStorePastedResult,
} from "./secretRequest.ts";
import { AgentFeedbackAnswerInput, AgentFeedbackRequestError } from "./agentFeedback.ts";
import {
  ProjectCloneActionInput,
  ProjectCloneActionResult,
  ProjectCloneListEvent,
  ProjectCloneStartInput,
  ProjectCloneStartResult,
  ProjectCloneSubscribeInput,
} from "./projectClone.ts";
import {
  SourceControlCloneRepositoryInput,
  SourceControlCloneRepositoryResult,
  SourceControlDiscoveryResult,
  SourceControlPublishHostInput,
  SourceControlPublishHostResult,
  SourceControlPublishRepositoryInput,
  SourceControlPublishRepositoryResult,
  SourceControlRepositoryError,
  SourceControlRepositoryInfo,
  SourceControlRepositoryLookupInput,
  SourceControlAppAccess,
  SourceControlAppAccessInput,
  SourceControlStarredInput,
  SourceControlSignInError,
  SourceControlSignInInput,
  SourceControlSignInPrompt,
  SourceControlSignInResult,
} from "./sourceControl.ts";
import { VcsError } from "./vcs.ts";
import { Project, ProjectMutation, ProjectMutationError } from "./project.ts";

export const WS_METHODS = {
  projectsListEntries: "projects.listEntries",
  projectsListIgnoredFiles: "projects.listIgnoredFiles",
  projectsReadFile: "projects.readFile",
  projectsSearchContents: "projects.searchContents",
  projectsSearchEntries: "projects.searchEntries",
  projectsWriteFile: "projects.writeFile",
  projectsMutate: "projects.mutate",
  projectsEnsureScratch: "projects.ensureScratch",
  projectsCreateNew: "projects.createNew",
  projectsCreateFromThread: "projects.createFromThread",
  threadsMoveWorkspace: "threads.moveWorkspace",
  // bottega: The stash belongs to the host across client sessions.
  promptStashSave: "promptStash.save",
  promptStashTake: "promptStash.take",
  promptStashSubscribe: "promptStash.subscribe",
  // bottega: The project database is available through the same authenticated transport.
  // bottega: Route App calls by server-verified document.
  appDbQuery: "appDb.query",
  appDbExec: "appDb.exec",
  appDbTransaction: "appDb.transaction",
  appDbUpdateRow: "appDb.updateRow",
  appDbMigrate: "appDb.migrate",
  appDbTables: "appDb.tables",
  appDbSetTableVisibility: "appDb.setTableVisibility",
  appDbGetMetadata: "appDb.getMetadata",
  appDbPreviewRetentionPolicy: "appDb.previewRetentionPolicy",
  appDbApplyRetentionPolicy: "appDb.applyRetentionPolicy",
  appDbSubscribe: "appDb.subscribe",
  projectDbQuery: "projectDb.query",
  projectDbExec: "projectDb.exec",
  projectDbTransaction: "projectDb.transaction",
  projectDbUpdateRow: "projectDb.updateRow",
  projectDbMigrate: "projectDb.migrate",
  projectDbTables: "projectDb.tables",
  projectDbSetTableVisibility: "projectDb.setTableVisibility",
  projectDbGetMetadata: "projectDb.getMetadata",
  projectDbPreviewRetentionPolicy: "projectDb.previewRetentionPolicy",
  projectDbApplyRetentionPolicy: "projectDb.applyRetentionPolicy",
  projectDbCreateBlankTable: "projectDb.createBlankTable",
  projectDbRenameTable: "projectDb.renameTable",
  projectDbTrashTable: "projectDb.trashTable",
  projectDbRestoreTable: "projectDb.restoreTable",
  projectDbSubscribe: "projectDb.subscribe",
  // bottega: Isolated App dataset containers (appData) independent of user projects.
  appDataList: "appData.list",
  appDataCreate: "appData.create",
  appDataGet: "appData.get",
  appDataDelete: "appData.delete",
  appDataQuery: "appData.query",
  appDataExec: "appData.exec",
  appDataTransaction: "appData.transaction",
  appDataUpdateRow: "appData.updateRow",
  appDataMigrate: "appData.migrate",
  appDataTables: "appData.tables",
  appDataSetTableVisibility: "appData.setTableVisibility",
  appDataGetMetadata: "appData.getMetadata",
  appDataPreviewRetentionPolicy: "appData.previewRetentionPolicy",
  appDataApplyRetentionPolicy: "appData.applyRetentionPolicy",
  // bottega: Client data and approvals are encrypted independently of the route.
  baseAccess: "bottega.baseAccess.v1",
  appDataListGrants: "appData.listGrants",
  appDataGrantProject: "appData.grantProject",
  appDataRevokeProject: "appData.revokeProject",
  appDataSubscribe: "appData.subscribe",
  appDataSubscribeLibrary: "appData.subscribeLibrary",
  // bottega: Official allowlist installed external App packages (projectless).
  // bottega: Project installations have no dataset binding.
  installedAppsRecords: "installedApps.records",
  installedAppsRecordsSubscribe: "installedApps.recordsSubscribe",
  installedAppsOpenProject: "installedApps.openProject",
  installedAppsChangeProject: "installedApps.changeProject",
  installedAppsList: "installedApps.list",
  installedAppsGet: "installedApps.get",
  installedAppsPreviewInstall: "installedApps.previewInstall",
  installedAppsInstall: "installedApps.install",
  installedAppsCheckUpdate: "installedApps.checkUpdate",
  installedAppsRollback: "installedApps.rollback",
  installedAppsPin: "installedApps.pin",
  installedAppsUninstall: "installedApps.uninstall",
  installedAppsSubscribe: "installedApps.subscribe",
  // bottega: Open Artifact library operations shared by Space, sidebar, and MCP.
  openArtifactsList: "openArtifacts.list",
  openArtifactsProjectDesign: "openArtifacts.projectDesign",
  openArtifactsCreate: "openArtifacts.create",
  openArtifactsUpdate: "openArtifacts.update",
  openArtifactsDelete: "openArtifacts.delete",
  openArtifactsRestore: "openArtifacts.restore",
  openArtifactsOpen: "openArtifacts.open",
  // bottega: Report foreground visits without reopening the desktop editor.
  openArtifactsActivate: "openArtifacts.activate",
  openArtifactsSetToolbar: "openArtifacts.setToolbar",
  openArtifactsResolveChat: "openArtifacts.resolveChat",
  openArtifactsSubscribe: "openArtifacts.subscribe",
  // bottega: Open Artifact official templates marketplace, lifecycle, submission, and in-chat install requests.
  openArtifactsTemplatesCatalog: "openArtifacts.templates.catalog",
  openArtifactsTemplatesInstalled: "openArtifacts.templates.installed",
  openArtifactsTemplatesImage: "openArtifacts.templates.image",
  openArtifactsTemplatesPreviewInstall: "openArtifacts.templates.previewInstall",
  openArtifactsTemplatesInstall: "openArtifacts.templates.install",
  openArtifactsTemplatesPreviewUpdate: "openArtifacts.templates.previewUpdate",
  openArtifactsTemplatesApplyUpdate: "openArtifacts.templates.applyUpdate",
  openArtifactsTemplatesUninstall: "openArtifacts.templates.uninstall",
  openArtifactsTemplatesSubmit: "openArtifacts.templates.submit",
  openArtifactsTemplatesSubmissionStatus: "openArtifacts.templates.submissionStatus",
  openArtifactsTemplatesAnswerInstallRequest: "openArtifacts.templates.answerInstallRequest",
  // bottega: Space folders and optional folder default Design System management.
  spaceFoldersList: "spaceFolders.list",
  spaceFoldersCreate: "spaceFolders.create",
  spaceFoldersUpdate: "spaceFolders.update",
  spaceFoldersDelete: "spaceFolders.delete",
  spaceFoldersMoveItems: "spaceFolders.moveItems",
  spaceFoldersResolveDefaultDesignSystem: "spaceFolders.resolveDefaultDesignSystem",
  spaceFoldersSubscribe: "spaceFolders.subscribe",
  // bottega: Cross-machine whole-project move coordination, status, and origin lookup.
  projectMovePreflight: "bottega.projectMove.preflight",
  projectMoveStart: "bottega.projectMove.start",
  projectMoveCancel: "bottega.projectMove.cancel",
  projectMoveRecheck: "bottega.projectMove.recheck",
  projectMoveGetStatus: "bottega.projectMove.getStatus",
  projectMoveSubscribe: "bottega.projectMove.subscribe",
  projectMoveListMovedOut: "bottega.projectMove.listMovedOut",
  projectMoveListOrigins: "bottega.projectMove.listOrigins",
  projectMoveExportReadOnlyArchive: "bottega.projectMove.exportReadOnlyArchive",
  projectMoveAcceptProposal: "bottega.projectMove.acceptProposal",
  projectMoveDeclineProposal: "bottega.projectMove.declineProposal",
  // bottega: Unified In-Place Action Cards registry, execution, and live status stream.
  actionsListForScope: "bottega.actions.listForScope",
  actionsExecute: "bottega.actions.execute",
  actionsSubscribe: "bottega.actions.subscribe",
  // bottega: Inline Questions RPCs and live event stream.
  inlineQuestionGetDriverReadiness: "bottega.inlineQuestion.getDriverReadiness",
  inlineQuestionListSummary: "bottega.inlineQuestion.listSummary",
  inlineQuestionGetDetail: "bottega.inlineQuestion.getDetail",
  inlineQuestionAsk: "bottega.inlineQuestion.ask",
  inlineQuestionCancel: "bottega.inlineQuestion.cancel",
  inlineQuestionRetry: "bottega.inlineQuestion.retry",
  inlineQuestionMarkRead: "bottega.inlineQuestion.markRead",
  inlineQuestionSetResolved: "bottega.inlineQuestion.setResolved",
  inlineQuestionDelete: "bottega.inlineQuestion.delete",
  inlineQuestionPromoteToSideChat: "bottega.inlineQuestion.promoteToSideChat",
  inlineQuestionSubscribe: "bottega.inlineQuestion.subscribe",
  appsList: "apps.list",
  // bottega: Project App file grants and versioned workspace operations.
  appsGetProjectFileAccess: "apps.getProjectFileAccess",
  appsSetProjectFileAccess: "apps.setProjectFileAccess",
  appsWorkspaceRead: "apps.workspaceRead",
  appsWorkspaceWrite: "apps.workspaceWrite",
  appsGet: "apps.get",
  appsPin: "apps.pin",
  appsRemove: "apps.remove",
  appsPublish: "apps.publish",
  appsVersions: "apps.versions",
  appsRestore: "apps.restore",
  appsResolveAiSelections: "apps.resolveAiSelections",
  appsAiCall: "apps.aiCall",
  // bottega: Task consent uses the same app access as launch.
  appsResolveAgent: "apps.resolveAgent",
  appsAgentRun: "apps.agentRun",
  appsGetSettings: "apps.getSettings",
  appsSetSettings: "apps.setSettings",
  appsAiLog: "apps.aiLog",
  appsSubscribe: "apps.subscribe",
  appsReportError: "apps.reportError",
  appsErrors: "apps.errors",
  appsMigrationWarnings: "apps.migrationWarnings",
  appsClearErrors: "apps.clearErrors",
  // bottega: Resolve and search workspace files for App/Base project file fields.
  appsResolveProjectFile: "apps.resolveProjectFile",
  appsSearchProjectFiles: "apps.searchProjectFiles",
  filesPut: "files.put",

  shellOpenInEditor: "shell.openInEditor",

  filesystemBrowse: "filesystem.browse",
  workspaceListFolders: "workspace.listFolders",
  workspaceScanFolders: "workspace.scanFolders",
  workspaceTaskFolder: "workspace.taskFolder",
  workspaceAddTaskFolderRepository: "workspace.addTaskFolderRepository",
  workspaceLayoutCommands: "workspace.layoutCommands",
  workspaceApproveLayoutCommands: "workspace.approveLayoutCommands",
  filesystemGetMetadata: "filesystem.getMetadata",
  agentSessionsScan: "agentSessions.scan",
  agentSessionsImport: "agentSessions.import",
  assetsCreateUrl: "assets.createUrl",
  // bottega: Read small immutable inline HTML renders directly over the compressed RPC socket.
  assetsReadInlineHtml: "assets.readInlineHtml",
  assetsPersistChatAttachments: "assets.persistChatAttachments",
  attachmentsCreateUploadUrl: "attachments.createUploadUrl",
  attachmentsDelete: "attachments.delete",

  mcpAppsCallTool: "mcpApps.callTool",
  mcpAppsToolInfo: "mcpApps.toolInfo",
  mcpAppsReadResource: "mcpApps.readResource",
  mcpAppsUpdateModelContext: "mcpApps.updateModelContext",

  providerUploadFeedback: "provider.uploadFeedback",
  providerMcpSignInStart: "provider.mcpSignIn.start",
  mcpGatewayServers: "mcpGateway.servers",
  mcpServerIcons: "mcpGateway.serverIcons",
  mcpGatewaySignInStart: "mcpGateway.signIn.start",
  mcpGatewaySignInComplete: "mcpGateway.signIn.complete",
  mcpGatewaySignOut: "mcpGateway.signOut",
  providerMcpSignInComplete: "provider.mcpSignIn.complete",
  providerAuthStart: "provider.auth.start",
  providerConsumeResetCredit: "provider.consumeResetCredit",
  providerAuthComplete: "provider.auth.complete",
  chatGptReconnectProfile: "provider.chatgpt.reconnect-profile",
  chatGptImportProfile: "provider.chatgpt.import-profile",
  chatGptHandoffSubscribe: "provider.chatgpt.handoff.subscribe",
  providerAuthRespond: "provider.auth.respond",
  providerAuthCancel: "provider.auth.cancel",
  providerAuthRemoveMethod: "provider.auth.removeMethod",
  providerAuthLogout: "provider.auth.logout",
  providerAuthSubscribe: "provider.auth.subscribe",
  providerInstallStart: "provider.install.start",
  providerInstallCancel: "provider.install.cancel",
  providerInstallSubscribe: "provider.install.subscribe",
  providerInstallRemove: "provider.install.remove",

  vcsPull: "vcs.pull",
  vcsRefreshStatus: "vcs.refreshStatus",
  vcsListRefs: "vcs.listRefs",
  vcsCreateWorktree: "vcs.createWorktree",
  vcsRemoveWorktree: "vcs.removeWorktree",
  vcsCreateRef: "vcs.createRef",
  vcsSwitchRef: "vcs.switchRef",
  vcsInit: "vcs.init",

  gitRunStackedAction: "git.runStackedAction",
  gitResolvePullRequest: "git.resolvePullRequest",
  gitPreparePullRequestThread: "git.preparePullRequestThread",

  reviewGetBranchCommits: "review.getBranchCommits",
  reviewGetDiffPreview: "review.getDiffPreview",
  reviewGetDiffFileContents: "review.getDiffFileContents",

  terminalOpen: "terminal.open",
  terminalAttach: "terminal.attach",
  terminalObserve: "terminal.observe",
  terminalWrite: "terminal.write",
  terminalResize: "terminal.resize",
  terminalClear: "terminal.clear",
  terminalClose: "terminal.close",

  previewOpen: "preview.open",
  // bottega: Resolve a persisted Open Artifact card URL for direct on-device tunnel viewing.
  previewResolveArtifact: "preview.resolveArtifact",
  previewResize: "preview.resize",
  previewAdjust: "preview.adjust",
  previewClose: "preview.close",
  previewList: "preview.list",
  previewClearProfile: "preview.clearProfile",
  previewReportProfiles: "preview.reportProfiles",
  previewReportStatus: "preview.reportStatus",
  previewStopLocalServer: "preview.stopLocalServer",

  deviceConfigure: "device.configure",
  deviceList: "device.list",
  deviceTestHost: "device.testHost",
  deviceEasAccount: "device.easAccount",
  deviceSimlockIdentity: "device.simlockIdentity",
  deviceOpen: "device.open",
  deviceClose: "device.close",
  deviceShutdown: "device.shutdown",
  // bottega: Permanently delete a local simulator or emulator.
  deviceDelete: "device.delete",
  // bottega: Inspect local Android AVD directory presets and custom paths.
  deviceInspectAndroidAvdDirectory: "device.inspectAndroidAvdDirectory",
  deviceDetail: "device.detail",
  deviceAction: "device.action",

  serverProbe: "server.probe",
  serverGetConfig: "server.getConfig",
  serverGetNpmRelease: "server.getNpmRelease",
  serverRefreshProviders: "server.refreshProviders",
  toolsList: "tools.list",
  toolsAgentMcpServers: "tools.agentMcpServers",
  serverGetProviderRuntimeModeLimits: "server.getProviderRuntimeModeLimits",
  serverUpdateProvider: "server.updateProvider",
  serverUpdateServer: "server.updateServer",
  serverUpdateServerWithProgress: "server.updateServerWithProgress",
  serverCommitDesktopUpdate: "server.commitDesktopUpdate",
  serverUpsertKeybinding: "server.upsertKeybinding",
  serverRemoveKeybinding: "server.removeKeybinding",
  serverRunStorageCleanup: "server.runStorageCleanup",
  serverGetStorageCleanupReport: "server.getStorageCleanupReport",
  serverGetDatabaseStorage: "server.getDatabaseStorage",
  serverReclaimDatabaseSpace: "server.reclaimDatabaseSpace",
  peerLinksList: "peerLinks.list",
  peerLinksNames: "peerLinks.names",
  threadHandoffOptions: "threadHandoff.options",
  threadHandoffStart: "threadHandoff.start",
  threadHandoffCancel: "threadHandoff.cancel",
  threadHandoffAdopt: "threadHandoff.adopt",
  // bottega: Refresh the saved routes independently of pairing.
  peerLinksUpdateRoutes: "peerLinks.updateRoutes",
  peerLinksLink: "peerLinks.link",
  peerLinksUnlink: "peerLinks.unlink",
  // bottega: older servers must never interpret a delayed receipt as an unlink.
  peerLinksRevokeRetired: "peerLinks.revokeRetired",
  peerLinksConfirmRevocation: "peerLinks.confirmRevocation",
  peerLinksAnswerRequest: "peerLinks.answerRequest",
  peerLinksSubscribeThread: "peerLinks.subscribeThread",
  peerLinksThreadHistoryPage: "peerLinks.threadHistoryPage",
  peerLinksThreadItem: "peerLinks.threadItem",
  peerLinksPairClient: "peerLinks.pairClient",
  peerLinksPairLink: "peerLinks.pairLink",
  serverGetSettings: "server.getSettings",
  serverUpdateSettings: "server.updateSettings",
  serverDiscoverSourceControl: "server.discoverSourceControl",
  serverCheckSecretSource: "server.checkSecretSource",
  serverSearchAcpRegistry: "server.searchAcpRegistry",
  serverPrepareAcpRegistryAgent: "server.prepareAcpRegistryAgent",
  serverUninstallAcpRegistryManagedBinary: "server.uninstallAcpRegistryManagedBinary",
  serverAcceptAcpRegistryUrlAuth: "server.acceptAcpRegistryUrlAuth",
  serverListAcpRegistrySessions: "server.listAcpRegistrySessions",
  serverImportAcpRegistrySession: "server.importAcpRegistrySession",
  serverDeleteAcpRegistrySession: "server.deleteAcpRegistrySession",
  serverListAcpRegistryProviders: "server.listAcpRegistryProviders",
  serverSetAcpRegistryProvider: "server.setAcpRegistryProvider",
  serverDisableAcpRegistryProvider: "server.disableAcpRegistryProvider",
  serverLogoutAcpRegistry: "server.logoutAcpRegistry",
  serverGetTraceDiagnostics: "server.getTraceDiagnostics",
  serverGetProcessDiagnostics: "server.getProcessDiagnostics",
  serverGetHostResources: "server.getHostResources",
  serverGetProcessResourceHistory: "server.getProcessResourceHistory",
  serverGetResourceTelemetryHistory: "server.getResourceTelemetryHistory",
  serverRetryResourceTelemetry: "server.retryResourceTelemetry",
  serverCheckOtlpEndpoint: "server.checkOtlpEndpoint",
  serverListTextGeneratorModels: "server.listTextGeneratorModels",
  serverPrepareTriage: "server.prepareTriage",
  serverSignalProcess: "server.signalProcess",
  serverReportClientActivity: "server.reportClientActivity",
  serverGetUsageSummary: "server.getUsageSummary",
  serverRefreshUsageRates: "server.refreshUsageRates",

  workflowsSubscribe: "workflows.subscribe",
  workflowsCounts: "workflows.counts",
  workflowsGet: "workflows.get",
  workflowsAbout: "workflows.about",
  workflowsAnswer: "workflows.answer",
  workflowsResume: "workflows.resume",
  workflowsCancel: "workflows.cancel",
  workflowsGetDefinition: "workflows.getDefinition",
  workflowsSaveDefinition: "workflows.saveDefinition",
  workflowsDeleteDefinition: "workflows.deleteDefinition",

  scheduledTasksSubscribe: "scheduledTasks.subscribe",
  homeWidgetsSubscribe: "homeWidgets.subscribe",
  homeWidgetsDelete: "homeWidgets.delete",
  homeWidgetsApplyEdits: "homeWidgets.applyEdits",
  scheduledTasksUpsert: "scheduledTasks.upsert",
  scheduledTasksSetEnabled: "scheduledTasks.setEnabled",
  scheduledTasksDelete: "scheduledTasks.delete",
  scheduledTasksRunNow: "scheduledTasks.runNow",
  scheduledTasksRotateWebhookToken: "scheduledTasks.rotateWebhookToken",
  secretsAnswerRequest: "secrets.answerRequest",
  secretsStorePasted: "secrets.storePasted",
  agentFeedbackAnswerRequest: "agentFeedback.answerRequest",
  guestShareCreate: "guestShare.create",
  guestShareList: "guestShare.list",
  scheduledTasksListWebhookDeliveries: "scheduledTasks.listWebhookDeliveries",
  scheduledTasksGetWebhookDelivery: "scheduledTasks.getWebhookDelivery",

  cloudGetRelayClientStatus: "cloud.getRelayClientStatus",
  cloudInstallRelayClient: "cloud.installRelayClient",

  pullRequestsList: "pullRequests.list",
  pullRequestsListStats: "pullRequests.listStats",
  pullRequestsFilterOptions: "pullRequests.filterOptions",
  pullRequestsSummary: "pullRequests.summary",
  pullRequestsRouting: "pullRequests.routing",
  pullRequestsRoutingIdentity: "pullRequests.routingIdentity",
  pullRequestsStack: "pullRequests.stack",
  pullRequestsLinkedThreads: "pullRequests.linkedThreads",
  pullRequestsDetail: "pullRequests.detail",
  pullRequestsPreview: "pullRequests.preview",
  pullRequestsChecks: "pullRequests.checks",
  pullRequestsActivity: "pullRequests.activity",
  pullRequestsArtifacts: "pullRequests.artifacts",
  pullRequestsReviewGuide: "pullRequests.reviewGuide",
  pullRequestsGenerateReviewGuide: "pullRequests.generateReviewGuide",
  pullRequestsThreadComments: "pullRequests.threadComments",
  pullRequestsDiffFileContents: "pullRequests.diffFileContents",
  pullRequestsFilesViewed: "pullRequests.filesViewed",
  pullRequestsChangeBreakdown: "pullRequests.changeBreakdown",
  pullRequestsSetFilesViewed: "pullRequests.setFilesViewed",
  pullRequestsRunAction: "pullRequests.runAction",
  pullRequestsUpdate: "pullRequests.update",
  pullRequestsComment: "pullRequests.comment",
  pullRequestsUpdateComment: "pullRequests.updateComment",
  pullRequestsSubmitReview: "pullRequests.submitReview",
  pullRequestsReplyToThread: "pullRequests.replyToThread",
  pullRequestsSetThreadResolution: "pullRequests.setThreadResolution",
  pullRequestsSetReaction: "pullRequests.setReaction",
  pullRequestsInvalidate: "pullRequests.invalidate",
  pullRequestsReportState: "pullRequests.reportState",
  pullRequestsSubscribeRefreshes: "pullRequests.subscribeRefreshes",
  pullRequestsSubscribeLinkedThreadRefreshes: "pullRequests.subscribeLinkedThreadRefreshes",
  pullRequestsReviewerCandidates: "pullRequests.reviewerCandidates",
  pullRequestsRequestReviewers: "pullRequests.requestReviewers",
  pullRequestsLabelCandidates: "pullRequests.labelCandidates",
  pullRequestsSetLabels: "pullRequests.setLabels",

  // Issue tracking methods
  issuesList: "issues.list",
  issuesDetail: "issues.detail",
  issuesSummaries: "issues.summaries",
  issuesComments: "issues.comments",
  issuesTemplates: "issues.templates",
  issuesCandidates: "issues.candidates",
  issuesCreate: "issues.create",
  issuesComment: "issues.comment",
  issuesUpdate: "issues.update",
  issuesSetState: "issues.setState",
  issuesReact: "issues.react",
  issuesLinkedThreads: "issues.linkedThreads",
  issueTrackersList: "issueTrackers.list",
  issueTrackersConnect: "issueTrackers.connect",
  issueTrackersBindProject: "issueTrackers.bindProject",

  sourceControlLookupRepository: "sourceControl.lookupRepository",
  sourceControlCloneRepository: "sourceControl.cloneRepository",
  sourceControlPublishRepository: "sourceControl.publishRepository",
  sourceControlPublishHost: "sourceControl.publishHost",
  sourceControlSignInStart: "sourceControl.signInStart",
  sourceControlSignInWait: "sourceControl.signInWait",
  sourceControlSignInCancel: "sourceControl.signInCancel",
  sourceControlAppAccess: "sourceControl.appAccess",
  sourceControlStarred: "sourceControl.starred",
  sourceControlStar: "sourceControl.star",
  projectCloneStart: "projectClone.start",
  projectCloneCancel: "projectClone.cancel",
  projectCloneRetry: "projectClone.retry",
  subscribeProjectClones: "subscribeProjectClones",

  subscribeVcsStatus: "subscribeVcsStatus",
  subscribeVcsBranch: "subscribeVcsBranch",
  vcsRefreshBranch: "vcs.refreshBranch",
  subscribeWorktreeSetup: "subscribeWorktreeSetup",
  worktreeSetupCancel: "worktreeSetup.cancel",
  subscribeTerminalMetadata: "subscribeTerminalMetadata",
  subscribePreviewEvents: "subscribePreviewEvents",
  subscribeHtmlPreviewTheme: "subscribeHtmlPreviewTheme",
  subscribeDiscoveredLocalServers: "subscribeDiscoveredLocalServers",
  subscribeDeviceState: "subscribeDeviceState",
  subscribeServerConfig: "subscribeServerConfig",
  subscribeServerLifecycle: "subscribeServerLifecycle",
  // bottega: A capped Connect credential can wait on its own socket.
  subscribeConnectChecks: "bottega.connect.subscribeChecks",
  subscribeAuthAccess: "subscribeAuthAccess",
  subscribeResourceTelemetry: "subscribeResourceTelemetry",
} as const;

const WsServerUpsertKeybindingRpc = Rpc.make(WS_METHODS.serverUpsertKeybinding, {
  payload: ServerUpsertKeybindingInput,
  success: ServerUpsertKeybindingResult,
  error: Schema.Union([KeybindingsConfigError, EnvironmentAuthorizationError]),
});

const WsServerRemoveKeybindingRpc = Rpc.make(WS_METHODS.serverRemoveKeybinding, {
  payload: ServerRemoveKeybindingInput,
  success: ServerRemoveKeybindingResult,
  error: Schema.Union([KeybindingsConfigError, EnvironmentAuthorizationError]),
});

const WsServerProbeRpc = Rpc.make(WS_METHODS.serverProbe, {
  payload: Schema.Struct({}),
  success: Schema.Struct({
    serverTime: Schema.optionalKey(IsoDateTime),
  }),
  error: EnvironmentAuthorizationError,
});

const WsServerGetConfigRpc = Rpc.make(WS_METHODS.serverGetConfig, {
  payload: Schema.Struct({}),
  success: ServerConfig,
  error: Schema.Union([KeybindingsConfigError, ServerSettingsError, EnvironmentAuthorizationError]),
});

export const WsServerRefreshProvidersRpc = Rpc.make(WS_METHODS.serverRefreshProviders, {
  payload: Schema.Struct({
    instanceId: Schema.optional(ProviderInstanceId),
    cwd: Schema.optional(TrimmedNonEmptyString),
    fresh: Schema.optional(Schema.Boolean),
    /** Bypass model caches; explicit rediscovery may open sessions, background refreshes must not. */
    refreshModels: Schema.optional(Schema.Boolean),
    /**
     * A model picker opened: refetch a model manifest older than a few minutes and probe providers
     * only when it changed. The other fields are ignored and the config stream carries the result.
     */
    modelCatalogOnly: Schema.optional(Schema.Boolean),
    /**
     * Usage limits view refreshed: refresh usage limit sources and provider usage limits in
     * parallel without full provider health checks, PATH/maintenance lookups, or model discovery.
     * The config stream carries the result. Set `fresh` only for a user's refresh, so providers
     * that read limits at most once per interval, such as Antigravity, read again now.
     */
    limitsOnly: Schema.optional(Schema.Boolean),
    /** Read secret references again; unlocking a vault can prompt on the host, so only explicit user refreshes ask. */
    reloadSecrets: Schema.optional(Schema.Boolean),
    /**
     * Reply without snapshots, or with only the requested instance's cwd snapshot. Snapshots then
     * reach the client only through these replies, so another client's scan shows on its next
     * refresh, at most one TTL later.
     */
    workspaceSnapshotsOnDemand: Schema.optional(Schema.Boolean),
    /** As on `subscribeServerConfig`: add /usage-limits to the replied snapshot. */
    usageLimitsCommand: Schema.optional(Schema.Boolean),
    /** As on `subscribeServerConfig`: a failed cwd scan replies with the machine catalog as a pending snapshot. */
    providerCatalogsOnDemand: Schema.optional(Schema.Boolean),
    /**
     * Reply with no providers; the config stream carries the result. For callers that only wait
     * for the refresh. Ignored with `instanceId` and `cwd`, whose reply is the snapshot.
     */
    omitProviders: Schema.optional(Schema.Boolean),
    /**
     * With `providerCatalogsOnDemand`, a cwd reply also carries the machine slash command names
     * and skills with their `catalogDigest`. Sent by a client whose held lists are not current.
     */
    machineCatalog: Schema.optional(Schema.Boolean),
    // bottega: First-run onboarding detects locally installed CLIs for unconfigured default-disabled providers and enables them before probing.
    discoverInstalled: Schema.optional(Schema.Boolean),
  }),
  success: ServerProviderUpdatedPayload,
  error: Schema.Union([EnvironmentAuthorizationError, ProviderSetupError]),
});

const WsServerGetProviderRuntimeModeLimitsRpc = Rpc.make(
  WS_METHODS.serverGetProviderRuntimeModeLimits,
  {
    payload: ProviderRuntimeModeLimitsInput,
    success: ProviderRuntimeModeLimitsResult,
    error: EnvironmentAuthorizationError,
  },
);

const WsServerUpdateProviderRpc = Rpc.make(WS_METHODS.serverUpdateProvider, {
  payload: ServerProviderUpdateInput,
  success: ServerProviderUpdatedPayload,
  error: Schema.Union([ServerProviderUpdateError, EnvironmentAuthorizationError]),
});

const ProviderSetupRpcError = Schema.Union([ProviderSetupError, EnvironmentAuthorizationError]);

const WsProviderConsumeResetCreditRpc = Rpc.make(WS_METHODS.providerConsumeResetCredit, {
  payload: ProviderConsumeResetCreditInput,
  success: ProviderConsumeResetCreditResult,
  error: Schema.Union([ProviderSetupError, UsageLimitSourceError, EnvironmentAuthorizationError]),
});

const WsProviderAuthStartRpc = Rpc.make(WS_METHODS.providerAuthStart, {
  payload: ProviderAuthStartInput,
  success: ProviderAuthState,
  error: ProviderSetupRpcError,
});

const WsProviderAuthRespondRpc = Rpc.make(WS_METHODS.providerAuthRespond, {
  payload: ProviderAuthRespondInput,
  success: ProviderAuthState,
  error: ProviderSetupRpcError,
});

const WsProviderAuthCompleteRpc = Rpc.make(WS_METHODS.providerAuthComplete, {
  payload: ProviderAuthCompleteInput,
  success: ProviderAuthState,
  error: ProviderSetupRpcError,
});

const WsChatGptReconnectProfileRpc = Rpc.make(WS_METHODS.chatGptReconnectProfile, {
  payload: ChatGptReconnectProfileInput,
  success: Schema.NullOr(ChatGptReconnectProfile),
  error: ProviderSetupRpcError,
});
const WsChatGptImportProfileRpc = Rpc.make(WS_METHODS.chatGptImportProfile, {
  payload: ChatGptImportProfileInput,
  success: ProviderAuthState,
  error: ProviderSetupRpcError,
});
const WsChatGptHandoffSubscribeRpc = Rpc.make(WS_METHODS.chatGptHandoffSubscribe, {
  payload: ChatGptHandoffInput,
  success: ChatGptHandoffState,
  error: ProviderSetupRpcError,
  stream: true,
});

const WsProviderAuthCancelRpc = Rpc.make(WS_METHODS.providerAuthCancel, {
  payload: ProviderAuthCancelInput,
  success: ProviderAuthState,
  error: ProviderSetupRpcError,
});

const WsProviderAuthRemoveMethodRpc = Rpc.make(WS_METHODS.providerAuthRemoveMethod, {
  payload: ProviderAuthRemoveMethodInput,
  success: ProviderAuthState,
  error: ProviderSetupRpcError,
});

const WsProviderAuthLogoutRpc = Rpc.make(WS_METHODS.providerAuthLogout, {
  payload: ProviderSetupInput,
  success: ProviderAuthState,
  error: ProviderSetupRpcError,
});

const WsProviderAuthSubscribeRpc = Rpc.make(WS_METHODS.providerAuthSubscribe, {
  payload: ProviderSetupInput,
  success: ProviderAuthState,
  error: ProviderSetupRpcError,
  stream: true,
});

const WsProviderInstallStartRpc = Rpc.make(WS_METHODS.providerInstallStart, {
  payload: ProviderSetupInput,
  success: ProviderInstallState,
  error: ProviderSetupRpcError,
});

const WsProviderInstallCancelRpc = Rpc.make(WS_METHODS.providerInstallCancel, {
  payload: ProviderInstallCancelInput,
  success: ProviderInstallState,
  error: ProviderSetupRpcError,
});

const WsProviderInstallSubscribeRpc = Rpc.make(WS_METHODS.providerInstallSubscribe, {
  payload: ProviderSetupInput,
  success: ProviderInstallState,
  error: ProviderSetupRpcError,
  stream: true,
});

const WsProviderInstallRemoveRpc = Rpc.make(WS_METHODS.providerInstallRemove, {
  payload: ProviderSetupInput,
  success: ProviderInstallState,
  error: ProviderSetupRpcError,
});

const WsServerGetNpmReleaseRpc = Rpc.make(WS_METHODS.serverGetNpmRelease, {
  payload: ServerNpmReleaseInput,
  success: Schema.NullOr(ServerNpmRelease),
  error: Schema.Union([ServerNpmReleaseError, EnvironmentAuthorizationError]),
});

const WsServerUpdateServerRpc = Rpc.make(WS_METHODS.serverUpdateServer, {
  payload: ServerSelfUpdateInput,
  success: ServerSelfUpdateResult,
  error: Schema.Union([ServerSelfUpdateError, EnvironmentAuthorizationError]),
});

const WsServerUpdateServerWithProgressRpc = Rpc.make(WS_METHODS.serverUpdateServerWithProgress, {
  payload: ServerSelfUpdateInput,
  success: ServerSelfUpdateProgressEvent,
  error: Schema.Union([ServerSelfUpdateError, EnvironmentAuthorizationError]),
  stream: true,
});

const WsServerCommitDesktopUpdateRpc = Rpc.make(WS_METHODS.serverCommitDesktopUpdate, {
  payload: DesktopUpdateCommitInput,
  success: ServerSelfUpdateResult,
  error: Schema.Union([ServerSelfUpdateError, EnvironmentAuthorizationError]),
});

const WsToolsListRpc = Rpc.make(WS_METHODS.toolsList, {
  payload: AgentToolsListInput,
  success: AgentToolsList,
  error: Schema.Union([AgentToolsListError, ServerSettingsError, EnvironmentAuthorizationError]),
});

/** Servers the environment's agents load from their own configs, ready to add to Bottega's list. */
const WsToolsAgentMcpServersRpc = Rpc.make(WS_METHODS.toolsAgentMcpServers, {
  payload: Schema.Struct({}),
  success: AgentMcpServers,
  error: EnvironmentAuthorizationError,
});

const WsServerRunStorageCleanupRpc = Rpc.make(WS_METHODS.serverRunStorageCleanup, {
  payload: Schema.Struct({}),
  success: StorageCleanupReport,
  error: Schema.Union([ServerSettingsError, EnvironmentAuthorizationError]),
});
const WsServerGetStorageCleanupReportRpc = Rpc.make(WS_METHODS.serverGetStorageCleanupReport, {
  payload: Schema.Struct({}),
  success: Schema.NullOr(StorageCleanupReport),
  stream: true,
  error: EnvironmentAuthorizationError,
});

const WsServerGetDatabaseStorageRpc = Rpc.make(WS_METHODS.serverGetDatabaseStorage, {
  payload: Schema.Struct({}),
  success: Schema.NullOr(DatabaseStorageStatus),
  stream: true,
  error: EnvironmentAuthorizationError,
});

const ThreadHandoffProjectChoice = Schema.Struct({
  id: Project.fields.id,
  title: Project.fields.title,
  workspaceRoot: Project.fields.workspaceRoot,
});
export type ThreadHandoffProjectChoice = typeof ThreadHandoffProjectChoice.Type;

const ThreadHandoffOption = Schema.Struct({
  environmentId: EnvironmentId,
  label: Schema.String,
  projectId: Schema.NullOr(ProjectId),
  reason: Schema.NullOr(Schema.String),
  projectSelectionRequired: Schema.optionalKey(Schema.Boolean),
  projectChoices: Schema.optionalKey(Schema.Array(ThreadHandoffProjectChoice)),
});
export type ThreadHandoffOption = typeof ThreadHandoffOption.Type;

const WsThreadHandoffOptionsRpc = Rpc.make(WS_METHODS.threadHandoffOptions, {
  payload: Schema.Struct({ threadId: ThreadId }),
  success: Schema.Struct({
    options: Schema.Array(ThreadHandoffOption),
    scratch: Schema.optionalKey(Schema.Boolean),
  }),
  error: Schema.Union([ThreadHandoffError, EnvironmentAuthorizationError]),
});

const WsThreadHandoffStartRpc = Rpc.make(WS_METHODS.threadHandoffStart, {
  payload: Schema.Struct({
    threadId: ThreadId,
    environmentId: EnvironmentId,
    projectId: Schema.optional(ProjectId),
    /** The agent's request this accepts, when the move answers one. */
    turnItemId: Schema.optional(TurnItemId),
  }),
  success: OrchestrationV2ThreadHandoff,
  error: Schema.Union([ThreadHandoffError, EnvironmentAuthorizationError]),
});

const WsThreadHandoffCancelRpc = Rpc.make(WS_METHODS.threadHandoffCancel, {
  /**
   * With `turnItemId` it declines that request; without, it cancels a move waiting on its turn
   * or clears a failed one. `handoffId` limits it to that move, so a stale dismiss can't end a
   * newer one.
   */
  payload: Schema.Struct({
    threadId: ThreadId,
    turnItemId: Schema.optional(TurnItemId),
    handoffId: Schema.optional(TrimmedNonEmptyString),
  }),
  success: Schema.Struct({}),
  error: Schema.Union([ThreadHandoffError, EnvironmentAuthorizationError]),
});

/** Makes a thread that was moved here over a limited link an ordinary thread of this environment. */
const WsThreadHandoffAdoptRpc = Rpc.make(WS_METHODS.threadHandoffAdopt, {
  payload: Schema.Struct({ threadId: ThreadId }),
  success: Schema.Struct({}),
  error: Schema.Union([ThreadHandoffError, EnvironmentAuthorizationError]),
});

const WsServerReclaimDatabaseSpaceRpc = Rpc.make(WS_METHODS.serverReclaimDatabaseSpace, {
  payload: Schema.Struct({}),
  error: Schema.Union([DatabaseReclaimError, EnvironmentAuthorizationError]),
});

const WsPeerLinksListRpc = Rpc.make(WS_METHODS.peerLinksList, {
  payload: Schema.Struct({}),
  // bottega: show unconfirmed grants even after the original row is gone.
  success: Schema.Struct({
    links: Schema.Array(PeerLinkSummary),
    pendingRevocations: Schema.optionalKey(Schema.Array(PeerRevocation)),
  }),
  error: Schema.Union([PeerLinkError, EnvironmentAuthorizationError]),
});

/** The unexpired links' names, readable with thread read access. */
const WsPeerLinksNamesRpc = Rpc.make(WS_METHODS.peerLinksNames, {
  payload: Schema.Struct({}),
  success: Schema.Struct({ links: Schema.Array(PeerLinkName) }),
  error: Schema.Union([PeerLinkError, EnvironmentAuthorizationError]),
});

// bottega: Stale updates cannot change a newer grant or address set.
const WsPeerLinksUpdateRoutesRpc = Rpc.make(WS_METHODS.peerLinksUpdateRoutes, {
  payload: Apps.PeerLinkRoutes,
  success: Schema.Boolean,
  error: Schema.Union([PeerLinkError, EnvironmentAuthorizationError]),
});

const WsPeerLinksLinkRpc = Rpc.make(WS_METHODS.peerLinksLink, {
  payload: PeerLinkCreateInput,
  success: PeerLink,
  error: Schema.Union([PeerLinkError, EnvironmentAuthorizationError]),
});

// bottega: this operation only retires an exact outstanding reference.
const WsPeerLinksRevokeRetiredRpc = Rpc.make(WS_METHODS.peerLinksRevokeRetired, {
  payload: PeerRevocation,
  success: Schema.Boolean,
  error: Schema.Union([PeerLinkError, EnvironmentAuthorizationError]),
});
const WsPeerLinksConfirmRevocationRpc = Rpc.make(WS_METHODS.peerLinksConfirmRevocation, {
  payload: PeerRevocation,
  success: Schema.Void,
  error: Schema.Union([PeerLinkError, EnvironmentAuthorizationError]),
});

const WsPeerLinksUnlinkRpc = Rpc.make(WS_METHODS.peerLinksUnlink, {
  payload: PeerLinkRemoveInput,
  success: PeerLinkRemoveResult,
  error: Schema.Union([PeerLinkError, EnvironmentAuthorizationError]),
});

/** A linked environment's thread, as its own thread subscription streams it. */
const WsPeerLinksSubscribeThreadRpc = Rpc.make(WS_METHODS.peerLinksSubscribeThread, {
  payload: PeerLinkSubscribeThreadInput,
  success: OrchestrationV2RpcSchemas.subscribeThread.output,
  error: Schema.Union([PeerLinkThreadReadError, EnvironmentAuthorizationError]),
  stream: true,
});

const WsPeerLinksThreadHistoryPageRpc = Rpc.make(WS_METHODS.peerLinksThreadHistoryPage, {
  payload: PeerLinkThreadHistoryInput,
  success: OrchestrationV2ThreadHistoryPage,
  error: Schema.Union([PeerLinkThreadReadError, EnvironmentAuthorizationError]),
});

const WsPeerLinksThreadItemRpc = Rpc.make(WS_METHODS.peerLinksThreadItem, {
  payload: PeerLinkThreadItemInput,
  success: OrchestrationV2RpcSchemas.getTurnItem.output,
  error: Schema.Union([PeerLinkThreadReadError, EnvironmentAuthorizationError]),
});

const WsPeerLinksPairClientRpc = Rpc.make(WS_METHODS.peerLinksPairClient, {
  payload: PeerLinkClientPairingInput,
  success: PeerLinkClientPairingResult,
  error: Schema.Union([PeerLinkError, EnvironmentAuthorizationError]),
});

const WsPeerLinksPairLinkRpc = Rpc.make(WS_METHODS.peerLinksPairLink, {
  payload: PeerLinkLinkPairingInput,
  success: PeerLinkClientPairingResult,
  error: Schema.Union([PeerLinkError, EnvironmentAuthorizationError]),
});

const WsPeerLinksAnswerRequestRpc = Rpc.make(WS_METHODS.peerLinksAnswerRequest, {
  payload: PeerLinkRequestAnswerInput,
  error: Schema.Union([PeerLinkRequestError, EnvironmentAuthorizationError]),
});

// No in-tree caller; installed Swift TestFlight builds still request it.
const WsServerGetSettingsRpc = Rpc.make(WS_METHODS.serverGetSettings, {
  payload: Schema.Struct({}),
  success: ServerSettings,
  error: Schema.Union([ServerSettingsError, EnvironmentAuthorizationError]),
});

const WsServerUpdateSettingsRpc = Rpc.make(WS_METHODS.serverUpdateSettings, {
  payload: Schema.Struct({
    patch: ClientServerSettingsPatch,
    providerInstanceMutation: Schema.optionalKey(ProviderInstanceMutation),
    /** Opt-in: encode the reply as default-stripped sparse settings when `settingsDefaultsDigest` matches. */
    sparseResult: Schema.optionalKey(Schema.Boolean),
    /** Compiled digest of client default `ServerSettings`; mismatches fall back to full settings. */
    settingsDefaultsDigest: Schema.optionalKey(TrimmedNonEmptyString),
  }),
  success: ServerSettingsUpdateResult,
  error: Schema.Union([ServerSettingsError, EnvironmentAuthorizationError]),
});

const WsServerDiscoverSourceControlRpc = Rpc.make(WS_METHODS.serverDiscoverSourceControl, {
  payload: Schema.Struct({}),
  success: SourceControlDiscoveryResult,
  error: EnvironmentAuthorizationError,
});

const WsServerCheckSecretSourceRpc = Rpc.make(WS_METHODS.serverCheckSecretSource, {
  payload: Schema.Struct({ source: SecretReference }),
  success: SecretSourceCheckResult,
  error: EnvironmentAuthorizationError,
});

const WsServerSearchAcpRegistryRpc = Rpc.make(WS_METHODS.serverSearchAcpRegistry, {
  payload: AcpRegistrySearchInput,
  success: AcpRegistrySearchResult,
  error: Schema.Union([AcpRegistryOperationError, EnvironmentAuthorizationError]),
});

const WsServerPrepareAcpRegistryAgentRpc = Rpc.make(WS_METHODS.serverPrepareAcpRegistryAgent, {
  payload: AcpRegistryPrepareInput,
  success: AcpRegistryPrepareResult,
  error: Schema.Union([AcpRegistryOperationError, EnvironmentAuthorizationError]),
});

const WsServerUninstallAcpRegistryManagedBinaryRpc = Rpc.make(
  WS_METHODS.serverUninstallAcpRegistryManagedBinary,
  {
    payload: AcpRegistryManagedBinaryUninstallInput,
    success: AcpRegistryManagedBinaryUninstallResult,
    error: Schema.Union([AcpRegistryOperationError, EnvironmentAuthorizationError]),
  },
);

const WsServerAcceptAcpRegistryUrlAuthRpc = Rpc.make(WS_METHODS.serverAcceptAcpRegistryUrlAuth, {
  payload: AcpRegistryAcceptUrlAuthInput,
  success: AcpRegistryAcceptUrlAuthResult,
  error: EnvironmentAuthorizationError,
});

const WsServerListAcpRegistrySessionsRpc = Rpc.make(WS_METHODS.serverListAcpRegistrySessions, {
  payload: AcpRegistryListSessionsInput,
  success: AcpRegistryListSessionsResult,
  error: Schema.Union([AcpRegistryOperationError, EnvironmentAuthorizationError]),
});

const WsServerImportAcpRegistrySessionRpc = Rpc.make(WS_METHODS.serverImportAcpRegistrySession, {
  payload: AcpRegistryImportSessionInput,
  success: AcpRegistryImportSessionResult,
  error: Schema.Union([AcpRegistryOperationError, EnvironmentAuthorizationError]),
});

const WsServerDeleteAcpRegistrySessionRpc = Rpc.make(WS_METHODS.serverDeleteAcpRegistrySession, {
  payload: AcpRegistryDeleteSessionInput,
  success: AcpRegistryDeleteSessionResult,
  error: Schema.Union([AcpRegistryOperationError, EnvironmentAuthorizationError]),
});

const WsServerListAcpRegistryProvidersRpc = Rpc.make(WS_METHODS.serverListAcpRegistryProviders, {
  payload: AcpRegistryListProvidersInput,
  success: AcpRegistryListProvidersResult,
  error: Schema.Union([AcpRegistryOperationError, EnvironmentAuthorizationError]),
});

const WsServerSetAcpRegistryProviderRpc = Rpc.make(WS_METHODS.serverSetAcpRegistryProvider, {
  payload: AcpRegistrySetProviderInput,
  success: AcpRegistrySetProviderResult,
  error: Schema.Union([AcpRegistryOperationError, EnvironmentAuthorizationError]),
});

const WsServerDisableAcpRegistryProviderRpc = Rpc.make(
  WS_METHODS.serverDisableAcpRegistryProvider,
  {
    payload: AcpRegistryDisableProviderInput,
    success: AcpRegistryDisableProviderResult,
    error: Schema.Union([AcpRegistryOperationError, EnvironmentAuthorizationError]),
  },
);

const WsServerLogoutAcpRegistryRpc = Rpc.make(WS_METHODS.serverLogoutAcpRegistry, {
  payload: AcpRegistryLogoutInput,
  success: AcpRegistryLogoutResult,
  error: Schema.Union([AcpRegistryOperationError, EnvironmentAuthorizationError]),
});

const WsServerGetTraceDiagnosticsRpc = Rpc.make(WS_METHODS.serverGetTraceDiagnostics, {
  payload: Schema.Struct({}),
  success: ServerTraceDiagnosticsResult,
  error: EnvironmentAuthorizationError,
});

const WsServerGetProcessDiagnosticsRpc = Rpc.make(WS_METHODS.serverGetProcessDiagnostics, {
  payload: Schema.Struct({}),
  success: ServerProcessDiagnosticsResult,
  error: EnvironmentAuthorizationError,
});

const WsServerGetHostResourcesRpc = Rpc.make(WS_METHODS.serverGetHostResources, {
  payload: Schema.Struct({}),
  success: HostResourcesSnapshot,
  error: EnvironmentAuthorizationError,
});

const WsServerGetProcessResourceHistoryRpc = Rpc.make(WS_METHODS.serverGetProcessResourceHistory, {
  payload: ServerProcessResourceHistoryInput,
  success: ServerProcessResourceHistoryResult,
  error: EnvironmentAuthorizationError,
});

const WsServerGetResourceTelemetryHistoryRpc = Rpc.make(
  WS_METHODS.serverGetResourceTelemetryHistory,
  {
    payload: ResourceTelemetryHistoryInput,
    success: ResourceTelemetryHistory,
    error: EnvironmentAuthorizationError,
  },
);

const WsServerRetryResourceTelemetryRpc = Rpc.make(WS_METHODS.serverRetryResourceTelemetry, {
  payload: Schema.Struct({}),
  success: ResourceTelemetryRetryResult,
  error: EnvironmentAuthorizationError,
});

const WsServerCheckOtlpEndpointRpc = Rpc.make(WS_METHODS.serverCheckOtlpEndpoint, {
  payload: OtlpEndpointCheckInput,
  success: OtlpEndpointCheckResult,
  error: EnvironmentAuthorizationError,
});

const WsServerListTextGeneratorModelsRpc = Rpc.make(WS_METHODS.serverListTextGeneratorModels, {
  payload: ListTextGeneratorModelsInput,
  success: ListTextGeneratorModelsResult,
  error: Schema.Union([TextGeneratorError, EnvironmentAuthorizationError]),
});

const WsServerPrepareTriageRpc = Rpc.make(WS_METHODS.serverPrepareTriage, {
  payload: ServerPrepareTriageInput,
  success: ServerPrepareTriageResult,
  error: Schema.Union([ServerPrepareTriageError, EnvironmentAuthorizationError]),
});

const WsServerGetUsageSummaryRpc = Rpc.make(WS_METHODS.serverGetUsageSummary, {
  payload: UsageSummaryInput,
  success: UsageSummary,
  error: Schema.Union([EnvironmentAuthorizationError, UsageReadError]),
});

const WsServerRefreshUsageRatesRpc = Rpc.make(WS_METHODS.serverRefreshUsageRates, {
  payload: Schema.Struct({}),
  success: UsagePricing,
  error: EnvironmentAuthorizationError,
});

const WsServerSignalProcessRpc = Rpc.make(WS_METHODS.serverSignalProcess, {
  payload: ServerSignalProcessInput,
  success: ServerSignalProcessResult,
  error: EnvironmentAuthorizationError,
});

const WsCloudGetRelayClientStatusRpc = Rpc.make(WS_METHODS.cloudGetRelayClientStatus, {
  payload: Schema.Struct({}),
  success: RelayClientStatusSchema,
  error: EnvironmentAuthorizationError,
});

const WsCloudInstallRelayClientRpc = Rpc.make(WS_METHODS.cloudInstallRelayClient, {
  payload: Schema.Struct({}),
  success: RelayClientInstallProgressEventSchema,
  error: Schema.Union([RelayClientInstallFailedError, EnvironmentAuthorizationError]),
  stream: true,
});

const WsServerReportClientActivityRpc = Rpc.make(WS_METHODS.serverReportClientActivity, {
  payload: ClientActivityReportInput,
  error: EnvironmentAuthorizationError,
});

const PullRequestRpcError = Schema.Union([
  PullRequestUnavailableError,
  PullRequestOperationError,
  EnvironmentAuthorizationError,
]);

const WsPullRequestsListRpc = Rpc.make(WS_METHODS.pullRequestsList, {
  payload: PullRequestListInput,
  success: PullRequestListResult,
  error: PullRequestRpcError,
});

// GitHub line counts cost 40-60% of the listing read; fetch separately so rows arrive first.
const WsPullRequestsListStatsRpc = Rpc.make(WS_METHODS.pullRequestsListStats, {
  payload: PullRequestListStatsInput,
  success: PullRequestListStatsResult,
  error: PullRequestRpcError,
});

const WsPullRequestsFilterOptionsRpc = Rpc.make(WS_METHODS.pullRequestsFilterOptions, {
  payload: PullRequestFilterOptionsInput,
  success: PullRequestFilterOptions,
  error: PullRequestRpcError,
});

const WsPullRequestsRoutingRpc = Rpc.make(WS_METHODS.pullRequestsRouting, {
  payload: PullRequestRef,
  success: PullRequestRoutingResult,
  error: PullRequestRpcError,
});

const WsPullRequestsRoutingIdentityRpc = Rpc.make(WS_METHODS.pullRequestsRoutingIdentity, {
  payload: PullRequestRoutingIdentityInput,
  success: PullRequestRoutingIdentityResult,
  error: PullRequestRpcError,
});

const WsPullRequestsSummaryRpc = Rpc.make(WS_METHODS.pullRequestsSummary, {
  payload: PullRequestRef,
  success: PullRequestSummary,
  error: PullRequestRpcError,
});

const WsPullRequestsStackRpc = Rpc.make(WS_METHODS.pullRequestsStack, {
  payload: PullRequestRef,
  success: Schema.NullOr(PullRequestStack),
  error: PullRequestRpcError,
});

const WsPullRequestsLinkedThreadsRpc = Rpc.make(WS_METHODS.pullRequestsLinkedThreads, {
  payload: PullRequestRef,
  success: PullRequestLinkedThreadsResult,
  error: PullRequestRpcError,
});

const WsPullRequestsDetailRpc = Rpc.make(WS_METHODS.pullRequestsDetail, {
  payload: PullRequestRef,
  success: PullRequestDetail,
  error: PullRequestRpcError,
});

const WsPullRequestsPreviewRpc = Rpc.make(WS_METHODS.pullRequestsPreview, {
  payload: PullRequestRef,
  success: PullRequestPreview,
  error: PullRequestRpcError,
});

const WsPullRequestsChecksRpc = Rpc.make(WS_METHODS.pullRequestsChecks, {
  payload: PullRequestRef,
  success: Schema.NullOr(PullRequestChecks),
  error: PullRequestRpcError,
});

const WsPullRequestsActivityRpc = Rpc.make(WS_METHODS.pullRequestsActivity, {
  payload: PullRequestRef,
  success: PullRequestActivity,
  error: PullRequestRpcError,
});

const WsPullRequestsArtifactsRpc = Rpc.make(WS_METHODS.pullRequestsArtifacts, {
  payload: PullRequestArtifactsInput,
  success: PullRequestArtifacts,
  error: PullRequestRpcError,
});

const WsPullRequestsReviewGuideRpc = Rpc.make(WS_METHODS.pullRequestsReviewGuide, {
  payload: PullRequestRef,
  success: PullRequestReviewGuideResult,
  error: PullRequestRpcError,
});

const WsPullRequestsGenerateReviewGuideRpc = Rpc.make(WS_METHODS.pullRequestsGenerateReviewGuide, {
  // bottega: Carry the approval through the wire to the computer.
  payload: GenerateReviewGuideInput,
  success: PullRequestReviewGuideResult,
  error: PullRequestRpcError,
});

const WsPullRequestsThreadCommentsRpc = Rpc.make(WS_METHODS.pullRequestsThreadComments, {
  payload: PullRequestThreadCommentsInput,
  success: PullRequestThreadCommentsResult,
  error: PullRequestRpcError,
});

const WsPullRequestsDiffFileContentsRpc = Rpc.make(WS_METHODS.pullRequestsDiffFileContents, {
  payload: PullRequestDiffFileContentsInput,
  success: PullRequestDiffFileContentsResult,
  error: PullRequestRpcError,
});

const WsPullRequestsFilesViewedRpc = Rpc.make(WS_METHODS.pullRequestsFilesViewed, {
  payload: PullRequestRef,
  success: PullRequestFilesViewedResult,
  error: PullRequestRpcError,
});

const WsPullRequestsChangeBreakdownRpc = Rpc.make(WS_METHODS.pullRequestsChangeBreakdown, {
  payload: PullRequestRef,
  success: PullRequestChangeBreakdown,
  error: PullRequestRpcError,
});

const WsPullRequestsSetFilesViewedRpc = Rpc.make(WS_METHODS.pullRequestsSetFilesViewed, {
  payload: PullRequestSetFilesViewedInput,
  success: Schema.Void,
  error: PullRequestRpcError,
});

const WsPullRequestsRunActionRpc = Rpc.make(WS_METHODS.pullRequestsRunAction, {
  payload: PullRequestActionInput,
  // Undefined unless asked for with replyWithSummary, or when the host's reply lacked it.
  success: Schema.UndefinedOr(PullRequestSummary),
  error: PullRequestRpcError,
});

const WsPullRequestsUpdateRpc = Rpc.make(WS_METHODS.pullRequestsUpdate, {
  payload: PullRequestUpdateInput,
  success: Schema.Void,
  error: PullRequestRpcError,
});

const WsPullRequestsCommentRpc = Rpc.make(WS_METHODS.pullRequestsComment, {
  payload: PullRequestCommentInput,
  success: Schema.Void,
  error: PullRequestRpcError,
});

const WsPullRequestsUpdateCommentRpc = Rpc.make(WS_METHODS.pullRequestsUpdateComment, {
  payload: PullRequestCommentUpdateInput,
  success: Schema.Void,
  error: PullRequestRpcError,
});

const WsPullRequestsSubmitReviewRpc = Rpc.make(WS_METHODS.pullRequestsSubmitReview, {
  payload: PullRequestSubmitReviewInput,
  success: Schema.Void,
  error: PullRequestRpcError,
});

const WsPullRequestsReplyToThreadRpc = Rpc.make(WS_METHODS.pullRequestsReplyToThread, {
  payload: PullRequestThreadReplyInput,
  success: Schema.Void,
  error: PullRequestRpcError,
});

const WsPullRequestsSetThreadResolutionRpc = Rpc.make(WS_METHODS.pullRequestsSetThreadResolution, {
  payload: PullRequestThreadResolutionInput,
  success: Schema.Void,
  error: PullRequestRpcError,
});

const WsPullRequestsSetReactionRpc = Rpc.make(WS_METHODS.pullRequestsSetReaction, {
  payload: PullRequestReactionInput,
  success: Schema.Void,
  error: PullRequestRpcError,
});

const WsPullRequestsInvalidateRpc = Rpc.make(WS_METHODS.pullRequestsInvalidate, {
  payload: PullRequestInvalidateInput,
  success: Schema.Void,
  error: PullRequestRpcError,
});

const WsPullRequestsReportStateRpc = Rpc.make(WS_METHODS.pullRequestsReportState, {
  payload: PullRequestReportStateInput,
  success: Schema.Void,
  error: PullRequestRpcError,
});

const WsPullRequestsSubscribeRefreshesRpc = Rpc.make(WS_METHODS.pullRequestsSubscribeRefreshes, {
  payload: PullRequestSubscribeRefreshesInput,
  success: PullRequestRefreshSignal,
  error: EnvironmentAuthorizationError,
  stream: true,
});

// Separate from the refreshes above so linked-thread changes don't refetch forge-backed reads.
const WsPullRequestsSubscribeLinkedThreadRefreshesRpc = Rpc.make(
  WS_METHODS.pullRequestsSubscribeLinkedThreadRefreshes,
  {
    payload: Schema.Struct({}),
    success: NonNegativeInt,
    error: EnvironmentAuthorizationError,
    stream: true,
  },
);

// Fetch reviewer candidates only when the menu opens to avoid unused host requests.
const WsPullRequestsReviewerCandidatesRpc = Rpc.make(WS_METHODS.pullRequestsReviewerCandidates, {
  payload: PullRequestReviewerCandidatesInput,
  success: PullRequestReviewerCandidateList,
  error: PullRequestRpcError,
});

const WsPullRequestsRequestReviewersRpc = Rpc.make(WS_METHODS.pullRequestsRequestReviewers, {
  payload: PullRequestReviewerRequestInput,
  success: Schema.Void,
  error: PullRequestRpcError,
});

const WsPullRequestsLabelCandidatesRpc = Rpc.make(WS_METHODS.pullRequestsLabelCandidates, {
  payload: PullRequestRef,
  success: PullRequestLabelCandidateList,
  error: PullRequestRpcError,
});

const WsPullRequestsSetLabelsRpc = Rpc.make(WS_METHODS.pullRequestsSetLabels, {
  payload: PullRequestLabelChangeInput,
  success: Schema.Void,
  error: PullRequestRpcError,
});

const IssueRpcError = Schema.Union([
  IssueUnavailableError,
  IssueOperationError,
  EnvironmentAuthorizationError,
]);

const WsIssuesListRpc = Rpc.make(WS_METHODS.issuesList, {
  payload: IssueListInput,
  success: IssueListResult,
  error: IssueRpcError,
});

const WsIssuesSummariesRpc = Rpc.make(WS_METHODS.issuesSummaries, {
  payload: IssueSummariesInput,
  success: Schema.Array(IssueSummary),
  error: IssueRpcError,
});

const WsIssuesDetailRpc = Rpc.make(WS_METHODS.issuesDetail, {
  payload: IssueDetailInput,
  success: IssueDetail,
  error: IssueRpcError,
});

/** Older comments, one page at a time, past the cursor the detail handed over. */
const WsIssuesLinkedThreadsRpc = Rpc.make(WS_METHODS.issuesLinkedThreads, {
  payload: ThreadIssueKey,
  success: IssueLinkedThreadsResult,
  error: IssueRpcError,
});

const WsIssuesCommentsRpc = Rpc.make(WS_METHODS.issuesComments, {
  payload: IssueCommentsPageInput,
  success: IssueCommentsPage,
  error: IssueRpcError,
});

const WsIssuesTemplatesRpc = Rpc.make(WS_METHODS.issuesTemplates, {
  payload: IssueScopeRef,
  success: IssueTemplateList,
  error: IssueRpcError,
});

/** Read when a label or assignee picker opens, not with every issue. */
const WsIssuesCandidatesRpc = Rpc.make(WS_METHODS.issuesCandidates, {
  payload: IssueCandidatesInput,
  success: IssueCandidates,
  error: IssueRpcError,
});

const WsIssuesCreateRpc = Rpc.make(WS_METHODS.issuesCreate, {
  payload: IssueCreateInput,
  success: IssueCreateResult,
  error: IssueRpcError,
});

const WsIssuesCommentRpc = Rpc.make(WS_METHODS.issuesComment, {
  payload: IssueCommentInput,
  success: Schema.Void,
  error: IssueRpcError,
});

const WsIssuesUpdateRpc = Rpc.make(WS_METHODS.issuesUpdate, {
  payload: IssueUpdateInput,
  success: Schema.Void,
  error: IssueRpcError,
});

const WsIssuesSetStateRpc = Rpc.make(WS_METHODS.issuesSetState, {
  payload: IssueSetStateInput,
  success: Schema.Void,
  error: IssueRpcError,
});

const WsIssuesReactRpc = Rpc.make(WS_METHODS.issuesReact, {
  payload: IssueReactionInput,
  success: Schema.Void,
  error: IssueRpcError,
});

const IssueTrackerRpcError = Schema.Union([
  IssueTrackerConnectionError,
  EnvironmentAuthorizationError,
]);

/** Every standalone tracker this server ships, each with its connection probed afresh. */
const WsIssueTrackersListRpc = Rpc.make(WS_METHODS.issueTrackersList, {
  payload: Schema.Struct({}),
  success: IssueTrackerConnectionList,
  error: IssueTrackerRpcError,
});

/**
 * Verifies the credential against the tracker before storing it; the result is the new status.
 * A null token disconnects, which also unbinds every project that pointed at the tracker.
 */
const WsIssueTrackersConnectRpc = Rpc.make(WS_METHODS.issueTrackersConnect, {
  payload: IssueTrackerConnectInput,
  success: IssueTrackerConnection,
  error: IssueTrackerRpcError,
});

const WsIssueTrackersBindProjectRpc = Rpc.make(WS_METHODS.issueTrackersBindProject, {
  payload: IssueTrackerBindProjectInput,
  success: Schema.Void,
  error: IssueTrackerRpcError,
});

const WsSourceControlLookupRepositoryRpc = Rpc.make(WS_METHODS.sourceControlLookupRepository, {
  payload: SourceControlRepositoryLookupInput,
  success: SourceControlRepositoryInfo,
  error: Schema.Union([SourceControlRepositoryError, EnvironmentAuthorizationError]),
});

const WsSourceControlCloneRepositoryRpc = Rpc.make(WS_METHODS.sourceControlCloneRepository, {
  payload: SourceControlCloneRepositoryInput,
  success: SourceControlCloneRepositoryResult,
  error: Schema.Union([SourceControlRepositoryError, EnvironmentAuthorizationError]),
});

// Starts a device-flow sign-in the server finishes on its own, so a client can leave meanwhile.
const WsSourceControlSignInStartRpc = Rpc.make(WS_METHODS.sourceControlSignInStart, {
  payload: SourceControlSignInInput,
  success: SourceControlSignInPrompt,
  error: Schema.Union([SourceControlSignInError, EnvironmentAuthorizationError]),
});

// Resolves when the sign-in `signInStart` began ends, however long the user takes.
const WsSourceControlSignInWaitRpc = Rpc.make(WS_METHODS.sourceControlSignInWait, {
  payload: SourceControlSignInInput,
  success: SourceControlSignInResult,
  error: Schema.Union([SourceControlSignInError, EnvironmentAuthorizationError]),
});

// Ends the sign-in `signInStart` began, so approving the code afterwards signs nothing in.
const WsSourceControlSignInCancelRpc = Rpc.make(WS_METHODS.sourceControlSignInCancel, {
  payload: SourceControlSignInInput,
  success: Schema.Void,
  error: Schema.Union([SourceControlSignInError, EnvironmentAuthorizationError]),
});

const WsSourceControlAppAccessRpc = Rpc.make(WS_METHODS.sourceControlAppAccess, {
  payload: SourceControlAppAccessInput,
  success: SourceControlAppAccess,
  error: EnvironmentAuthorizationError,
});

// False when the server's forge account has not starred the repository or the forge cannot say.
const WsSourceControlStarredRpc = Rpc.make(WS_METHODS.sourceControlStarred, {
  payload: SourceControlStarredInput,
  success: Schema.Boolean,
  error: EnvironmentAuthorizationError,
});

// Stars the repository as the server's forge account. False when the forge refused or cannot star.
const WsSourceControlStarRpc = Rpc.make(WS_METHODS.sourceControlStar, {
  payload: SourceControlStarredInput,
  success: Schema.Boolean,
  error: EnvironmentAuthorizationError,
});

// Returns when the project exists and cloning starts; progress uses the subscription.
const WsProjectCloneStartRpc = Rpc.make(WS_METHODS.projectCloneStart, {
  payload: ProjectCloneStartInput,
  success: ProjectCloneStartResult,
  error: Schema.Union([
    SourceControlRepositoryError,
    OrchestrationDispatchCommandError,
    EnvironmentAuthorizationError,
  ]),
});

const WsProjectCloneCancelRpc = Rpc.make(WS_METHODS.projectCloneCancel, {
  payload: ProjectCloneActionInput,
  success: ProjectCloneActionResult,
  error: EnvironmentAuthorizationError,
});

const WsProjectCloneRetryRpc = Rpc.make(WS_METHODS.projectCloneRetry, {
  payload: ProjectCloneActionInput,
  success: ProjectCloneActionResult,
  error: Schema.Union([SourceControlRepositoryError, EnvironmentAuthorizationError]),
});

const WsSubscribeProjectClonesRpc = Rpc.make(WS_METHODS.subscribeProjectClones, {
  payload: ProjectCloneSubscribeInput,
  success: ProjectCloneListEvent,
  error: EnvironmentAuthorizationError,
  stream: true,
});

const WsSourceControlPublishRepositoryRpc = Rpc.make(WS_METHODS.sourceControlPublishRepository, {
  payload: SourceControlPublishRepositoryInput,
  success: SourceControlPublishRepositoryResult,
  error: Schema.Union([SourceControlRepositoryError, EnvironmentAuthorizationError]),
});

const WsSourceControlPublishHostRpc = Rpc.make(WS_METHODS.sourceControlPublishHost, {
  payload: SourceControlPublishHostInput,
  success: SourceControlPublishHostResult,
  error: Schema.Union([SourceControlRepositoryError, EnvironmentAuthorizationError]),
});

const WsProjectsSearchEntriesRpc = Rpc.make(WS_METHODS.projectsSearchEntries, {
  payload: ProjectSearchEntriesInput,
  success: ProjectSearchEntriesResult,
  error: Schema.Union([ProjectSearchEntriesError, EnvironmentAuthorizationError]),
});

const WsProjectsSearchContentsRpc = Rpc.make(WS_METHODS.projectsSearchContents, {
  payload: ProjectSearchContentsInput,
  success: ProjectSearchContentsResult,
  error: Schema.Union([ProjectSearchContentsError, EnvironmentAuthorizationError]),
});

const WsProjectsListEntriesRpc = Rpc.make(WS_METHODS.projectsListEntries, {
  payload: ProjectListEntriesInput,
  success: ProjectListEntriesResult,
  error: Schema.Union([ProjectListEntriesError, EnvironmentAuthorizationError]),
});

const WsProjectsListIgnoredFilesRpc = Rpc.make(WS_METHODS.projectsListIgnoredFiles, {
  payload: ProjectListIgnoredFilesInput,
  success: ProjectListIgnoredFilesResult,
  error: Schema.Union([ProjectListEntriesError, EnvironmentAuthorizationError]),
});

const WsProjectsReadFileRpc = Rpc.make(WS_METHODS.projectsReadFile, {
  payload: ProjectReadFileInput,
  success: ProjectReadFileResult,
  error: Schema.Union([ProjectReadFileError, EnvironmentAuthorizationError]),
});

const WsProjectsWriteFileRpc = Rpc.make(WS_METHODS.projectsWriteFile, {
  payload: ProjectWriteFileInput,
  success: ProjectWriteFileResult,
  error: Schema.Union([ProjectWriteFileError, EnvironmentAuthorizationError]),
});

const WsProjectsMutateRpc = Rpc.make(WS_METHODS.projectsMutate, {
  payload: ProjectMutation,
  success: Project,
  // bottega: Surface structured moved-out and in-progress move rejections to clients reopening or editing projects.
  error: Schema.Union([
    ProjectMutationError,
    Apps.ProjectMovedOutError,
    Apps.ProjectMoveInProgressError,
    EnvironmentAuthorizationError,
  ]),
});

const WsProjectsEnsureScratchRpc = Rpc.make(WS_METHODS.projectsEnsureScratch, {
  payload: Schema.Struct({}),
  success: ProjectEnsureScratchResult,
  error: Schema.Union([OrchestrationDispatchCommandError, EnvironmentAuthorizationError]),
});

const WsProjectsCreateNewRpc = Rpc.make(WS_METHODS.projectsCreateNew, {
  payload: ProjectCreateNewInput,
  success: ProjectCreateNewResult,
  error: Schema.Union([OrchestrationDispatchCommandError, EnvironmentAuthorizationError]),
});

const WsProjectsCreateFromThreadRpc = Rpc.make(WS_METHODS.projectsCreateFromThread, {
  payload: ProjectCreateFromThreadInput,
  success: ProjectCreateFromThreadResult,
  error: Schema.Union([OrchestrationDispatchCommandError, EnvironmentAuthorizationError]),
});

// bottega: Project database handlers return typed errors and a scoped change stream.
// bottega: App runtime and project attachments share one typed error channel.
const appRpcError = Schema.Union([Apps.AppRuntimeError, EnvironmentAuthorizationError]);
const WsAppsListRpc = Rpc.make(WS_METHODS.appsList, {
  payload: Apps.AppListInput,
  success: Schema.Array(Apps.AppSummary),
  error: appRpcError,
});
// bottega: Project App file grants and versioned workspace operations.
const WsAppsGetProjectFileAccessRpc = Rpc.make(WS_METHODS.appsGetProjectFileAccess, {
  payload: Apps.ProjectFileRef,
  success: Apps.ProjectFileAccessResult,
  error: appRpcError,
});
const WsAppsSetProjectFileAccessRpc = Rpc.make(WS_METHODS.appsSetProjectFileAccess, {
  payload: Apps.ProjectFileGrant,
  success: Apps.ProjectFileAccessResult,
  error: appRpcError,
});
const WsAppsWorkspaceReadRpc = Rpc.make(WS_METHODS.appsWorkspaceRead, {
  payload: Apps.WorkspaceRead,
  success: Apps.WorkspaceReadResult,
  error: appRpcError,
});
const WsAppsWorkspaceWriteRpc = Rpc.make(WS_METHODS.appsWorkspaceWrite, {
  payload: Apps.WorkspaceWrite,
  success: Apps.WorkspaceWriteResult,
  error: appRpcError,
});
const WsAppsGetRpc = Rpc.make(WS_METHODS.appsGet, {
  payload: Apps.AppGetInput,
  success: Apps.AppDetail,
  error: appRpcError,
});
const WsAppsPinRpc = Rpc.make(WS_METHODS.appsPin, {
  payload: Apps.AppPinInput,
  success: Schema.Struct({}),
  error: appRpcError,
});
const WsAppsRemoveRpc = Rpc.make(WS_METHODS.appsRemove, {
  payload: Apps.AppRef,
  success: Schema.Struct({}),
  error: appRpcError,
});
const WsAppsPublishRpc = Rpc.make(WS_METHODS.appsPublish, {
  payload: Apps.AppRef,
  success: Apps.AppPublished,
  error: appRpcError,
});
const WsAppsVersionsRpc = Rpc.make(WS_METHODS.appsVersions, {
  payload: Apps.AppRef,
  success: Schema.Array(Apps.AppVersion),
  error: appRpcError,
});
// bottega: Restoring an App only changes its version and working folder.
const WsAppsRestoreRpc = Rpc.make(WS_METHODS.appsRestore, {
  payload: Apps.AppRestore,
  success: Schema.Struct({}),
  error: appRpcError,
});
// bottega: App integrations use the same authenticated transport as the database bridge.
const WsAppsResolveAiSelectionsRpc = Rpc.make(WS_METHODS.appsResolveAiSelections, {
  payload: Apps.AppAiTarget,
  success: Apps.AppAiSelections,
  error: appRpcError,
});
const WsAppsAiCallRpc = Rpc.make(WS_METHODS.appsAiCall, {
  payload: Apps.AppAiCall,
  success: Apps.AppAiResult,
  error: appRpcError,
});
// bottega: The permission preflight carries no task content.
const WsAppsResolveAgentRpc = Rpc.make(WS_METHODS.appsResolveAgent, {
  payload: Apps.AppAgentTarget,
  success: ModelSelection,
  error: appRpcError,
});
const WsAppsAgentRunRpc = Rpc.make(WS_METHODS.appsAgentRun, {
  payload: Apps.AppAgentRun,
  success: Apps.AppAgentStarted,
  error: appRpcError,
});
const WsAppsGetSettingsRpc = Rpc.make(WS_METHODS.appsGetSettings, {
  payload: Apps.AppAiTarget,
  success: Apps.AppAiSettings,
  error: appRpcError,
});
const WsAppsSetSettingsRpc = Rpc.make(WS_METHODS.appsSetSettings, {
  payload: Apps.AppAiSettingsInput,
  success: Schema.Struct({}),
  error: appRpcError,
});
const WsAppsAiLogRpc = Rpc.make(WS_METHODS.appsAiLog, {
  payload: Apps.AppAiTarget,
  success: Schema.Array(Apps.AppAiLogEntry),
  error: appRpcError,
});
const WsAppsSubscribeRpc = Rpc.make(WS_METHODS.appsSubscribe, {
  payload: Schema.Struct({}),
  success: Apps.AppChanged,
  error: appRpcError,
  stream: true,
});
const WsAppsReportErrorRpc = Rpc.make(WS_METHODS.appsReportError, {
  payload: Apps.AppReportInput,
  success: Schema.Struct({}),
  error: appRpcError,
});
const WsAppsMigrationWarningsRpc = Rpc.make(WS_METHODS.appsMigrationWarnings, {
  payload: Apps.AppMigrationWarningInput,
  success: Schema.Array(Schema.String),
  error: appRpcError,
});
const WsAppsErrorsRpc = Rpc.make(WS_METHODS.appsErrors, {
  payload: Apps.AppRef,
  success: Apps.AppErrorsResult,
  error: appRpcError,
});
const WsAppsClearErrorsRpc = Rpc.make(WS_METHODS.appsClearErrors, {
  payload: Apps.AppRef,
  success: Schema.Struct({}),
  error: appRpcError,
});
// bottega: Strictly validate and search project-relative files inside a project's workspace root.
const WsAppsResolveProjectFileRpc = Rpc.make(WS_METHODS.appsResolveProjectFile, {
  payload: Apps.AppResolveProjectFileInput,
  success: Apps.AppResolveProjectFileResult,
  error: appRpcError,
});
const WsAppsSearchProjectFilesRpc = Rpc.make(WS_METHODS.appsSearchProjectFiles, {
  payload: Apps.AppSearchProjectFilesInput,
  success: Apps.AppSearchProjectFilesResult,
  error: appRpcError,
});
const WsFilesPutRpc = Rpc.make(WS_METHODS.filesPut, {
  payload: Apps.AppFilePutInput,
  success: Apps.AppFile,
  error: appRpcError,
});

// bottega: A snapshot names all live entries but carries bytes only for new ones.
const promptStashRpcError = Schema.Union([PromptStashError, EnvironmentAuthorizationError]);
const promptStashRpcs = [
  Rpc.make(WS_METHODS.promptStashSave, {
    payload: SharedStashedPrompt,
    success: PromptStashSaveResult,
    error: promptStashRpcError,
  }),
  Rpc.make(WS_METHODS.promptStashTake, {
    payload: { id: PromptStashId, requestId: PromptStashId },
    success: Schema.Boolean,
    error: promptStashRpcError,
  }),
  Rpc.make(WS_METHODS.promptStashSubscribe, {
    payload: {},
    success: Schema.Struct({
      ids: Schema.Array(PromptStashId),
      added: Schema.Array(SharedStashedPrompt),
    }),
    stream: true,
    error: promptStashRpcError,
  }),
] as const;

const projectDbRpcError = Schema.Union([ProjectDbError, EnvironmentAuthorizationError]);
// bottega: Published Apps have no direct host Base authority.
const WsAppDbQueryRpc = Rpc.make(WS_METHODS.appDbQuery, {
  payload: Schema.Struct({ document: Apps.AppDbDocument, request: ProjectDbQueryInput }),
  success: ProjectDbQueryResult,
  error: projectDbRpcError,
});
const WsAppDbExecRpc = Rpc.make(WS_METHODS.appDbExec, {
  payload: Schema.Struct({ document: Apps.AppDbDocument, request: ProjectDbExecInput }),
  success: ProjectDbExecResult,
  error: projectDbRpcError,
});
const WsAppDbTransactionRpc = Rpc.make(WS_METHODS.appDbTransaction, {
  payload: Schema.Struct({ document: Apps.AppDbDocument, request: Apps.ProjectDbTransactionInput }),
  success: Apps.ProjectDbTransactionResult,
  error: projectDbRpcError,
});
const WsAppDbUpdateRowRpc = Rpc.make(WS_METHODS.appDbUpdateRow, {
  payload: Schema.Struct({ document: Apps.AppDbDocument, request: ProjectDbUpdateRowInput }),
  success: ProjectDbUpdateRowResult,
  error: projectDbRpcError,
});
const WsAppDbMigrateRpc = Rpc.make(WS_METHODS.appDbMigrate, {
  payload: Schema.Struct({ document: Apps.AppDbDocument, request: ProjectDbMigrateInput }),
  success: ProjectDbMigrateResult,
  error: projectDbRpcError,
});
const WsAppDbTablesRpc = Rpc.make(WS_METHODS.appDbTables, {
  payload: Schema.Struct({ document: Apps.AppDbDocument, request: ProjectDbTablesInput }),
  success: ProjectDbTablesResult,
  error: projectDbRpcError,
});
const WsAppDbSetTableVisibilityRpc = Rpc.make(WS_METHODS.appDbSetTableVisibility, {
  payload: Schema.Struct({
    document: Apps.AppDbDocument,
    request: Apps.ProjectDbSetTableVisibilityInput,
  }),
  success: Apps.ProjectDbTableVisibilityResult,
  error: projectDbRpcError,
});
const WsAppDbGetMetadataRpc = Rpc.make(WS_METHODS.appDbGetMetadata, {
  payload: Schema.Struct({ document: Apps.AppDbDocument, request: Apps.ProjectDbGetMetadataInput }),
  success: Apps.ProjectDbMetadataResult,
  error: projectDbRpcError,
});
const WsAppDbPreviewRetentionPolicyRpc = Rpc.make(WS_METHODS.appDbPreviewRetentionPolicy, {
  payload: Schema.Struct({
    document: Apps.AppDbDocument,
    request: Apps.ProjectDbPreviewRetentionInput,
  }),
  success: Apps.ProjectDbPreviewRetentionResult,
  error: projectDbRpcError,
});
const WsAppDbApplyRetentionPolicyRpc = Rpc.make(WS_METHODS.appDbApplyRetentionPolicy, {
  payload: Schema.Struct({
    document: Apps.AppDbDocument,
    request: Apps.ProjectDbApplyRetentionInput,
  }),
  success: Apps.ProjectDbApplyRetentionResult,
  error: projectDbRpcError,
});
const WsAppDbSubscribeRpc = Rpc.make(WS_METHODS.appDbSubscribe, {
  payload: Schema.Struct({ document: Apps.AppDbDocument, request: ProjectDbSubscribeInput }),
  success: ProjectDbChanged,
  error: projectDbRpcError,
  stream: true,
});
const WsProjectDbQueryRpc = Rpc.make(WS_METHODS.projectDbQuery, {
  payload: ProjectDbQueryInput,
  success: ProjectDbQueryResult,
  error: projectDbRpcError,
});
const WsProjectDbExecRpc = Rpc.make(WS_METHODS.projectDbExec, {
  payload: ProjectDbExecInput,
  success: ProjectDbExecResult,
  error: projectDbRpcError,
});
// bottega: Expose generic conditional atomic transactions, visibility metadata, and atomic retention RPCs.
const WsProjectDbTransactionRpc = Rpc.make(WS_METHODS.projectDbTransaction, {
  payload: Apps.ProjectDbTransactionInput,
  success: Apps.ProjectDbTransactionResult,
  error: projectDbRpcError,
});
const WsProjectDbSetTableVisibilityRpc = Rpc.make(WS_METHODS.projectDbSetTableVisibility, {
  payload: Apps.ProjectDbSetTableVisibilityInput,
  success: Apps.ProjectDbTableVisibilityResult,
  error: projectDbRpcError,
});
const WsProjectDbGetMetadataRpc = Rpc.make(WS_METHODS.projectDbGetMetadata, {
  payload: Apps.ProjectDbGetMetadataInput,
  success: Apps.ProjectDbMetadataResult,
  error: projectDbRpcError,
});
const WsProjectDbPreviewRetentionPolicyRpc = Rpc.make(WS_METHODS.projectDbPreviewRetentionPolicy, {
  payload: Apps.ProjectDbPreviewRetentionInput,
  success: Apps.ProjectDbPreviewRetentionResult,
  error: projectDbRpcError,
});
const WsProjectDbApplyRetentionPolicyRpc = Rpc.make(WS_METHODS.projectDbApplyRetentionPolicy, {
  payload: Apps.ProjectDbApplyRetentionInput,
  success: Apps.ProjectDbApplyRetentionResult,
  error: projectDbRpcError,
});
// bottega: Expose server-constructed guarded single-row updates over the project DB RPC transport.
const WsProjectDbUpdateRowRpc = Rpc.make(WS_METHODS.projectDbUpdateRow, {
  payload: ProjectDbUpdateRowInput,
  success: ProjectDbUpdateRowResult,
  error: projectDbRpcError,
});
const WsProjectDbMigrateRpc = Rpc.make(WS_METHODS.projectDbMigrate, {
  payload: ProjectDbMigrateInput,
  success: ProjectDbMigrateResult,
  error: projectDbRpcError,
});
const WsProjectDbTablesRpc = Rpc.make(WS_METHODS.projectDbTables, {
  payload: ProjectDbTablesInput,
  success: ProjectDbTablesResult,
  error: projectDbRpcError,
});
const WsProjectDbCreateBlankTableRpc = Rpc.make(WS_METHODS.projectDbCreateBlankTable, {
  payload: Apps.ProjectDbCreateBlankTableInput,
  success: Apps.ProjectDbCreateBlankTableResult,
  error: projectDbRpcError,
});
const WsProjectDbRenameTableRpc = Rpc.make(WS_METHODS.projectDbRenameTable, {
  payload: Apps.ProjectDbRenameTableInput,
  success: Apps.ProjectDbRenameTableResult,
  error: projectDbRpcError,
});
const WsProjectDbTrashTableRpc = Rpc.make(WS_METHODS.projectDbTrashTable, {
  payload: Apps.ProjectDbTrashTableInput,
  success: Apps.ProjectDbTrashTableResult,
  error: projectDbRpcError,
});
const WsProjectDbRestoreTableRpc = Rpc.make(WS_METHODS.projectDbRestoreTable, {
  payload: Apps.ProjectDbRestoreTableInput,
  success: Apps.ProjectDbRestoreTableResult,
  error: projectDbRpcError,
});
const WsProjectDbSubscribeRpc = Rpc.make(WS_METHODS.projectDbSubscribe, {
  payload: ProjectDbSubscribeInput,
  success: ProjectDbChanged,
  error: projectDbRpcError,
  stream: true,
});
// bottega: Isolated App dataset container RPCs (no synthetic projectId).
const WsAppDataListRpc = Rpc.make(WS_METHODS.appDataList, {
  payload: Apps.AppDataListInput,
  success: Apps.AppDataListResult,
  error: projectDbRpcError,
});
const WsAppDataCreateRpc = Rpc.make(WS_METHODS.appDataCreate, {
  payload: Apps.AppDataCreateInput,
  success: Apps.AppDataSummary,
  error: projectDbRpcError,
});
const WsAppDataGetRpc = Rpc.make(WS_METHODS.appDataGet, {
  payload: Apps.AppDataGetInput,
  success: Apps.AppDataSummary,
  error: projectDbRpcError,
});
const WsAppDataDeleteRpc = Rpc.make(WS_METHODS.appDataDelete, {
  payload: Apps.AppDataDeleteInput,
  success: Apps.AppDataDeleteResult,
  error: projectDbRpcError,
});
const WsAppDataQueryRpc = Rpc.make(WS_METHODS.appDataQuery, {
  payload: Apps.AppDataQueryInput,
  success: ProjectDbQueryResult,
  error: projectDbRpcError,
});
const WsAppDataExecRpc = Rpc.make(WS_METHODS.appDataExec, {
  payload: Apps.AppDataExecInput,
  success: ProjectDbExecResult,
  error: projectDbRpcError,
});
const WsAppDataTransactionRpc = Rpc.make(WS_METHODS.appDataTransaction, {
  payload: Apps.AppDataTransactionInput,
  success: Apps.ProjectDbTransactionResult,
  error: projectDbRpcError,
});
const WsAppDataUpdateRowRpc = Rpc.make(WS_METHODS.appDataUpdateRow, {
  payload: Apps.AppDataUpdateRowInput,
  success: ProjectDbUpdateRowResult,
  error: projectDbRpcError,
});
const WsAppDataMigrateRpc = Rpc.make(WS_METHODS.appDataMigrate, {
  payload: Apps.AppDataMigrateInput,
  success: ProjectDbMigrateResult,
  error: projectDbRpcError,
});
const WsAppDataTablesRpc = Rpc.make(WS_METHODS.appDataTables, {
  payload: Apps.AppDataTablesInput,
  success: ProjectDbTablesResult,
  error: projectDbRpcError,
});
const WsAppDataSetTableVisibilityRpc = Rpc.make(WS_METHODS.appDataSetTableVisibility, {
  payload: Apps.AppDataSetTableVisibilityInput,
  success: Apps.ProjectDbTableVisibilityResult,
  error: projectDbRpcError,
});
const WsAppDataGetMetadataRpc = Rpc.make(WS_METHODS.appDataGetMetadata, {
  payload: Apps.AppDataGetMetadataInput,
  success: Apps.ProjectDbMetadataResult,
  error: projectDbRpcError,
});
const WsAppDataPreviewRetentionPolicyRpc = Rpc.make(WS_METHODS.appDataPreviewRetentionPolicy, {
  payload: Apps.AppDataPreviewRetentionInput,
  success: Apps.ProjectDbPreviewRetentionResult,
  error: projectDbRpcError,
});
const WsAppDataApplyRetentionPolicyRpc = Rpc.make(WS_METHODS.appDataApplyRetentionPolicy, {
  payload: Apps.AppDataApplyRetentionInput,
  success: Apps.ProjectDbApplyRetentionResult,
  error: projectDbRpcError,
});
// bottega: All Base client operations share an authenticated envelope.
const WsBaseAccessRpc = Rpc.make(WS_METHODS.baseAccess, {
  payload: Apps.BaseAccessPacket,
  success: Apps.BaseAccessPacket,
  error: projectDbRpcError,
});
const WsAppDataListGrantsRpc = Rpc.make(WS_METHODS.appDataListGrants, {
  payload: Apps.AppDataListGrantsInput,
  success: Apps.AppDataListGrantsResult,
  error: projectDbRpcError,
});
const WsAppDataGrantProjectRpc = Rpc.make(WS_METHODS.appDataGrantProject, {
  payload: Apps.AppDataGrantProjectInput,
  success: Apps.AppDataGrantSummary,
  error: projectDbRpcError,
});
const WsAppDataRevokeProjectRpc = Rpc.make(WS_METHODS.appDataRevokeProject, {
  payload: Apps.AppDataRevokeProjectInput,
  success: Apps.AppDataRevokeProjectResult,
  error: projectDbRpcError,
});
const WsAppDataSubscribeRpc = Rpc.make(WS_METHODS.appDataSubscribe, {
  payload: Apps.AppDataSubscribeInput,
  success: Apps.AppDataChanged,
  error: projectDbRpcError,
  stream: true,
});
const WsAppDataSubscribeLibraryRpc = Rpc.make(WS_METHODS.appDataSubscribeLibrary, {
  payload: Schema.Struct({}),
  success: Apps.AppDataLibraryChanged,
  error: projectDbRpcError,
  stream: true,
});

// bottega: Installed external App package RPCs (official allowlist direct verification).
const installedAppsRpcError = Schema.Union([Apps.InstalledAppError, EnvironmentAuthorizationError]);
// bottega: Only the authenticated host may change project installations.
const WsInstalledAppsRecordsRpc = Rpc.make(WS_METHODS.installedAppsRecords, {
  payload: Apps.ProjectRecordsInput,
  success: Apps.ProjectRecordsResult,
  error: installedAppsRpcError,
});
const WsInstalledAppsRecordsSubscribeRpc = Rpc.make(WS_METHODS.installedAppsRecordsSubscribe, {
  payload: Apps.ProjectRecordsSubscribe,
  success: ProjectDbChanged,
  error: installedAppsRpcError,
  stream: true,
});
const WsInstalledAppsOpenProjectRpc = Rpc.make(WS_METHODS.installedAppsOpenProject, {
  payload: Apps.InstalledProjectOpen,
  success: Apps.InstalledProjectPage,
  error: installedAppsRpcError,
});
const WsInstalledAppsChangeProjectRpc = Rpc.make(WS_METHODS.installedAppsChangeProject, {
  payload: Apps.InstalledProjectChange,
  success: Apps.InstalledProjectChangeResult,
  error: installedAppsRpcError,
});
const WsInstalledAppsListRpc = Rpc.make(WS_METHODS.installedAppsList, {
  payload: Schema.Struct({}),
  success: Apps.InstalledAppListResult,
  error: installedAppsRpcError,
});
const WsInstalledAppsGetRpc = Rpc.make(WS_METHODS.installedAppsGet, {
  payload: Apps.InstalledAppGetInput,
  success: Apps.InstalledAppDetail,
  error: installedAppsRpcError,
});
const WsInstalledAppsPreviewInstallRpc = Rpc.make(WS_METHODS.installedAppsPreviewInstall, {
  payload: Apps.InstalledAppPreviewInput,
  success: Apps.InstalledAppPreviewResult,
  error: installedAppsRpcError,
});
const WsInstalledAppsInstallRpc = Rpc.make(WS_METHODS.installedAppsInstall, {
  payload: Apps.InstalledAppInstallInput,
  success: Apps.InstalledAppDetail,
  error: installedAppsRpcError,
});
const WsInstalledAppsCheckUpdateRpc = Rpc.make(WS_METHODS.installedAppsCheckUpdate, {
  payload: Apps.InstalledAppCheckUpdateInput,
  success: Apps.InstalledAppPreviewResult,
  error: installedAppsRpcError,
});
const WsInstalledAppsRollbackRpc = Rpc.make(WS_METHODS.installedAppsRollback, {
  payload: Apps.InstalledAppRollbackInput,
  success: Apps.InstalledAppDetail,
  error: installedAppsRpcError,
});
const WsInstalledAppsPinRpc = Rpc.make(WS_METHODS.installedAppsPin, {
  payload: Apps.InstalledAppPinInput,
  success: Apps.InstalledAppPinResult,
  error: installedAppsRpcError,
});
const WsInstalledAppsUninstallRpc = Rpc.make(WS_METHODS.installedAppsUninstall, {
  payload: Apps.InstalledAppUninstallInput,
  success: Apps.InstalledAppUninstallResult,
  error: installedAppsRpcError,
});
const WsInstalledAppsSubscribeRpc = Rpc.make(WS_METHODS.installedAppsSubscribe, {
  payload: Schema.Struct({}),
  success: Apps.InstalledAppChanged,
  error: installedAppsRpcError,
  stream: true,
});

// bottega: Open Artifact library RPCs for Space and sidebar management.
const openArtifactLibraryRpcError = Schema.Union([
  Apps.OpenArtifactLibraryError,
  EnvironmentAuthorizationError,
]);
const WsOpenArtifactsListRpc = Rpc.make(WS_METHODS.openArtifactsList, {
  payload: Apps.OpenArtifactListInput,
  success: Apps.OpenArtifactListResult,
  error: openArtifactLibraryRpcError,
});
// bottega: Probe whether a project's workspace root contains ./DESIGN.md.
const WsOpenArtifactsProjectDesignRpc = Rpc.make(WS_METHODS.openArtifactsProjectDesign, {
  payload: Apps.OpenArtifactProjectDesignInput,
  success: Apps.OpenArtifactProjectDesignResult,
  error: openArtifactLibraryRpcError,
});
const WsOpenArtifactsCreateRpc = Rpc.make(WS_METHODS.openArtifactsCreate, {
  payload: Apps.OpenArtifactCreateInput,
  success: Apps.OpenArtifactSummary,
  error: openArtifactLibraryRpcError,
});
const WsOpenArtifactsUpdateRpc = Rpc.make(WS_METHODS.openArtifactsUpdate, {
  payload: Apps.OpenArtifactUpdateInput,
  success: Apps.OpenArtifactSummary,
  error: openArtifactLibraryRpcError,
});
const WsOpenArtifactsDeleteRpc = Rpc.make(WS_METHODS.openArtifactsDelete, {
  payload: Apps.OpenArtifactDeleteInput,
  success: Apps.OpenArtifactDeleteResult,
  error: openArtifactLibraryRpcError,
});
const WsOpenArtifactsRestoreRpc = Rpc.make(WS_METHODS.openArtifactsRestore, {
  payload: Apps.OpenArtifactRestoreInput,
  success: Apps.OpenArtifactSummary,
  error: openArtifactLibraryRpcError,
});
const WsOpenArtifactsOpenRpc = Rpc.make(WS_METHODS.openArtifactsOpen, {
  payload: Apps.OpenArtifactOpenInput,
  success: Apps.OpenArtifactOpenResult,
  error: openArtifactLibraryRpcError,
});
// bottega: Only the active Space preview should become the phone's next editor.
const WsOpenArtifactsActivateRpc = Rpc.make(WS_METHODS.openArtifactsActivate, {
  payload: Apps.OpenArtifactActivateInput,
  success: Schema.Struct({}),
  error: openArtifactLibraryRpcError,
});
const WsOpenArtifactsSetToolbarRpc = Rpc.make(WS_METHODS.openArtifactsSetToolbar, {
  payload: Apps.OpenArtifactSetToolbarInput,
  success: Schema.Struct({}),
  error: openArtifactLibraryRpcError,
});
const WsOpenArtifactsResolveChatRpc = Rpc.make(WS_METHODS.openArtifactsResolveChat, {
  payload: Apps.OpenArtifactResolveChatInput,
  success: Apps.OpenArtifactResolveChatResult,
  error: openArtifactLibraryRpcError,
});
const WsOpenArtifactsSubscribeRpc = Rpc.make(WS_METHODS.openArtifactsSubscribe, {
  payload: Schema.Struct({}),
  success: Apps.OpenArtifactChanged,
  error: openArtifactLibraryRpcError,
  stream: true,
});

// bottega: Open Artifact official templates marketplace, lifecycle, submission, and install request RPCs.
const openArtifactTemplatesRpcError = Schema.Union([
  Apps.OpenArtifactTemplateError,
  EnvironmentAuthorizationError,
]);
const WsOpenArtifactsTemplatesCatalogRpc = Rpc.make(WS_METHODS.openArtifactsTemplatesCatalog, {
  payload: Apps.OpenArtifactTemplatesCatalogInput,
  success: Apps.OpenArtifactTemplatesCatalogResult,
  error: openArtifactTemplatesRpcError,
});
const WsOpenArtifactsTemplatesInstalledRpc = Rpc.make(WS_METHODS.openArtifactsTemplatesInstalled, {
  payload: Apps.OpenArtifactTemplatesInstalledInput,
  success: Apps.OpenArtifactTemplatesInstalledResult,
  error: openArtifactTemplatesRpcError,
});
const WsOpenArtifactsTemplatesImageRpc = Rpc.make(WS_METHODS.openArtifactsTemplatesImage, {
  payload: Apps.OpenArtifactTemplatesImageInput,
  success: Apps.OpenArtifactTemplatesImageResult,
  error: openArtifactTemplatesRpcError,
});
const WsOpenArtifactsTemplatesPreviewInstallRpc = Rpc.make(
  WS_METHODS.openArtifactsTemplatesPreviewInstall,
  {
    payload: Apps.OpenArtifactTemplatesPreviewInstallInput,
    success: Apps.OpenArtifactTemplatesPreviewInstallResult,
    error: openArtifactTemplatesRpcError,
  },
);
const WsOpenArtifactsTemplatesInstallRpc = Rpc.make(WS_METHODS.openArtifactsTemplatesInstall, {
  payload: Apps.OpenArtifactTemplatesInstallInput,
  success: Apps.OpenArtifactTemplatesInstallResult,
  error: openArtifactTemplatesRpcError,
});
const WsOpenArtifactsTemplatesPreviewUpdateRpc = Rpc.make(
  WS_METHODS.openArtifactsTemplatesPreviewUpdate,
  {
    payload: Apps.OpenArtifactTemplatesPreviewUpdateInput,
    success: Apps.OpenArtifactTemplatesPreviewUpdateResult,
    error: openArtifactTemplatesRpcError,
  },
);
const WsOpenArtifactsTemplatesApplyUpdateRpc = Rpc.make(
  WS_METHODS.openArtifactsTemplatesApplyUpdate,
  {
    payload: Apps.OpenArtifactTemplatesApplyUpdateInput,
    success: Apps.OpenArtifactTemplatesApplyUpdateResult,
    error: openArtifactTemplatesRpcError,
  },
);
const WsOpenArtifactsTemplatesUninstallRpc = Rpc.make(WS_METHODS.openArtifactsTemplatesUninstall, {
  payload: Apps.OpenArtifactTemplatesUninstallInput,
  success: Apps.OpenArtifactTemplatesUninstallResult,
  error: openArtifactTemplatesRpcError,
});
const WsOpenArtifactsTemplatesSubmitRpc = Rpc.make(WS_METHODS.openArtifactsTemplatesSubmit, {
  payload: Apps.OpenArtifactTemplateSubmitInput,
  success: Apps.OpenArtifactTemplateSubmitResult,
  error: openArtifactTemplatesRpcError,
});
const WsOpenArtifactsTemplatesSubmissionStatusRpc = Rpc.make(
  WS_METHODS.openArtifactsTemplatesSubmissionStatus,
  {
    payload: Apps.OpenArtifactTemplateSubmissionStatusInput,
    success: Apps.OpenArtifactTemplateSubmissionStatus,
    error: openArtifactTemplatesRpcError,
  },
);
const WsOpenArtifactsTemplatesAnswerInstallRequestRpc = Rpc.make(
  WS_METHODS.openArtifactsTemplatesAnswerInstallRequest,
  {
    payload: Apps.OpenArtifactTemplateAnswerInstallRequestInput,
    success: Apps.OpenArtifactTemplateAnswerInstallRequestResult,
    error: openArtifactTemplatesRpcError,
  },
);

// bottega: Space folders and default Design System RPCs.
const spaceFoldersRpcError = Schema.Union([Apps.SpaceFolderError, EnvironmentAuthorizationError]);
const WsSpaceFoldersListRpc = Rpc.make(WS_METHODS.spaceFoldersList, {
  payload: Schema.Struct({}),
  success: Apps.SpaceFolderCatalogSnapshot,
  error: spaceFoldersRpcError,
});
const WsSpaceFoldersCreateRpc = Rpc.make(WS_METHODS.spaceFoldersCreate, {
  payload: Apps.SpaceFolderCreateInput,
  success: Apps.SpaceFolderSummary,
  error: spaceFoldersRpcError,
});
const WsSpaceFoldersUpdateRpc = Rpc.make(WS_METHODS.spaceFoldersUpdate, {
  payload: Apps.SpaceFolderUpdateInput,
  success: Apps.SpaceFolderSummary,
  error: spaceFoldersRpcError,
});
const WsSpaceFoldersDeleteRpc = Rpc.make(WS_METHODS.spaceFoldersDelete, {
  payload: Apps.SpaceFolderDeleteInput,
  success: Apps.SpaceFolderDeleteResult,
  error: spaceFoldersRpcError,
});
const WsSpaceFoldersMoveItemsRpc = Rpc.make(WS_METHODS.spaceFoldersMoveItems, {
  payload: Apps.SpaceFolderMoveItemsInput,
  success: Apps.SpaceFolderMoveItemsResult,
  error: spaceFoldersRpcError,
});
const WsSpaceFoldersResolveDefaultDesignSystemRpc = Rpc.make(
  WS_METHODS.spaceFoldersResolveDefaultDesignSystem,
  {
    payload: Apps.SpaceFolderResolveDefaultDesignSystemInput,
    success: Apps.ResolvedDefaultDesignSystem,
    error: spaceFoldersRpcError,
  },
);
const WsSpaceFoldersSubscribeRpc = Rpc.make(WS_METHODS.spaceFoldersSubscribe, {
  payload: Schema.Struct({}),
  success: Apps.SpaceFolderChanged,
  error: spaceFoldersRpcError,
  stream: true,
});

// bottega: Cross-machine project move RPCs.
const projectMoveRpcError = Schema.Union([
  Apps.ProjectMoveError,
  Apps.ProjectMovedOutError,
  Apps.ProjectMoveInProgressError,
  EnvironmentAuthorizationError,
]);
const WsProjectMovePreflightRpc = Rpc.make(WS_METHODS.projectMovePreflight, {
  payload: Apps.ProjectMovePreflightInput,
  success: Apps.ProjectMovePreflightResult,
  error: projectMoveRpcError,
});
const WsProjectMoveStartRpc = Rpc.make(WS_METHODS.projectMoveStart, {
  payload: Apps.ProjectMoveStartInput,
  success: Apps.ProjectMoveStatus,
  error: projectMoveRpcError,
});
const WsProjectMoveCancelRpc = Rpc.make(WS_METHODS.projectMoveCancel, {
  payload: Apps.ProjectMoveCancelInput,
  success: Apps.ProjectMoveStatus,
  error: projectMoveRpcError,
});
const WsProjectMoveRecheckRpc = Rpc.make(WS_METHODS.projectMoveRecheck, {
  payload: Apps.ProjectMoveRecheckInput,
  success: Apps.ProjectMoveStatus,
  error: projectMoveRpcError,
});
const WsProjectMoveGetStatusRpc = Rpc.make(WS_METHODS.projectMoveGetStatus, {
  payload: Apps.ProjectMoveGetStatusInput,
  success: Schema.NullOr(Apps.ProjectMoveStatus),
  error: projectMoveRpcError,
});
const WsProjectMoveSubscribeRpc = Rpc.make(WS_METHODS.projectMoveSubscribe, {
  payload: Schema.Struct({}),
  success: Apps.ProjectMoveStreamEvent,
  error: projectMoveRpcError,
  stream: true,
});
const WsProjectMoveListMovedOutRpc = Rpc.make(WS_METHODS.projectMoveListMovedOut, {
  payload: Schema.Struct({}),
  success: Apps.ProjectMoveListMovedOutResult,
  error: projectMoveRpcError,
});
const WsProjectMoveListOriginsRpc = Rpc.make(WS_METHODS.projectMoveListOrigins, {
  payload: Schema.Struct({}),
  success: Apps.ProjectMoveListOriginsResult,
  error: projectMoveRpcError,
});
const WsProjectMoveExportReadOnlyArchiveRpc = Rpc.make(
  WS_METHODS.projectMoveExportReadOnlyArchive,
  {
    payload: Apps.ProjectMoveExportReadOnlyArchiveInput,
    success: Apps.ProjectMoveExportReadOnlyArchiveResult,
    error: projectMoveRpcError,
  },
);
const WsProjectMoveAcceptProposalRpc = Rpc.make(WS_METHODS.projectMoveAcceptProposal, {
  payload: Apps.ProjectMoveAcceptProposalInput,
  success: Apps.ProjectMoveAcceptProposalResult,
  error: projectMoveRpcError,
});
const WsProjectMoveDeclineProposalRpc = Rpc.make(WS_METHODS.projectMoveDeclineProposal, {
  payload: Apps.ProjectMoveDeclineProposalInput,
  success: Schema.Struct({}),
  error: projectMoveRpcError,
});

// bottega: Unified In-Place Action Cards RPCs.
const bottegaActionsRpcError = Schema.Union([
  Apps.BottegaActionError,
  EnvironmentAuthorizationError,
]);
const WsActionsListForScopeRpc = Rpc.make(WS_METHODS.actionsListForScope, {
  payload: Apps.BottegaActionScopeInput,
  success: Apps.BottegaActionListResult,
  error: bottegaActionsRpcError,
});
const WsActionsExecuteRpc = Rpc.make(WS_METHODS.actionsExecute, {
  payload: Apps.BottegaActionExecuteInput,
  success: Apps.BottegaActionExecuteResponse,
  error: bottegaActionsRpcError,
});
const WsActionsSubscribeRpc = Rpc.make(WS_METHODS.actionsSubscribe, {
  payload: Apps.BottegaActionScopeInput,
  success: Apps.BottegaActionStreamEvent,
  error: bottegaActionsRpcError,
  stream: true,
});

// bottega: Inline Questions RPCs and live per-thread stream subscription.
const bottegaInlineQuestionRpcError = Schema.Union([
  Apps.InlineQuestionRpcError,
  EnvironmentAuthorizationError,
]);
const WsInlineQuestionGetDriverReadinessRpc = Rpc.make(
  WS_METHODS.inlineQuestionGetDriverReadiness,
  {
    payload: Apps.InlineQuestionGetDriverReadinessInput,
    success: Apps.InlineQuestionGetDriverReadinessResult,
    error: bottegaInlineQuestionRpcError,
  },
);
const WsInlineQuestionListSummaryRpc = Rpc.make(WS_METHODS.inlineQuestionListSummary, {
  payload: Apps.InlineQuestionListSummaryInput,
  success: Apps.InlineQuestionListSummaryResult,
  error: bottegaInlineQuestionRpcError,
});
const WsInlineQuestionGetDetailRpc = Rpc.make(WS_METHODS.inlineQuestionGetDetail, {
  payload: Apps.InlineQuestionGetDetailInput,
  success: Apps.InlineQuestionGetDetailResult,
  error: bottegaInlineQuestionRpcError,
});
const WsInlineQuestionAskRpc = Rpc.make(WS_METHODS.inlineQuestionAsk, {
  payload: Apps.InlineQuestionAskInput,
  success: Apps.InlineQuestionAskResult,
  error: bottegaInlineQuestionRpcError,
});
const WsInlineQuestionCancelRpc = Rpc.make(WS_METHODS.inlineQuestionCancel, {
  payload: Apps.InlineQuestionCancelInput,
  success: Apps.InlineQuestionCancelResult,
  error: bottegaInlineQuestionRpcError,
});
const WsInlineQuestionRetryRpc = Rpc.make(WS_METHODS.inlineQuestionRetry, {
  payload: Apps.InlineQuestionRetryInput,
  success: Apps.InlineQuestionRetryResult,
  error: bottegaInlineQuestionRpcError,
});
const WsInlineQuestionMarkReadRpc = Rpc.make(WS_METHODS.inlineQuestionMarkRead, {
  payload: Apps.InlineQuestionMarkReadInput,
  success: Apps.InlineQuestionMarkReadResult,
  error: bottegaInlineQuestionRpcError,
});
const WsInlineQuestionSetResolvedRpc = Rpc.make(WS_METHODS.inlineQuestionSetResolved, {
  payload: Apps.InlineQuestionSetResolvedInput,
  success: Apps.InlineQuestionSetResolvedResult,
  error: bottegaInlineQuestionRpcError,
});
const WsInlineQuestionDeleteRpc = Rpc.make(WS_METHODS.inlineQuestionDelete, {
  payload: Apps.InlineQuestionDeleteInput,
  success: Apps.InlineQuestionDeleteResult,
  error: bottegaInlineQuestionRpcError,
});
const WsInlineQuestionPromoteToSideChatRpc = Rpc.make(WS_METHODS.inlineQuestionPromoteToSideChat, {
  payload: Apps.InlineQuestionPromoteToSideChatInput,
  success: Apps.InlineQuestionPromoteToSideChatResult,
  error: bottegaInlineQuestionRpcError,
});
const WsInlineQuestionSubscribeRpc = Rpc.make(WS_METHODS.inlineQuestionSubscribe, {
  payload: Apps.InlineQuestionSubscribeInput,
  success: Apps.InlineQuestionStreamEvent,
  error: bottegaInlineQuestionRpcError,
  stream: true,
});

export const ThreadWorkspaceDestination = Schema.Union([
  Schema.Struct({ type: Schema.Literal("project"), projectId: ProjectId }),
  Schema.Struct({ type: Schema.Literal("scratch") }),
  Schema.Struct({ type: Schema.Literal("directory"), path: TrimmedNonEmptyString }),
  Schema.Struct({ type: Schema.Literal("project-directory"), path: TrimmedNonEmptyString }),
]);
export type ThreadWorkspaceDestination = typeof ThreadWorkspaceDestination.Type;

const WsThreadsMoveWorkspaceRpc = Rpc.make(WS_METHODS.threadsMoveWorkspace, {
  payload: Schema.Struct({
    threadId: ThreadId,
    target: ThreadWorkspaceDestination,
  }),
  success: Schema.Struct({ projectId: ProjectId, cwd: TrimmedNonEmptyString }),
  error: Schema.Union([OrchestrationDispatchCommandError, EnvironmentAuthorizationError]),
});

const WsShellOpenInEditorRpc = Rpc.make(WS_METHODS.shellOpenInEditor, {
  payload: LaunchEditorInput,
  error: Schema.Union([ExternalLauncherError, EnvironmentAuthorizationError]),
});

const WsFilesystemGetMetadataRpc = Rpc.make(WS_METHODS.filesystemGetMetadata, {
  payload: FilesystemGetMetadataInput,
  success: FilesystemGetMetadataResult,
  error: EnvironmentAuthorizationError,
});

const WsFilesystemBrowseRpc = Rpc.make(WS_METHODS.filesystemBrowse, {
  payload: FilesystemBrowseInput,
  success: FilesystemBrowseResult,
  error: Schema.Union([FilesystemBrowseError, EnvironmentAuthorizationError]),
});

const WsWorkspaceListFoldersRpc = Rpc.make(WS_METHODS.workspaceListFolders, {
  payload: WorkspaceListFoldersInput,
  success: WorkspaceListFoldersResult,
  error: Schema.Union([WorkspaceFoldersError, EnvironmentAuthorizationError]),
});

const WsWorkspaceScanFoldersRpc = Rpc.make(WS_METHODS.workspaceScanFolders, {
  payload: WorkspaceScanFoldersInput,
  success: WorkspaceScanFoldersResult,
  error: Schema.Union([WorkspaceFoldersError, EnvironmentAuthorizationError]),
});

const WsWorkspaceTaskFolderRpc = Rpc.make(WS_METHODS.workspaceTaskFolder, {
  payload: WorkspaceTaskFolderInput,
  success: WorkspaceTaskFolderResult,
  error: Schema.Union([TaskFolderError, EnvironmentAuthorizationError]),
});

const WsWorkspaceAddTaskFolderRepositoryRpc = Rpc.make(
  WS_METHODS.workspaceAddTaskFolderRepository,
  {
    payload: WorkspaceAddTaskFolderRepositoryInput,
    success: TaskFolder,
    error: Schema.Union([TaskFolderError, EnvironmentAuthorizationError]),
  },
);

const WsWorkspaceLayoutCommandsRpc = Rpc.make(WS_METHODS.workspaceLayoutCommands, {
  payload: WorkspaceLayoutCommandsInput,
  success: WorkspaceLayoutCommandsResult,
  error: Schema.Union([TaskFolderError, EnvironmentAuthorizationError]),
});

const WsWorkspaceApproveLayoutCommandsRpc = Rpc.make(WS_METHODS.workspaceApproveLayoutCommands, {
  payload: WorkspaceApproveLayoutCommandsInput,
  success: WorkspaceLayoutCommandsResult,
  error: Schema.Union([TaskFolderError, EnvironmentAuthorizationError]),
});

const WsAgentSessionsScanRpc = Rpc.make(WS_METHODS.agentSessionsScan, {
  payload: AgentSessionScanInput,
  success: AgentSessionScanResult,
  error: Schema.Union([AgentSessionScanError, EnvironmentAuthorizationError]),
});

const WsAgentSessionsImportRpc = Rpc.make(WS_METHODS.agentSessionsImport, {
  payload: AgentSessionImportInput,
  success: AgentSessionImportResult,
  error: Schema.Union([
    AgentSessionImportProjectChangedError,
    AgentSessionImportProjectNotFoundError,
    AgentSessionScanError,
    EnvironmentAuthorizationError,
  ]),
});

const WsAssetsCreateUrlRpc = Rpc.make(WS_METHODS.assetsCreateUrl, {
  payload: AssetCreateUrlInput,
  success: AssetCreateUrlResult,
  error: Schema.Union([AssetAccessError, EnvironmentAuthorizationError]),
});

// bottega: Read small immutable inline HTML renders directly over the compressed RPC socket.
const WsAssetsReadInlineHtmlRpc = Rpc.make(WS_METHODS.assetsReadInlineHtml, {
  payload: Apps.AssetReadInlineHtmlInput,
  success: Apps.AssetReadInlineHtmlResult,
  error: Schema.Union([AssetAccessError, EnvironmentAuthorizationError]),
});

const WsAssetsPersistChatAttachmentsRpc = Rpc.make(WS_METHODS.assetsPersistChatAttachments, {
  payload: PersistChatAttachmentsInput,
  success: PersistChatAttachmentsResult,
  error: Schema.Union([PersistChatAttachmentsError, EnvironmentAuthorizationError]),
});

const WsAttachmentsCreateUploadUrlRpc = Rpc.make(WS_METHODS.attachmentsCreateUploadUrl, {
  payload: AttachmentCreateUploadUrlInput,
  success: AttachmentCreateUploadUrlResult,
  error: Schema.Union([AttachmentUploadSigningKeyError, EnvironmentAuthorizationError]),
});

const WsAttachmentsDeleteRpc = Rpc.make(WS_METHODS.attachmentsDelete, {
  payload: AttachmentDeleteInput,
  error: EnvironmentAuthorizationError,
});

const WsMcpAppsCallToolRpc = Rpc.make(WS_METHODS.mcpAppsCallTool, {
  payload: McpAppCallToolInput,
  success: McpAppCallToolResult,
  error: Schema.Union([McpAppRequestError, EnvironmentAuthorizationError]),
});

const WsMcpAppsToolInfoRpc = Rpc.make(WS_METHODS.mcpAppsToolInfo, {
  payload: McpAppToolInfoInput,
  success: McpAppToolInfo,
  error: Schema.Union([McpAppRequestError, EnvironmentAuthorizationError]),
});

const WsMcpAppsUpdateModelContextRpc = Rpc.make(WS_METHODS.mcpAppsUpdateModelContext, {
  payload: McpAppUpdateModelContextInput,
  error: Schema.Union([McpAppRequestError, EnvironmentAuthorizationError]),
});

const WsMcpAppsReadResourceRpc = Rpc.make(WS_METHODS.mcpAppsReadResource, {
  payload: McpAppReadResourceInput,
  success: McpAppReadResourceResult,
  error: Schema.Union([McpAppRequestError, EnvironmentAuthorizationError]),
});

const WsProviderUploadFeedbackRpc = Rpc.make(WS_METHODS.providerUploadFeedback, {
  payload: ProviderUploadFeedbackInput,
  success: ProviderUploadFeedbackResult,
  error: Schema.Union([ProviderUploadFeedbackError, EnvironmentAuthorizationError]),
});

const WsProviderMcpSignInStartRpc = Rpc.make(WS_METHODS.providerMcpSignInStart, {
  payload: ProviderMcpSignInStartInput,
  success: ProviderMcpSignInStartResult,
  error: Schema.Union([ProviderMcpSignInError, EnvironmentAuthorizationError]),
});

const WsProviderMcpSignInCompleteRpc = Rpc.make(WS_METHODS.providerMcpSignInComplete, {
  payload: ProviderMcpSignInCompleteInput,
  success: ProviderMcpSignInCompleteResult,
  error: Schema.Union([ProviderMcpSignInError, EnvironmentAuthorizationError]),
});

const WsMcpGatewayServersRpc = Rpc.make(WS_METHODS.mcpGatewayServers, {
  payload: McpGatewayServersInput,
  success: McpGatewayServers,
  error: Schema.Union([ServerSettingsError, EnvironmentAuthorizationError]),
});

const WsMcpServerIconsRpc = Rpc.make(WS_METHODS.mcpServerIcons, {
  payload: Schema.Struct({}),
  success: McpServerIcons,
  error: Schema.Union([ServerSettingsError, EnvironmentAuthorizationError]),
});

const WsMcpGatewaySignInStartRpc = Rpc.make(WS_METHODS.mcpGatewaySignInStart, {
  payload: McpGatewayServerInput,
  success: McpGatewaySignInStartResult,
  error: Schema.Union([ProviderMcpSignInError, EnvironmentAuthorizationError]),
});

const WsMcpGatewaySignInCompleteRpc = Rpc.make(WS_METHODS.mcpGatewaySignInComplete, {
  payload: McpGatewaySignInCompleteInput,
  success: ProviderMcpSignInCompleteResult,
  error: Schema.Union([ProviderMcpSignInError, EnvironmentAuthorizationError]),
});

const WsMcpGatewaySignOutRpc = Rpc.make(WS_METHODS.mcpGatewaySignOut, {
  payload: McpGatewaySignOutInput,
  success: Schema.Void,
  error: Schema.Union([ProviderMcpSignInError, EnvironmentAuthorizationError]),
});

const WsSubscribeVcsBranchRpc = Rpc.make(WS_METHODS.subscribeVcsBranch, {
  payload: VcsStatusInput,
  success: VcsBranchStatus,
  error: Schema.Union([GitManagerServiceError, EnvironmentAuthorizationError]),
  stream: true,
});

const WsVcsRefreshBranchRpc = Rpc.make(WS_METHODS.vcsRefreshBranch, {
  payload: VcsStatusInput,
  success: Schema.Void,
  error: Schema.Union([GitManagerServiceError, EnvironmentAuthorizationError]),
});

const WsSubscribeVcsStatusRpc = Rpc.make(WS_METHODS.subscribeVcsStatus, {
  payload: VcsStatusSubscriptionInput,
  success: VcsStatusStreamEvent,
  error: Schema.Union([GitManagerServiceError, EnvironmentAuthorizationError]),
  stream: true,
});

const WsVcsPullRpc = Rpc.make(WS_METHODS.vcsPull, {
  payload: VcsPullInput,
  success: VcsPullResult,
  error: Schema.Union([GitCommandError, EnvironmentAuthorizationError]),
});

const WsVcsRefreshStatusRpc = Rpc.make(WS_METHODS.vcsRefreshStatus, {
  payload: Schema.Struct({
    ...VcsStatusInput.fields,
    localOnly: Schema.optional(Schema.Boolean),
    /** Omit the full status body when updates already arrive over `subscribeVcsStatus`. */
    omitResult: Schema.optional(Schema.Boolean),
  }),
  success: VcsRefreshStatusResponse,
  error: Schema.Union([GitManagerServiceError, EnvironmentAuthorizationError]),
});

const WsSubscribeWorktreeSetupRpc = Rpc.make(WS_METHODS.subscribeWorktreeSetup, {
  payload: WorktreeSetupSubscribeInput,
  success: WorktreeSetupStreamEvent,
  error: EnvironmentAuthorizationError,
  stream: true,
});

const WsWorktreeSetupCancelRpc = Rpc.make(WS_METHODS.worktreeSetupCancel, {
  payload: WorktreeSetupCancelInput,
  success: WorktreeSetupCancelResult,
  error: EnvironmentAuthorizationError,
});

const WsGitRunStackedActionRpc = Rpc.make(WS_METHODS.gitRunStackedAction, {
  payload: GitRunStackedActionInput,
  success: GitActionProgressEvent,
  error: Schema.Union([GitManagerServiceError, EnvironmentAuthorizationError]),
  stream: true,
});

const WsGitResolvePullRequestRpc = Rpc.make(WS_METHODS.gitResolvePullRequest, {
  payload: GitPullRequestRefInput,
  success: GitResolvePullRequestResult,
  error: Schema.Union([GitManagerServiceError, EnvironmentAuthorizationError]),
});

const WsGitPreparePullRequestThreadRpc = Rpc.make(WS_METHODS.gitPreparePullRequestThread, {
  payload: GitPreparePullRequestThreadInput,
  success: GitPreparePullRequestThreadResult,
  error: Schema.Union([GitManagerServiceError, EnvironmentAuthorizationError]),
});

const WsVcsListRefsRpc = Rpc.make(WS_METHODS.vcsListRefs, {
  payload: VcsListRefsInput,
  success: VcsListRefsResult,
  error: Schema.Union([GitCommandError, EnvironmentAuthorizationError]),
});

const WsVcsCreateWorktreeRpc = Rpc.make(WS_METHODS.vcsCreateWorktree, {
  // Worktrees use the managed folder; required null path preserves compatibility with older servers.
  payload: Schema.Struct({ ...VcsCreateWorktreeInput.fields, path: Schema.Null }),
  success: VcsCreateWorktreeResult,
  error: Schema.Union([GitCommandError, EnvironmentAuthorizationError]),
});

const WsVcsRemoveWorktreeRpc = Rpc.make(WS_METHODS.vcsRemoveWorktree, {
  payload: VcsRemoveWorktreeInput,
  error: Schema.Union([GitCommandError, EnvironmentAuthorizationError]),
});

const WsVcsCreateRefRpc = Rpc.make(WS_METHODS.vcsCreateRef, {
  payload: VcsCreateRefInput,
  success: VcsCreateRefResult,
  error: Schema.Union([GitCommandError, EnvironmentAuthorizationError]),
});

const WsVcsSwitchRefRpc = Rpc.make(WS_METHODS.vcsSwitchRef, {
  payload: VcsSwitchRefInput,
  success: VcsSwitchRefResult,
  error: Schema.Union([GitCommandError, EnvironmentAuthorizationError]),
});

const WsVcsInitRpc = Rpc.make(WS_METHODS.vcsInit, {
  payload: VcsInitInput,
  error: Schema.Union([VcsError, EnvironmentAuthorizationError]),
});

const WsReviewGetBranchCommitsRpc = Rpc.make(WS_METHODS.reviewGetBranchCommits, {
  payload: ReviewBranchCommitsInput,
  success: ReviewBranchCommitsResult,
  error: Schema.Union([ReviewDiffPreviewError, EnvironmentAuthorizationError]),
});

const WsReviewGetDiffPreviewRpc = Rpc.make(WS_METHODS.reviewGetDiffPreview, {
  payload: ReviewDiffPreviewInput,
  success: ReviewDiffPreviewResult,
  error: Schema.Union([ReviewDiffPreviewError, EnvironmentAuthorizationError]),
});

const WsReviewGetDiffFileContentsRpc = Rpc.make(WS_METHODS.reviewGetDiffFileContents, {
  payload: ReviewDiffFileContentsInput,
  success: ReviewDiffFileContentsResult,
  error: Schema.Union([ReviewDiffPreviewError, EnvironmentAuthorizationError]),
});

const WsTerminalOpenRpc = Rpc.make(WS_METHODS.terminalOpen, {
  payload: TerminalOpenInput,
  success: TerminalSessionSnapshot,
  error: Schema.Union([TerminalError, EnvironmentAuthorizationError]),
});

const WsTerminalAttachRpc = Rpc.make(WS_METHODS.terminalAttach, {
  payload: TerminalAttachInput,
  success: TerminalAttachStreamEvent,
  error: Schema.Union([TerminalError, EnvironmentAuthorizationError]),
  stream: true,
});

const WsTerminalObserveRpc = Rpc.make(WS_METHODS.terminalObserve, {
  payload: TerminalObserveInput,
  success: TerminalAttachStreamEvent,
  error: Schema.Union([TerminalError, EnvironmentAuthorizationError]),
  stream: true,
});

const WsTerminalWriteRpc = Rpc.make(WS_METHODS.terminalWrite, {
  payload: TerminalWriteInput,
  error: Schema.Union([TerminalError, EnvironmentAuthorizationError]),
});

const WsTerminalResizeRpc = Rpc.make(WS_METHODS.terminalResize, {
  payload: TerminalResizeInput,
  error: Schema.Union([TerminalError, EnvironmentAuthorizationError]),
});

const WsTerminalClearRpc = Rpc.make(WS_METHODS.terminalClear, {
  payload: TerminalClearInput,
  error: Schema.Union([TerminalError, EnvironmentAuthorizationError]),
});

const WsTerminalCloseRpc = Rpc.make(WS_METHODS.terminalClose, {
  payload: TerminalCloseInput,
  error: Schema.Union([TerminalError, EnvironmentAuthorizationError]),
});

const WsPreviewOpenRpc = Rpc.make(WS_METHODS.previewOpen, {
  payload: PreviewOpenInput,
  success: PreviewSessionSnapshot,
  error: Schema.Union([PreviewError, EnvironmentAuthorizationError]),
});

// bottega: Resolve a persisted Open Artifact card's live loopback URL without opening a server browser tab.
const WsPreviewResolveArtifactRpc = Rpc.make(WS_METHODS.previewResolveArtifact, {
  payload: PreviewResolveArtifactInput,
  success: PreviewResolveArtifactResult,
  error: Schema.Union([OpenArtifactUnavailableError, EnvironmentAuthorizationError]),
});

const WsPreviewResizeRpc = Rpc.make(WS_METHODS.previewResize, {
  payload: PreviewResizeInput,
  success: PreviewSessionSnapshot,
  error: Schema.Union([PreviewError, EnvironmentAuthorizationError]),
});

const WsPreviewAdjustRpc = Rpc.make(WS_METHODS.previewAdjust, {
  payload: PreviewAdjustInput,
  success: PreviewSessionSnapshot,
  error: Schema.Union([PreviewError, EnvironmentAuthorizationError]),
});

const WsPreviewCloseRpc = Rpc.make(WS_METHODS.previewClose, {
  payload: PreviewCloseInput,
  error: Schema.Union([PreviewError, EnvironmentAuthorizationError]),
});

const WsPreviewListRpc = Rpc.make(WS_METHODS.previewList, {
  payload: PreviewListInput,
  success: PreviewListResult,
  error: EnvironmentAuthorizationError,
});

const WsPreviewClearProfileRpc = Rpc.make(WS_METHODS.previewClearProfile, {
  payload: PreviewClearProfileInput,
  error: Schema.Union([PreviewClearProfileError, EnvironmentAuthorizationError]),
});

const WsPreviewReportProfilesRpc = Rpc.make(WS_METHODS.previewReportProfiles, {
  payload: PreviewReportProfilesInput,
  error: EnvironmentAuthorizationError,
});

const WsPreviewReportStatusRpc = Rpc.make(WS_METHODS.previewReportStatus, {
  payload: Schema.Union([PreviewReportStatusInput, PreviewReportOffscreenInput]),
  error: Schema.Union([PreviewError, EnvironmentAuthorizationError]),
});

const WsSubscribePreviewEventsRpc = Rpc.make(WS_METHODS.subscribePreviewEvents, {
  payload: Schema.Struct({}),
  success: PreviewEvent,
  error: EnvironmentAuthorizationError,
  stream: true,
});

const WsSubscribeHtmlPreviewThemeRpc = Rpc.make(WS_METHODS.subscribeHtmlPreviewTheme, {
  payload: Schema.Struct({ threadId: ThreadId, theme: HtmlPreviewTheme }),
  success: Schema.Literal(true),
  error: EnvironmentAuthorizationError,
  stream: true,
});

const WsPreviewStopLocalServerRpc = Rpc.make(WS_METHODS.previewStopLocalServer, {
  payload: PreviewStopLocalServerInput,
  error: Schema.Union([PreviewStopLocalServerError, EnvironmentAuthorizationError]),
});

const WsSubscribeDiscoveredLocalServersRpc = Rpc.make(WS_METHODS.subscribeDiscoveredLocalServers, {
  payload: Schema.Struct({
    configuredUrls: Schema.optional(ConfiguredLocalServerUrls),
  }),
  success: DiscoveredLocalServerList,
  error: EnvironmentAuthorizationError,
  stream: true,
});

const WsDeviceTestHostRpc = Rpc.make(WS_METHODS.deviceTestHost, {
  payload: SshDeviceHostConfig,
  success: DeviceHostSummary,
  error: Schema.Union([DeviceError, EnvironmentAuthorizationError]),
});

const WsDeviceEasAccountRpc = Rpc.make(WS_METHODS.deviceEasAccount, {
  payload: DeviceEasAccountInput,
  success: DeviceEasAccount,
  error: Schema.Union([DeviceEasAccountError, EnvironmentAuthorizationError]),
});

const WsDeviceSimlockIdentityRpc = Rpc.make(WS_METHODS.deviceSimlockIdentity, {
  payload: DeviceSimlockIdentityInput,
  success: DeviceSimlockIdentity,
  error: Schema.Union([DeviceSimlockIdentityError, EnvironmentAuthorizationError]),
});

const WsDeviceListRpc = Rpc.make(WS_METHODS.deviceList, {
  payload: DeviceListInput,
  success: DeviceServiceState,
  error: Schema.Union([DeviceError, EnvironmentAuthorizationError]),
});

const WsDeviceConfigureRpc = Rpc.make(WS_METHODS.deviceConfigure, {
  payload: DeviceConfigureInput,
  success: DeviceServiceState,
  error: Schema.Union([DeviceError, EnvironmentAuthorizationError]),
});

const WsDeviceOpenRpc = Rpc.make(WS_METHODS.deviceOpen, {
  payload: DeviceOpenInput,
  success: DeviceSession,
  error: Schema.Union([DeviceError, EnvironmentAuthorizationError]),
});

const WsDeviceCloseRpc = Rpc.make(WS_METHODS.deviceClose, {
  payload: DeviceCloseInput,
  error: Schema.Union([DeviceError, EnvironmentAuthorizationError]),
});

const WsDeviceShutdownRpc = Rpc.make(WS_METHODS.deviceShutdown, {
  payload: DeviceShutdownInput,
  error: Schema.Union([DeviceError, EnvironmentAuthorizationError]),
});

// bottega: Permanently delete a local simulator or emulator.
const WsDeviceDeleteRpc = Rpc.make(WS_METHODS.deviceDelete, {
  payload: DeviceDeleteInput,
  success: DeviceDeleteResult,
  error: Schema.Union([DeviceError, EnvironmentAuthorizationError]),
});

// bottega: Inspect local Android AVD directory presets and custom paths.
const WsDeviceInspectAndroidAvdDirectoryRpc = Rpc.make(
  WS_METHODS.deviceInspectAndroidAvdDirectory,
  {
    payload: DeviceInspectAndroidAvdDirectoryInput,
    success: DeviceInspectAndroidAvdDirectoryResult,
    error: Schema.Union([DeviceError, EnvironmentAuthorizationError]),
  },
);

const WsDeviceDetailRpc = Rpc.make(WS_METHODS.deviceDetail, {
  payload: DeviceDetailInput,
  success: DeviceDetail,
  error: Schema.Union([DeviceError, EnvironmentAuthorizationError]),
});

const WsDeviceActionRpc = Rpc.make(WS_METHODS.deviceAction, {
  payload: DeviceActionInput,
  success: DeviceDetail,
  error: Schema.Union([DeviceError, EnvironmentAuthorizationError]),
});

const WsSubscribeDeviceStateRpc = Rpc.make(WS_METHODS.subscribeDeviceState, {
  payload: Schema.Struct({}),
  success: DeviceServiceState,
  error: EnvironmentAuthorizationError,
  stream: true,
});

const WsOrchestrationV2DispatchCommandRpc = Rpc.make(ORCHESTRATION_V2_WS_METHODS.dispatchCommand, {
  payload: OrchestrationV2RpcSchemas.dispatchCommand.input,
  success: OrchestrationV2RpcSchemas.dispatchCommand.output,
  error: Schema.Union([OrchestrationV2DispatchCommandError, EnvironmentAuthorizationError]),
});

const WsOrchestrationV2GetTurnDiffRpc = Rpc.make(ORCHESTRATION_V2_WS_METHODS.getTurnDiff, {
  payload: OrchestrationV2RpcSchemas.getTurnDiff.input,
  success: OrchestrationV2RpcSchemas.getTurnDiff.output,
  error: Schema.Union([OrchestrationGetTurnDiffError, EnvironmentAuthorizationError]),
});

const WsOrchestrationV2GetFullThreadDiffRpc = Rpc.make(
  ORCHESTRATION_V2_WS_METHODS.getFullThreadDiff,
  {
    payload: OrchestrationV2RpcSchemas.getFullThreadDiff.input,
    success: OrchestrationV2RpcSchemas.getFullThreadDiff.output,
    error: Schema.Union([OrchestrationGetFullThreadDiffError, EnvironmentAuthorizationError]),
  },
);

const WsOrchestrationV2SearchThreadRpc = Rpc.make(ORCHESTRATION_V2_WS_METHODS.searchThread, {
  payload: OrchestrationV2SearchThreadInput,
  success: OrchestrationV2SearchThreadResult,
  error: Schema.Union([OrchestrationV2SearchThreadError, EnvironmentAuthorizationError]),
});

const WsOrchestrationV2SearchThreadStreamRpc = Rpc.make(
  ORCHESTRATION_V2_WS_METHODS.searchThreadStream,
  {
    payload: OrchestrationV2SearchThreadInput,
    success: OrchestrationV2SearchThreadResult,
    error: Schema.Union([OrchestrationV2SearchThreadError, EnvironmentAuthorizationError]),
    stream: true,
  },
);

const WsOrchestrationV2SearchThreadsRpc = Rpc.make(ORCHESTRATION_V2_WS_METHODS.searchThreads, {
  payload: OrchestrationV2SearchThreadsInput,
  success: OrchestrationV2SearchThreadsResult,
  error: Schema.Union([OrchestrationSearchThreadsError, EnvironmentAuthorizationError]),
});

const WsOrchestrationV2GetArchivedShellSnapshotRpc = Rpc.make(
  ORCHESTRATION_V2_WS_METHODS.getArchivedShellSnapshot,
  {
    payload: OrchestrationV2RpcSchemas.getArchivedShellSnapshot.input,
    success: OrchestrationV2RpcSchemas.getArchivedShellSnapshot.output,
    error: Schema.Union([OrchestrationV2GetShellSnapshotError, EnvironmentAuthorizationError]),
  },
);

const WsOrchestrationV2GetThreadFamilyRpc = Rpc.make(ORCHESTRATION_V2_WS_METHODS.getThreadFamily, {
  payload: OrchestrationV2RpcSchemas.getThreadFamily.input,
  success: OrchestrationV2RpcSchemas.getThreadFamily.output,
  error: Schema.Union([OrchestrationV2GetShellSnapshotError, EnvironmentAuthorizationError]),
});

const WsOrchestrationV2GetThreadTitlesRpc = Rpc.make(ORCHESTRATION_V2_WS_METHODS.getThreadTitles, {
  payload: OrchestrationV2RpcSchemas.getThreadTitles.input,
  success: OrchestrationV2RpcSchemas.getThreadTitles.output,
  error: Schema.Union([OrchestrationV2GetShellSnapshotError, EnvironmentAuthorizationError]),
});

const WsOrchestrationV2GetThreadLinkMetadataRpc = Rpc.make(
  ORCHESTRATION_V2_WS_METHODS.getThreadLinkMetadata,
  {
    payload: OrchestrationV2RpcSchemas.getThreadLinkMetadata.input,
    success: OrchestrationV2RpcSchemas.getThreadLinkMetadata.output,
    error: Schema.Union([OrchestrationV2GetShellSnapshotError, EnvironmentAuthorizationError]),
  },
);

const WsOrchestrationV2GetWorktreeThreadIdsRpc = Rpc.make(
  ORCHESTRATION_V2_WS_METHODS.getWorktreeThreadIds,
  {
    payload: OrchestrationV2RpcSchemas.getWorktreeThreadIds.input,
    success: OrchestrationV2RpcSchemas.getWorktreeThreadIds.output,
    error: Schema.Union([OrchestrationV2GetShellSnapshotError, EnvironmentAuthorizationError]),
  },
);

const WsOrchestrationV2GetOlderSettledThreadsRpc = Rpc.make(
  ORCHESTRATION_V2_WS_METHODS.getOlderSettledThreads,
  {
    payload: OrchestrationV2RpcSchemas.getOlderSettledThreads.input,
    success: OrchestrationV2RpcSchemas.getOlderSettledThreads.output,
    error: Schema.Union([OrchestrationV2GetShellSnapshotError, EnvironmentAuthorizationError]),
  },
);

const WsOrchestrationV2GetThreadProjectionRpc = Rpc.make(
  ORCHESTRATION_V2_WS_METHODS.getThreadProjection,
  {
    payload: OrchestrationV2RpcSchemas.getThreadProjection.input,
    success: OrchestrationV2RpcSchemas.getThreadProjection.output,
    error: Schema.Union([OrchestrationV2GetThreadProjectionError, EnvironmentAuthorizationError]),
  },
);

const WsOrchestrationV2StopWorkflowRpc = Rpc.make(ORCHESTRATION_V2_WS_METHODS.stopWorkflow, {
  payload: OrchestrationV2RpcSchemas.stopWorkflow.input,
  success: OrchestrationV2RpcSchemas.stopWorkflow.output,
  error: Schema.Union([OrchestrationV2StopWorkflowError, EnvironmentAuthorizationError]),
});

// bottega: Provider terminals can be stopped independently of the foreground turn.
const WsStopBackgroundCommandsRpc = Rpc.make(ORCHESTRATION_V2_WS_METHODS.stopBackgroundCommands, {
  payload: Apps.StopBackgroundCommandsInput,
  success: Schema.Void,
  error: Schema.Union([Apps.StopBackgroundCommandsError, EnvironmentAuthorizationError]),
});

// bottega: Optional context inspection uses the thread read grant.
const WsGetContextBreakdownRpc = Rpc.make(ORCHESTRATION_V2_WS_METHODS.getContextBreakdown, {
  payload: Apps.GetContextBreakdownInput,
  success: Schema.NullOr(Apps.ContextBreakdown),
  error: Schema.Union([OrchestrationV2GetThreadProjectionError, EnvironmentAuthorizationError]),
});

const WsOrchestrationV2ForceStopThreadRpc = Rpc.make(ORCHESTRATION_V2_WS_METHODS.forceStopThread, {
  payload: OrchestrationV2RpcSchemas.forceStopThread.input,
  success: OrchestrationV2RpcSchemas.forceStopThread.output,
  error: Schema.Union([OrchestrationV2ForceStopThreadError, EnvironmentAuthorizationError]),
});

const WsOrchestrationV2GetWorkflowScriptRpc = Rpc.make(
  ORCHESTRATION_V2_WS_METHODS.getWorkflowScript,
  {
    payload: OrchestrationV2RpcSchemas.getWorkflowScript.input,
    success: OrchestrationV2RpcSchemas.getWorkflowScript.output,
    error: Schema.Union([OrchestrationGetWorkflowScriptError, EnvironmentAuthorizationError]),
  },
);

const WsOrchestrationV2GetNativeChildWorkRpc = Rpc.make(
  ORCHESTRATION_V2_WS_METHODS.getNativeChildWork,
  {
    payload: OrchestrationV2RpcSchemas.getNativeChildWork.input,
    success: OrchestrationV2RpcSchemas.getNativeChildWork.output,
    error: Schema.Union([OrchestrationV2GetNativeChildWorkError, EnvironmentAuthorizationError]),
  },
);

const WsOrchestrationV2GetTurnItemRpc = Rpc.make(ORCHESTRATION_V2_WS_METHODS.getTurnItem, {
  payload: OrchestrationV2RpcSchemas.getTurnItem.input,
  success: OrchestrationV2RpcSchemas.getTurnItem.output,
  error: Schema.Union([OrchestrationV2GetThreadProjectionError, EnvironmentAuthorizationError]),
});

const WsOrchestrationV2LaunchThreadRpc = Rpc.make(ORCHESTRATION_V2_WS_METHODS.launchThread, {
  payload: OrchestrationV2RpcSchemas.launchThread.input,
  success: OrchestrationV2RpcSchemas.launchThread.output,
  error: Schema.Union([OrchestrationV2ThreadLaunchError, EnvironmentAuthorizationError]),
});

export const WsOrchestrationV2SubscribeShellRpc = Rpc.make(
  ORCHESTRATION_V2_WS_METHODS.subscribeShell,
  {
    payload: OrchestrationV2RpcSchemas.subscribeShell.input,
    success: OrchestrationV2RpcSchemas.subscribeShell.output,
    error: Schema.Union([OrchestrationV2GetShellSnapshotError, EnvironmentAuthorizationError]),
    stream: true,
  },
);

const WsOrchestrationV2SubscribeThreadRpc = Rpc.make(ORCHESTRATION_V2_WS_METHODS.subscribeThread, {
  payload: OrchestrationV2RpcSchemas.subscribeThread.input,
  success: OrchestrationV2RpcSchemas.subscribeThread.output,
  error: Schema.Union([OrchestrationV2GetThreadProjectionError, EnvironmentAuthorizationError]),
  stream: true,
});

const WsOrchestrationV2SubscribeCommandOutputRpc = Rpc.make(
  ORCHESTRATION_V2_WS_METHODS.subscribeCommandOutput,
  {
    payload: OrchestrationV2RpcSchemas.subscribeCommandOutput.input,
    success: OrchestrationV2RpcSchemas.subscribeCommandOutput.output,
    error: Schema.Union([OrchestrationV2CommandOutputError, EnvironmentAuthorizationError]),
    stream: true,
  },
);

const WsOrchestrationV2SubscribePromptSuggestionRpc = Rpc.make(
  ORCHESTRATION_V2_WS_METHODS.subscribePromptSuggestion,
  {
    payload: OrchestrationV2RpcSchemas.subscribePromptSuggestion.input,
    success: OrchestrationV2RpcSchemas.subscribePromptSuggestion.output,
    error: EnvironmentAuthorizationError,
    stream: true,
  },
);

const WsSubscribeTerminalMetadataRpc = Rpc.make(WS_METHODS.subscribeTerminalMetadata, {
  payload: Schema.Struct({}),
  success: TerminalMetadataStreamEvent,
  error: EnvironmentAuthorizationError,
  stream: true,
});

export const WsSubscribeServerConfigRpc = Rpc.make(WS_METHODS.subscribeServerConfig, {
  payload: Schema.Struct({
    /** Skip keybinding rules and updates for clients without a keybinding UI. */
    omitKeybindings: Schema.optional(Schema.Boolean),
    /** Send only keybinding rules that differ from defaults when `keybindingsDefaultsDigest` matches. */
    keybindingsOverridesOnly: Schema.optional(Schema.Boolean),
    /** Compiled digest of client default keybindings; mismatches fall back to full keybindings. */
    keybindingsDefaultsDigest: Schema.optional(TrimmedNonEmptyString),
    /** Strip default `ServerSettings` fields (`compactSnapshot` / `settingsPatched`) when `settingsDefaultsDigest` matches. */
    sparseSettings: Schema.optional(Schema.Boolean),
    /** Compiled digest of client default `ServerSettings`; mismatches fall back to full settings. */
    settingsDefaultsDigest: Schema.optional(TrimmedNonEmptyString),
    /** Opt-in protects older clients that reject unknown theme event types. */
    environmentThemes: Schema.optional(Schema.Boolean),
    usageLimitSources: Schema.optional(Schema.Boolean),
    hostPressure: Schema.optional(Schema.Boolean),
    /** Advertise client handling before the server offers /usage-limits, or older clients send it as a prompt. */
    usageLimitsCommand: Schema.optional(Schema.Boolean),
    /** Omit per-cwd provider snapshots; the client fetches its cwd through `server.refreshProviders`. */
    workspaceSnapshotsOnDemand: Schema.optional(Schema.Boolean),
    /** With on-demand snapshots, also omit machine slash commands and skills a cwd snapshot replaces. */
    providerCatalogsOnDemand: Schema.optional(Schema.Boolean),
    /**
     * With on-demand catalogs, send a `catalogDigest` in place of the machine slash command names
     * and skills. The client keeps the lists it holds and loads new ones with a cwd snapshot.
     */
    providerCatalogDigests: Schema.optional(Schema.Boolean),
    /** Send provider changes as `providerStatusDeltas`; older clients reject the event type. */
    providerStatusDeltas: Schema.optional(Schema.Boolean),
    /**
     * Send model option descriptors that repeat once, in `modelCapabilityProfiles`, with the models
     * pointing at them by `optionProfileId`. A snapshot that uses it arrives as `compactSnapshot`.
     */
    modelCapabilityProfiles: Schema.optional(Schema.Boolean),
    /** Send late open/endpoint discovery as `discoveryUpdated`; older clients reject the event type. */
    discoveryDeltas: Schema.optional(Schema.Boolean),
    /** Send checkedAt-only provider and usage-limit polls as `checkStampsUpdated`; older clients reject the event type. */
    checkStampDeltas: Schema.optional(Schema.Boolean),
    /**
     * Digest from `serverConfigSnapshotDigest` of the `ServerConfig` this client already holds.
     * When it matches, the server replies with `snapshotUnchanged` instead of resending the
     * snapshot; older servers ignore it and send the full snapshot.
     */
    knownConfigDigest: Schema.optional(TrimmedNonEmptyString),
  }),
  success: ServerConfigStreamEvent,
  error: Schema.Union([KeybindingsConfigError, ServerSettingsError, EnvironmentAuthorizationError]),
  stream: true,
});

// bottega: Deliver only the check time for the caller's Connect grant.
const WsSubscribeConnectChecksRpc = Rpc.make(WS_METHODS.subscribeConnectChecks, {
  payload: Schema.Struct({}),
  success: Apps.ConnectCheckNotification,
  error: EnvironmentAuthorizationError,
  stream: true,
});

const WsSubscribeServerLifecycleRpc = Rpc.make(WS_METHODS.subscribeServerLifecycle, {
  payload: Schema.Struct({}),
  success: ServerLifecycleStreamEvent,
  error: EnvironmentAuthorizationError,
  stream: true,
});

const WsWorkflowsSubscribeRpc = Rpc.make(WS_METHODS.workflowsSubscribe, {
  payload: WorkflowRunsSubscribeInput,
  success: WorkflowRunsUpdate,
  error: EnvironmentAuthorizationError,
  stream: true,
});

const WsWorkflowsCountsRpc = Rpc.make(WS_METHODS.workflowsCounts, {
  payload: WorkflowRunsSubscribeInput,
  success: WorkflowCounts,
  error: EnvironmentAuthorizationError,
  stream: true,
});

const WsWorkflowsGetRpc = Rpc.make(WS_METHODS.workflowsGet, {
  payload: WorkflowRunGetInput,
  success: WorkflowRunDetail,
  error: Schema.Union([WorkflowRequestError, EnvironmentAuthorizationError]),
});

const WsWorkflowsAboutRpc = Rpc.make(WS_METHODS.workflowsAbout, {
  payload: WorkflowRunsAboutInput,
  success: WorkflowRunsAbout,
  error: Schema.Union([WorkflowRequestError, EnvironmentAuthorizationError]),
});

const WsWorkflowsAnswerRpc = Rpc.make(WS_METHODS.workflowsAnswer, {
  payload: WorkflowAnswerInput,
  error: Schema.Union([WorkflowRequestError, EnvironmentAuthorizationError]),
});

const WsWorkflowsResumeRpc = Rpc.make(WS_METHODS.workflowsResume, {
  payload: WorkflowRunResumeInput,
  error: Schema.Union([WorkflowRequestError, EnvironmentAuthorizationError]),
});

const WsWorkflowsCancelRpc = Rpc.make(WS_METHODS.workflowsCancel, {
  payload: WorkflowRunCancelInput,
  error: Schema.Union([WorkflowRequestError, EnvironmentAuthorizationError]),
});

const WsWorkflowsGetDefinitionRpc = Rpc.make(WS_METHODS.workflowsGetDefinition, {
  payload: WorkflowDefinitionGetInput,
  success: WorkflowDefinitionFiles,
  error: EnvironmentAuthorizationError,
});

const WsWorkflowsSaveDefinitionRpc = Rpc.make(WS_METHODS.workflowsSaveDefinition, {
  payload: WorkflowDefinitionSaveInput,
  success: WorkflowDefinitionChangeResult,
  error: EnvironmentAuthorizationError,
});

const WsWorkflowsDeleteDefinitionRpc = Rpc.make(WS_METHODS.workflowsDeleteDefinition, {
  payload: WorkflowDefinitionDeleteInput,
  success: WorkflowDefinitionChangeResult,
  error: EnvironmentAuthorizationError,
});

const WsScheduledTasksSubscribeRpc = Rpc.make(WS_METHODS.scheduledTasksSubscribe, {
  payload: ScheduledTaskListInput,
  success: ScheduledTaskListResult,
  error: Schema.Union([ScheduledTaskError, EnvironmentAuthorizationError]),
  stream: true,
});

const WsScheduledTasksUpsertRpc = Rpc.make(WS_METHODS.scheduledTasksUpsert, {
  payload: ScheduledTaskUpsertInput,
  success: ScheduledTaskMutationResult,
  error: Schema.Union([ScheduledTaskError, EnvironmentAuthorizationError]),
});

const WsScheduledTasksSetEnabledRpc = Rpc.make(WS_METHODS.scheduledTasksSetEnabled, {
  payload: ScheduledTaskSetEnabledInput,
  success: ScheduledTaskMutationResult,
  error: Schema.Union([ScheduledTaskError, EnvironmentAuthorizationError]),
});

const WsScheduledTasksDeleteRpc = Rpc.make(WS_METHODS.scheduledTasksDelete, {
  payload: ScheduledTaskDeleteInput,
  success: ScheduledTaskDeleteResult,
  error: Schema.Union([ScheduledTaskError, EnvironmentAuthorizationError]),
});

const WsScheduledTasksRunNowRpc = Rpc.make(WS_METHODS.scheduledTasksRunNow, {
  payload: ScheduledTaskRunNowInput,
  success: ScheduledTaskRunNowResult,
  error: Schema.Union([ScheduledTaskError, EnvironmentAuthorizationError]),
});

const WsScheduledTasksRotateWebhookTokenRpc = Rpc.make(
  WS_METHODS.scheduledTasksRotateWebhookToken,
  {
    payload: ScheduledTaskRotateWebhookTokenInput,
    success: ScheduledTaskMutationResult,
    error: Schema.Union([ScheduledTaskError, EnvironmentAuthorizationError]),
  },
);

const WsHomeWidgetsSubscribeRpc = Rpc.make(WS_METHODS.homeWidgetsSubscribe, {
  payload: HomeWidgetListInput,
  success: HomeWidgetListResult,
  error: Schema.Union([HomeWidgetError, EnvironmentAuthorizationError]),
  stream: true,
});

const WsHomeWidgetsDeleteRpc = Rpc.make(WS_METHODS.homeWidgetsDelete, {
  payload: HomeWidgetDeleteInput,
  success: HomeWidgetDeleteResult,
  error: Schema.Union([HomeWidgetError, EnvironmentAuthorizationError]),
});

const WsHomeWidgetsApplyEditsRpc = Rpc.make(WS_METHODS.homeWidgetsApplyEdits, {
  payload: HomeWidgetApplyEditsInput,
  success: HomeWidgetApplyEditsResult,
  error: Schema.Union([HomeWidgetError, EnvironmentAuthorizationError]),
});

const WsGuestShareCreateRpc = Rpc.make(WS_METHODS.guestShareCreate, {
  payload: GuestShareCreateInput,
  success: GuestShareCreateResult,
  error: Schema.Union([GuestShareCreateError, EnvironmentAuthorizationError]),
});

const WsGuestShareListRpc = Rpc.make(WS_METHODS.guestShareList, {
  payload: Schema.Struct({}),
  success: GuestShareListResult,
  error: Schema.Union([OrchestrationV2GetShellSnapshotError, EnvironmentAuthorizationError]),
});

const WsSecretsAnswerRequestRpc = Rpc.make(WS_METHODS.secretsAnswerRequest, {
  payload: SecretRequestAnswerInput,
  error: Schema.Union([SecretRequestError, EnvironmentAuthorizationError]),
});

const WsSecretsStorePastedRpc = Rpc.make(WS_METHODS.secretsStorePasted, {
  payload: SecretStorePastedInput,
  success: SecretStorePastedResult,
  error: Schema.Union([SecretRequestError, EnvironmentAuthorizationError]),
});

const WsAgentFeedbackAnswerRequestRpc = Rpc.make(WS_METHODS.agentFeedbackAnswerRequest, {
  payload: AgentFeedbackAnswerInput,
  error: Schema.Union([AgentFeedbackRequestError, EnvironmentAuthorizationError]),
});

const WsScheduledTasksListWebhookDeliveriesRpc = Rpc.make(
  WS_METHODS.scheduledTasksListWebhookDeliveries,
  {
    payload: ScheduledTaskListWebhookDeliveriesInput,
    success: ScheduledTaskListWebhookDeliveriesResult,
    error: Schema.Union([ScheduledTaskError, EnvironmentAuthorizationError]),
  },
);

const WsScheduledTasksGetWebhookDeliveryRpc = Rpc.make(
  WS_METHODS.scheduledTasksGetWebhookDelivery,
  {
    payload: ScheduledTaskGetWebhookDeliveryInput,
    success: ScheduledTaskGetWebhookDeliveryResult,
    error: Schema.Union([ScheduledTaskError, EnvironmentAuthorizationError]),
  },
);

const WsSubscribeAuthAccessRpc = Rpc.make(WS_METHODS.subscribeAuthAccess, {
  payload: Schema.Struct({}),
  success: AuthAccessStreamEvent,
  error: Schema.Union([AuthAccessStreamError, EnvironmentAuthorizationError]),
  stream: true,
});

const WsSubscribeResourceTelemetryRpc = Rpc.make(WS_METHODS.subscribeResourceTelemetry, {
  payload: Schema.Struct({}),
  success: ResourceTelemetrySnapshot,
  error: EnvironmentAuthorizationError,
  stream: true,
});

export class RpcScopeAuthorization extends RpcMiddleware.Service<RpcScopeAuthorization>()(
  "t3/contracts/RpcScopeAuthorization",
  { error: EnvironmentAuthorizationError },
) {}

export const WsRpcGroup = RpcGroup.make(
  WsIssuesListRpc,
  WsIssuesSummariesRpc,
  WsIssuesDetailRpc,
  WsIssuesCommentsRpc,
  WsIssuesTemplatesRpc,
  WsIssuesCandidatesRpc,
  WsIssuesLinkedThreadsRpc,
  WsIssuesCreateRpc,
  WsIssuesCommentRpc,
  WsIssuesUpdateRpc,
  WsIssuesSetStateRpc,
  WsIssuesReactRpc,
  WsIssueTrackersListRpc,
  WsIssueTrackersConnectRpc,
  WsIssueTrackersBindProjectRpc,
  WsGuestShareCreateRpc,
  WsGuestShareListRpc,
  WsServerProbeRpc,
  WsServerGetConfigRpc,
  WsServerRefreshProvidersRpc,
  WsToolsListRpc,
  WsToolsAgentMcpServersRpc,
  WsServerUpdateProviderRpc,
  WsProviderConsumeResetCreditRpc,
  WsProviderAuthStartRpc,
  WsProviderAuthCompleteRpc,
  WsChatGptReconnectProfileRpc,
  WsChatGptImportProfileRpc,
  WsChatGptHandoffSubscribeRpc,
  WsProviderAuthRespondRpc,
  WsProviderAuthCancelRpc,
  WsProviderAuthRemoveMethodRpc,
  WsProviderAuthLogoutRpc,
  WsProviderAuthSubscribeRpc,
  WsProviderInstallStartRpc,
  WsProviderInstallCancelRpc,
  WsProviderInstallSubscribeRpc,
  WsProviderInstallRemoveRpc,
  WsServerUpdateServerRpc,
  WsServerGetNpmReleaseRpc,
  WsServerUpdateServerWithProgressRpc,
  WsServerCommitDesktopUpdateRpc,
  WsServerUpsertKeybindingRpc,
  WsServerRemoveKeybindingRpc,
  WsServerRunStorageCleanupRpc,
  WsServerGetStorageCleanupReportRpc,
  WsServerGetDatabaseStorageRpc,
  WsServerGetSettingsRpc,
  WsServerReclaimDatabaseSpaceRpc,
  WsServerUpdateSettingsRpc,
  WsPeerLinksListRpc,
  WsPeerLinksNamesRpc,
  WsThreadHandoffOptionsRpc,
  WsThreadHandoffStartRpc,
  WsThreadHandoffCancelRpc,
  WsThreadHandoffAdoptRpc,
  // bottega: Route changes use the same permission as linking.
  WsPeerLinksUpdateRoutesRpc,
  WsPeerLinksLinkRpc,
  WsPeerLinksUnlinkRpc,
  WsPeerLinksRevokeRetiredRpc,
  WsPeerLinksConfirmRevocationRpc,
  WsPeerLinksAnswerRequestRpc,
  WsPeerLinksSubscribeThreadRpc,
  WsPeerLinksThreadHistoryPageRpc,
  WsPeerLinksThreadItemRpc,
  WsPeerLinksPairClientRpc,
  WsPeerLinksPairLinkRpc,
  WsServerDiscoverSourceControlRpc,
  WsServerCheckSecretSourceRpc,
  WsServerSearchAcpRegistryRpc,
  WsServerPrepareAcpRegistryAgentRpc,
  WsServerUninstallAcpRegistryManagedBinaryRpc,
  WsServerAcceptAcpRegistryUrlAuthRpc,
  WsServerListAcpRegistrySessionsRpc,
  WsServerImportAcpRegistrySessionRpc,
  WsServerDeleteAcpRegistrySessionRpc,
  WsServerListAcpRegistryProvidersRpc,
  WsServerGetProviderRuntimeModeLimitsRpc,
  WsServerSetAcpRegistryProviderRpc,
  WsServerDisableAcpRegistryProviderRpc,
  WsServerLogoutAcpRegistryRpc,
  WsServerGetTraceDiagnosticsRpc,
  WsServerGetProcessDiagnosticsRpc,
  WsServerGetHostResourcesRpc,
  WsServerGetProcessResourceHistoryRpc,
  WsServerGetResourceTelemetryHistoryRpc,
  WsServerRetryResourceTelemetryRpc,
  WsServerCheckOtlpEndpointRpc,
  WsServerListTextGeneratorModelsRpc,
  WsServerPrepareTriageRpc,
  WsServerGetUsageSummaryRpc,
  WsServerRefreshUsageRatesRpc,
  WsServerSignalProcessRpc,
  WsWorkflowsSubscribeRpc,
  WsWorkflowsCountsRpc,
  WsWorkflowsGetRpc,
  WsWorkflowsAboutRpc,
  WsWorkflowsAnswerRpc,
  WsWorkflowsResumeRpc,
  WsWorkflowsCancelRpc,
  WsWorkflowsGetDefinitionRpc,
  WsWorkflowsSaveDefinitionRpc,
  WsWorkflowsDeleteDefinitionRpc,
  WsScheduledTasksSubscribeRpc,
  WsHomeWidgetsSubscribeRpc,
  WsHomeWidgetsDeleteRpc,
  WsHomeWidgetsApplyEditsRpc,
  WsScheduledTasksUpsertRpc,
  WsScheduledTasksSetEnabledRpc,
  WsScheduledTasksDeleteRpc,
  WsScheduledTasksRunNowRpc,
  WsScheduledTasksRotateWebhookTokenRpc,
  WsSecretsAnswerRequestRpc,
  WsSecretsStorePastedRpc,
  WsAgentFeedbackAnswerRequestRpc,
  WsScheduledTasksListWebhookDeliveriesRpc,
  WsScheduledTasksGetWebhookDeliveryRpc,
  WsServerReportClientActivityRpc,
  WsCloudGetRelayClientStatusRpc,
  WsCloudInstallRelayClientRpc,
  WsPullRequestsListRpc,
  WsPullRequestsListStatsRpc,
  WsPullRequestsFilterOptionsRpc,
  WsPullRequestsSummaryRpc,
  WsPullRequestsRoutingRpc,
  WsPullRequestsRoutingIdentityRpc,
  WsPullRequestsStackRpc,
  WsPullRequestsLinkedThreadsRpc,
  WsPullRequestsDetailRpc,
  WsPullRequestsPreviewRpc,
  WsPullRequestsChecksRpc,
  WsPullRequestsActivityRpc,
  WsPullRequestsArtifactsRpc,
  WsPullRequestsReviewGuideRpc,
  WsPullRequestsGenerateReviewGuideRpc,
  WsPullRequestsThreadCommentsRpc,
  WsPullRequestsDiffFileContentsRpc,
  WsPullRequestsFilesViewedRpc,
  WsPullRequestsChangeBreakdownRpc,
  WsPullRequestsSetFilesViewedRpc,
  WsPullRequestsRunActionRpc,
  WsPullRequestsUpdateRpc,
  WsPullRequestsCommentRpc,
  WsPullRequestsUpdateCommentRpc,
  WsPullRequestsSubmitReviewRpc,
  WsPullRequestsReplyToThreadRpc,
  WsPullRequestsSetThreadResolutionRpc,
  WsPullRequestsSetReactionRpc,
  WsPullRequestsInvalidateRpc,
  WsPullRequestsReportStateRpc,
  WsPullRequestsSubscribeRefreshesRpc,
  WsPullRequestsSubscribeLinkedThreadRefreshesRpc,
  WsPullRequestsReviewerCandidatesRpc,
  WsPullRequestsRequestReviewersRpc,
  WsPullRequestsLabelCandidatesRpc,
  WsPullRequestsSetLabelsRpc,
  WsSourceControlLookupRepositoryRpc,
  WsSourceControlCloneRepositoryRpc,
  WsSourceControlPublishRepositoryRpc,
  WsSourceControlPublishHostRpc,
  WsSourceControlSignInStartRpc,
  WsSourceControlSignInWaitRpc,
  WsSourceControlSignInCancelRpc,
  WsSourceControlAppAccessRpc,
  WsSourceControlStarredRpc,
  WsSourceControlStarRpc,
  WsProjectCloneStartRpc,
  WsProjectCloneCancelRpc,
  WsProjectCloneRetryRpc,
  WsSubscribeProjectClonesRpc,
  WsProjectsListEntriesRpc,
  WsProjectsListIgnoredFilesRpc,
  WsProjectsReadFileRpc,
  WsProjectsSearchContentsRpc,
  WsProjectsSearchEntriesRpc,
  WsProjectsEnsureScratchRpc,
  WsProjectsCreateNewRpc,
  WsProjectsCreateFromThreadRpc,
  WsThreadsMoveWorkspaceRpc,
  // bottega: Register the host-backed composer stash.
  ...promptStashRpcs,
  // bottega: Register the project database methods and change stream.
  WsProjectDbQueryRpc,
  WsProjectDbExecRpc,
  WsProjectDbTransactionRpc,
  WsProjectDbUpdateRowRpc,
  WsProjectDbMigrateRpc,
  WsProjectDbTablesRpc,
  WsProjectDbSetTableVisibilityRpc,
  WsProjectDbGetMetadataRpc,
  WsProjectDbPreviewRetentionPolicyRpc,
  WsProjectDbApplyRetentionPolicyRpc,
  WsProjectDbCreateBlankTableRpc,
  WsProjectDbRenameTableRpc,
  WsProjectDbTrashTableRpc,
  WsProjectDbRestoreTableRpc,
  WsProjectDbSubscribeRpc,
  // bottega: Register isolated App dataset container methods and streams.
  WsAppDataListRpc,
  WsAppDataCreateRpc,
  WsAppDataGetRpc,
  WsAppDataDeleteRpc,
  WsAppDataQueryRpc,
  WsAppDataExecRpc,
  WsAppDataTransactionRpc,
  WsAppDataUpdateRowRpc,
  WsAppDataMigrateRpc,
  WsAppDataTablesRpc,
  WsAppDataSetTableVisibilityRpc,
  WsAppDataGetMetadataRpc,
  WsAppDataPreviewRetentionPolicyRpc,
  WsAppDataApplyRetentionPolicyRpc,
  // bottega: Register the Base access channel.
  WsBaseAccessRpc,
  WsAppDataListGrantsRpc,
  WsAppDataGrantProjectRpc,
  WsAppDataRevokeProjectRpc,
  WsAppDataSubscribeRpc,
  WsAppDataSubscribeLibraryRpc,
  // bottega: Register installed external App package methods and stream.
  WsInstalledAppsListRpc,
  WsInstalledAppsGetRpc,
  WsInstalledAppsPreviewInstallRpc,
  // bottega: Separate project approvals from Space setup.
  WsInstalledAppsRecordsRpc,
  WsInstalledAppsRecordsSubscribeRpc,
  WsInstalledAppsOpenProjectRpc,
  WsInstalledAppsChangeProjectRpc,
  WsInstalledAppsInstallRpc,
  WsInstalledAppsCheckUpdateRpc,
  WsInstalledAppsRollbackRpc,
  WsInstalledAppsPinRpc,
  WsInstalledAppsUninstallRpc,
  WsInstalledAppsSubscribeRpc,
  // bottega: Register the Open Artifact library methods and change stream.
  WsOpenArtifactsListRpc,
  WsOpenArtifactsProjectDesignRpc,
  WsOpenArtifactsCreateRpc,
  WsOpenArtifactsUpdateRpc,
  WsOpenArtifactsDeleteRpc,
  WsOpenArtifactsRestoreRpc,
  WsOpenArtifactsOpenRpc,
  // bottega: Register Space preview activation.
  WsOpenArtifactsActivateRpc,
  WsOpenArtifactsSetToolbarRpc,
  WsOpenArtifactsResolveChatRpc,
  WsOpenArtifactsSubscribeRpc,
  // bottega: Register Open Artifact templates marketplace, lifecycle, submission, and install request RPCs.
  WsOpenArtifactsTemplatesCatalogRpc,
  WsOpenArtifactsTemplatesInstalledRpc,
  WsOpenArtifactsTemplatesImageRpc,
  WsOpenArtifactsTemplatesPreviewInstallRpc,
  WsOpenArtifactsTemplatesInstallRpc,
  WsOpenArtifactsTemplatesPreviewUpdateRpc,
  WsOpenArtifactsTemplatesApplyUpdateRpc,
  WsOpenArtifactsTemplatesUninstallRpc,
  WsOpenArtifactsTemplatesSubmitRpc,
  WsOpenArtifactsTemplatesSubmissionStatusRpc,
  WsOpenArtifactsTemplatesAnswerInstallRequestRpc,
  // bottega: Register the Space folders methods and change stream.
  WsSpaceFoldersListRpc,
  WsSpaceFoldersCreateRpc,
  WsSpaceFoldersUpdateRpc,
  WsSpaceFoldersDeleteRpc,
  WsSpaceFoldersMoveItemsRpc,
  WsSpaceFoldersResolveDefaultDesignSystemRpc,
  WsSpaceFoldersSubscribeRpc,
  // bottega: Register cross-machine project move methods and status stream.
  WsProjectMovePreflightRpc,
  WsProjectMoveStartRpc,
  WsProjectMoveCancelRpc,
  WsProjectMoveRecheckRpc,
  WsProjectMoveGetStatusRpc,
  WsProjectMoveSubscribeRpc,
  WsProjectMoveListMovedOutRpc,
  WsProjectMoveListOriginsRpc,
  WsProjectMoveExportReadOnlyArchiveRpc,
  WsProjectMoveAcceptProposalRpc,
  WsProjectMoveDeclineProposalRpc,
  // bottega: Register In-Place Action Cards registry, execution, and live stream RPCs.
  WsActionsListForScopeRpc,
  WsActionsExecuteRpc,
  WsActionsSubscribeRpc,
  // bottega: Register Inline Questions RPCs and live event stream.
  WsInlineQuestionGetDriverReadinessRpc,
  WsInlineQuestionListSummaryRpc,
  WsInlineQuestionGetDetailRpc,
  WsInlineQuestionAskRpc,
  WsInlineQuestionCancelRpc,
  WsInlineQuestionRetryRpc,
  WsInlineQuestionMarkReadRpc,
  WsInlineQuestionSetResolvedRpc,
  WsInlineQuestionDeleteRpc,
  WsInlineQuestionPromoteToSideChatRpc,
  WsInlineQuestionSubscribeRpc,
  WsAppsListRpc,
  // bottega: Document-scoped Base operations.
  WsAppDbQueryRpc,
  WsAppDbExecRpc,
  WsAppDbTransactionRpc,
  WsAppDbUpdateRowRpc,
  WsAppDbMigrateRpc,
  WsAppDbTablesRpc,
  WsAppDbSetTableVisibilityRpc,
  WsAppDbGetMetadataRpc,
  WsAppDbPreviewRetentionPolicyRpc,
  WsAppDbApplyRetentionPolicyRpc,
  WsAppDbSubscribeRpc,
  // bottega: Project App file grants and versioned workspace operations.
  WsAppsGetProjectFileAccessRpc,
  WsAppsSetProjectFileAccessRpc,
  WsAppsWorkspaceReadRpc,
  WsAppsWorkspaceWriteRpc,
  WsAppsGetRpc,
  WsAppsPinRpc,
  WsAppsRemoveRpc,
  WsAppsPublishRpc,
  WsAppsVersionsRpc,
  WsAppsRestoreRpc,
  WsAppsResolveAiSelectionsRpc,
  WsAppsAiCallRpc,
  // bottega: Task consent uses the same app access as launch.
  WsAppsResolveAgentRpc,
  WsAppsAgentRunRpc,
  WsAppsGetSettingsRpc,
  WsAppsSetSettingsRpc,
  WsAppsAiLogRpc,
  WsAppsSubscribeRpc,
  WsAppsReportErrorRpc,
  WsAppsErrorsRpc,
  WsAppsMigrationWarningsRpc,
  WsAppsClearErrorsRpc,
  // bottega: Register project-scoped file resolution and search RPCs for App/Base project file fields.
  WsAppsResolveProjectFileRpc,
  WsAppsSearchProjectFilesRpc,
  WsFilesPutRpc,
  WsProjectsWriteFileRpc,
  WsProjectsMutateRpc,
  WsShellOpenInEditorRpc,
  WsFilesystemBrowseRpc,
  WsWorkspaceListFoldersRpc,
  WsWorkspaceScanFoldersRpc,
  WsWorkspaceTaskFolderRpc,
  WsWorkspaceAddTaskFolderRepositoryRpc,
  WsWorkspaceLayoutCommandsRpc,
  WsWorkspaceApproveLayoutCommandsRpc,
  WsFilesystemGetMetadataRpc,
  WsAgentSessionsScanRpc,
  WsAgentSessionsImportRpc,
  WsAssetsCreateUrlRpc,
  // bottega: Register direct inline HTML render reads over the compressed RPC socket.
  WsAssetsReadInlineHtmlRpc,
  WsAssetsPersistChatAttachmentsRpc,
  WsAttachmentsCreateUploadUrlRpc,
  WsAttachmentsDeleteRpc,
  WsMcpAppsCallToolRpc,
  WsMcpAppsToolInfoRpc,
  WsMcpAppsReadResourceRpc,
  WsMcpAppsUpdateModelContextRpc,
  WsProviderUploadFeedbackRpc,
  WsProviderMcpSignInStartRpc,
  WsProviderMcpSignInCompleteRpc,
  WsMcpGatewayServersRpc,
  WsMcpServerIconsRpc,
  WsMcpGatewaySignInStartRpc,
  WsMcpGatewaySignInCompleteRpc,
  WsMcpGatewaySignOutRpc,
  WsSubscribeVcsStatusRpc,
  WsSubscribeVcsBranchRpc,
  WsVcsRefreshBranchRpc,
  WsSubscribeWorktreeSetupRpc,
  WsWorktreeSetupCancelRpc,
  WsVcsPullRpc,
  WsVcsRefreshStatusRpc,
  WsGitRunStackedActionRpc,
  WsGitResolvePullRequestRpc,
  WsGitPreparePullRequestThreadRpc,
  WsVcsListRefsRpc,
  WsVcsCreateWorktreeRpc,
  WsVcsRemoveWorktreeRpc,
  WsVcsCreateRefRpc,
  WsVcsSwitchRefRpc,
  WsVcsInitRpc,
  WsReviewGetBranchCommitsRpc,
  WsReviewGetDiffPreviewRpc,
  WsReviewGetDiffFileContentsRpc,
  WsTerminalOpenRpc,
  WsTerminalAttachRpc,
  WsTerminalObserveRpc,
  WsTerminalWriteRpc,
  WsTerminalResizeRpc,
  WsTerminalClearRpc,
  WsTerminalCloseRpc,
  WsSubscribeTerminalMetadataRpc,
  WsPreviewOpenRpc,
  // bottega: Register direct artifact URL resolution for on-device tunnel viewing.
  WsPreviewResolveArtifactRpc,
  WsPreviewResizeRpc,
  WsPreviewAdjustRpc,
  WsPreviewCloseRpc,
  WsPreviewListRpc,
  WsPreviewClearProfileRpc,
  WsPreviewReportProfilesRpc,
  WsPreviewReportStatusRpc,
  WsSubscribePreviewEventsRpc,
  WsSubscribeHtmlPreviewThemeRpc,
  WsPreviewStopLocalServerRpc,
  WsSubscribeDiscoveredLocalServersRpc,
  WsDeviceConfigureRpc,
  WsDeviceListRpc,
  WsDeviceTestHostRpc,
  WsDeviceEasAccountRpc,
  WsDeviceSimlockIdentityRpc,
  WsDeviceOpenRpc,
  WsDeviceCloseRpc,
  WsDeviceShutdownRpc,
  // bottega: Permanently delete a local simulator or emulator.
  WsDeviceDeleteRpc,
  // bottega: Inspect local Android AVD directory presets and custom paths.
  WsDeviceInspectAndroidAvdDirectoryRpc,
  WsDeviceDetailRpc,
  WsDeviceActionRpc,
  WsSubscribeDeviceStateRpc,
  WsSubscribeServerConfigRpc,
  WsSubscribeServerLifecycleRpc,
  // bottega: Subscribe only when the host advertised check support.
  WsSubscribeConnectChecksRpc,
  WsSubscribeAuthAccessRpc,
  WsSubscribeResourceTelemetryRpc,
  WsOrchestrationV2DispatchCommandRpc,
  WsOrchestrationV2GetWorkflowScriptRpc,
  WsOrchestrationV2GetNativeChildWorkRpc,
  WsOrchestrationV2StopWorkflowRpc,
  WsStopBackgroundCommandsRpc,
  WsGetContextBreakdownRpc,
  WsOrchestrationV2ForceStopThreadRpc,
  WsOrchestrationV2GetTurnItemRpc,
  WsOrchestrationV2GetTurnDiffRpc,
  WsOrchestrationV2GetFullThreadDiffRpc,
  WsOrchestrationV2SearchThreadsRpc,
  WsOrchestrationV2SearchThreadRpc,
  WsOrchestrationV2SearchThreadStreamRpc,
  WsOrchestrationV2GetArchivedShellSnapshotRpc,
  WsOrchestrationV2GetThreadFamilyRpc,
  WsOrchestrationV2GetThreadTitlesRpc,
  WsOrchestrationV2GetThreadLinkMetadataRpc,
  WsOrchestrationV2GetWorktreeThreadIdsRpc,
  WsOrchestrationV2GetOlderSettledThreadsRpc,
  WsOrchestrationV2GetThreadProjectionRpc,
  WsOrchestrationV2LaunchThreadRpc,
  WsOrchestrationV2SubscribeShellRpc,
  WsOrchestrationV2SubscribeThreadRpc,
  WsOrchestrationV2SubscribeCommandOutputRpc,
  WsOrchestrationV2SubscribePromptSuggestionRpc,
).middleware(RpcScopeAuthorization);
