/**
 * [INPUT]: RPC method names, session scopes, and request shapes.
 * [OUTPUT]: The scopes required to execute protected client requests.
 * [POS]: Shared authorization rules for clients and server middleware.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as Schema from "effect/Schema";
import { GitPreparePullRequestThreadInput, GitRunStackedActionInput } from "./git.ts";
import {
  AuthAccessWriteScope,
  AuthEnvironmentMaintainScope,
  // bottega: App project file RPCs require filesystem read scope.
  AuthFilesystemReadScope,
  AuthFilesystemWriteScope,
  AuthOrchestrationOperateScope,
  AuthOrchestrationReadScope,
  AuthPreviewOperateScope,
  AuthProvidersManageScope,
  AuthSettingsWriteScope,
  AuthSourceControlWriteScope,
  AuthTerminalOperateScope,
  type AuthEnvironmentScope,
  mcpClientScopes,
} from "./auth.ts";
import { PeerLinkLinkPairingInput } from "./peerLink.ts";
import { ORCHESTRATION_V2_WS_METHODS } from "./orchestrationV2.ts";
import { WS_METHODS } from "./rpc.ts";

/** Incremental client enforcement; the server still authorizes every request. */
export const CLIENT_GUARDED_RPC_SCOPES = {
  // bottega: Unsent prompts are visible only to sessions allowed to send them.
  [WS_METHODS.promptStashSubscribe]: AuthOrchestrationOperateScope,
  [WS_METHODS.promptStashSave]: AuthOrchestrationOperateScope,
  [WS_METHODS.promptStashTake]: AuthOrchestrationOperateScope,
  [WS_METHODS.providerAuthRemoveMethod]: AuthProvidersManageScope,
  // An MCP sign-in stores a credential for the agent, as an account sign-in does.
  [WS_METHODS.providerMcpSignInStart]: AuthProvidersManageScope,
  [WS_METHODS.mcpGatewaySignInStart]: AuthProvidersManageScope,
  [WS_METHODS.mcpGatewaySignInComplete]: AuthProvidersManageScope,
  [WS_METHODS.mcpGatewaySignOut]: AuthProvidersManageScope,
  [WS_METHODS.providerMcpSignInComplete]: AuthProvidersManageScope,
  [WS_METHODS.previewClose]: AuthPreviewOperateScope,
  // bottega: Resolving an Open Artifact card URL requires preview operate permission.
  [WS_METHODS.previewResolveArtifact]: AuthPreviewOperateScope,
  // Stopping a server signals its processes, as closing a terminal does.
  [WS_METHODS.previewStopLocalServer]: AuthTerminalOperateScope,
  [WS_METHODS.serverRunStorageCleanup]: AuthSettingsWriteScope,
  // Restarts the server, as an update does.
  [WS_METHODS.serverReclaimDatabaseSpace]: AuthEnvironmentMaintainScope,
  [WS_METHODS.serverCheckOtlpEndpoint]: AuthSettingsWriteScope,
  [WS_METHODS.serverCheckSecretSource]: AuthSettingsWriteScope,
  // The agent's commands can read the stored key, as they can read what a sent message names.
  [WS_METHODS.secretsStorePasted]: AuthOrchestrationOperateScope,
  // Listing models spends the stored API key, so only those who can choose a model may.
  [WS_METHODS.serverListTextGeneratorModels]: AuthSettingsWriteScope,
  [WS_METHODS.serverRefreshProviders]: AuthOrchestrationReadScope,
  [WS_METHODS.pullRequestsRunAction]: AuthSourceControlWriteScope,
  [WS_METHODS.pullRequestsUpdate]: AuthSourceControlWriteScope,
  [WS_METHODS.pullRequestsComment]: AuthSourceControlWriteScope,
  [WS_METHODS.pullRequestsUpdateComment]: AuthSourceControlWriteScope,
  [WS_METHODS.pullRequestsSubmitReview]: AuthSourceControlWriteScope,
  [WS_METHODS.pullRequestsReplyToThread]: AuthSourceControlWriteScope,
  [WS_METHODS.pullRequestsSetThreadResolution]: AuthSourceControlWriteScope,
  [WS_METHODS.pullRequestsSetReaction]: AuthSourceControlWriteScope,
  [WS_METHODS.pullRequestsSetFilesViewed]: AuthSourceControlWriteScope,
  [WS_METHODS.pullRequestsRequestReviewers]: AuthSourceControlWriteScope,
  [WS_METHODS.pullRequestsSetLabels]: AuthSourceControlWriteScope,
  [WS_METHODS.issuesCreate]: AuthSourceControlWriteScope,
  [WS_METHODS.issuesComment]: AuthSourceControlWriteScope,
  [WS_METHODS.issuesUpdate]: AuthSourceControlWriteScope,
  [WS_METHODS.issuesSetState]: AuthSourceControlWriteScope,
  [WS_METHODS.issuesReact]: AuthSourceControlWriteScope,
  // A tracker credential and a project's binding are settings, saved under the same grant.
  [WS_METHODS.issueTrackersConnect]: AuthSettingsWriteScope,
  [WS_METHODS.issueTrackersBindProject]: AuthSettingsWriteScope,
  // Writing a guide runs a model on this environment's providers, which reading one does not.
  [WS_METHODS.pullRequestsGenerateReviewGuide]: AuthOrchestrationOperateScope,
  [WS_METHODS.projectsCreateFromThread]: AuthOrchestrationOperateScope,
  [WS_METHODS.threadsMoveWorkspace]: AuthOrchestrationOperateScope,
  // bottega: Database mutation affordances need the destination environment's grant.
  [WS_METHODS.projectDbExec]: AuthOrchestrationOperateScope,
  [WS_METHODS.projectDbUpdateRow]: AuthOrchestrationOperateScope,
  [WS_METHODS.projectDbMigrate]: AuthOrchestrationOperateScope,
  [WS_METHODS.projectDbCreateBlankTable]: AuthOrchestrationOperateScope,
  [WS_METHODS.projectDbRenameTable]: AuthOrchestrationOperateScope,
  [WS_METHODS.projectDbTrashTable]: AuthOrchestrationOperateScope,
  [WS_METHODS.projectDbRestoreTable]: AuthOrchestrationOperateScope,
  // bottega: Open Artifact library writes and preview launches follow the host's grants.
  [WS_METHODS.openArtifactsCreate]: AuthOrchestrationOperateScope,
  [WS_METHODS.openArtifactsUpdate]: AuthOrchestrationOperateScope,
  [WS_METHODS.openArtifactsDelete]: AuthOrchestrationOperateScope,
  [WS_METHODS.openArtifactsRestore]: AuthOrchestrationOperateScope,
  [WS_METHODS.openArtifactsOpen]: AuthPreviewOperateScope,
  // bottega: Match the existing preview operations.
  [WS_METHODS.openArtifactsActivate]: AuthPreviewOperateScope,
  [WS_METHODS.openArtifactsSetToolbar]: AuthPreviewOperateScope,
  [WS_METHODS.openArtifactsResolveChat]: AuthOrchestrationOperateScope,
  // bottega: Open Artifact template staging, installation, updates, uninstallation, submission, and card answers require operate scope.
  [WS_METHODS.openArtifactsTemplatesPreviewInstall]: AuthOrchestrationOperateScope,
  [WS_METHODS.openArtifactsTemplatesInstall]: AuthOrchestrationOperateScope,
  [WS_METHODS.openArtifactsTemplatesPreviewUpdate]: AuthOrchestrationOperateScope,
  [WS_METHODS.openArtifactsTemplatesApplyUpdate]: AuthOrchestrationOperateScope,
  [WS_METHODS.openArtifactsTemplatesUninstall]: AuthOrchestrationOperateScope,
  [WS_METHODS.openArtifactsTemplatesSubmit]: AuthOrchestrationOperateScope,
  [WS_METHODS.openArtifactsTemplatesAnswerInstallRequest]: AuthOrchestrationOperateScope,
  // bottega: Space folder mutations follow the host's operate grant.
  [WS_METHODS.spaceFoldersCreate]: AuthOrchestrationOperateScope,
  [WS_METHODS.spaceFoldersUpdate]: AuthOrchestrationOperateScope,
  [WS_METHODS.spaceFoldersDelete]: AuthOrchestrationOperateScope,
  [WS_METHODS.spaceFoldersMoveItems]: AuthOrchestrationOperateScope,
  [WS_METHODS.appsPin]: AuthOrchestrationOperateScope,
  [WS_METHODS.appsRemove]: AuthOrchestrationOperateScope,
  [WS_METHODS.appsPublish]: AuthOrchestrationOperateScope,
  [WS_METHODS.appsRestore]: AuthOrchestrationOperateScope,
  // bottega: Preflight uses the same scope as structured generation.
  [WS_METHODS.appsResolveAiSelections]: AuthOrchestrationOperateScope,
  [WS_METHODS.appsAiCall]: AuthOrchestrationOperateScope,
  // bottega: Task consent uses the same app access as launch.
  [WS_METHODS.appsResolveAgent]: AuthOrchestrationOperateScope,
  [WS_METHODS.appsAgentRun]: AuthOrchestrationOperateScope,
  [WS_METHODS.appsSetSettings]: AuthOrchestrationOperateScope,
  [WS_METHODS.appsClearErrors]: AuthOrchestrationOperateScope,
  // bottega: Opening or searching project files from Apps requires filesystem read access.
  // bottega: Project App file grants and versioned workspace operations.
  [WS_METHODS.appsGetProjectFileAccess]: AuthFilesystemReadScope,
  [WS_METHODS.appsSetProjectFileAccess]: AuthFilesystemWriteScope,
  [WS_METHODS.appsWorkspaceRead]: AuthFilesystemReadScope,
  [WS_METHODS.appsWorkspaceWrite]: AuthFilesystemWriteScope,
  [WS_METHODS.appsResolveProjectFile]: AuthFilesystemReadScope,
  [WS_METHODS.appsSearchProjectFiles]: AuthFilesystemReadScope,
  [WS_METHODS.filesPut]: AuthOrchestrationOperateScope,
  [WS_METHODS.sourceControlCloneRepository]: AuthSourceControlWriteScope,
  [WS_METHODS.sourceControlPublishRepository]: AuthSourceControlWriteScope,
  [WS_METHODS.sourceControlStar]: AuthSourceControlWriteScope,
  // Signing in replaces the server's GitHub credential, as saving a token in Settings does.
  [WS_METHODS.sourceControlSignInStart]: AuthSettingsWriteScope,
  [WS_METHODS.sourceControlSignInWait]: AuthSettingsWriteScope,
  [WS_METHODS.sourceControlSignInCancel]: AuthSettingsWriteScope,
  [WS_METHODS.projectCloneStart]: AuthSourceControlWriteScope,
  [WS_METHODS.projectCloneCancel]: AuthSourceControlWriteScope,
  [WS_METHODS.projectCloneRetry]: AuthSourceControlWriteScope,
  [WS_METHODS.vcsPull]: AuthSourceControlWriteScope,
  [WS_METHODS.gitRunStackedAction]: AuthSourceControlWriteScope,
  [WS_METHODS.gitPreparePullRequestThread]: AuthSourceControlWriteScope,
  [WS_METHODS.vcsCreateWorktree]: AuthSourceControlWriteScope,
  [WS_METHODS.vcsRemoveWorktree]: AuthSourceControlWriteScope,
  [WS_METHODS.workspaceAddTaskFolderRepository]: AuthSourceControlWriteScope,
  // The server runs an approved layout command: approving one is running code there, as a terminal does.
  [WS_METHODS.workspaceApproveLayoutCommands]: AuthTerminalOperateScope,
  [WS_METHODS.vcsCreateRef]: AuthSourceControlWriteScope,
  [WS_METHODS.vcsSwitchRef]: AuthSourceControlWriteScope,
  [WS_METHODS.vcsInit]: AuthSourceControlWriteScope,

  // Starts an agent session on this environment that can read its logs and database.
  [WS_METHODS.serverPrepareTriage]: AuthOrchestrationOperateScope,
  [WS_METHODS.scheduledTasksUpsert]: AuthOrchestrationOperateScope,
  [WS_METHODS.scheduledTasksSetEnabled]: AuthOrchestrationOperateScope,
  [WS_METHODS.scheduledTasksDelete]: AuthOrchestrationOperateScope,
  [WS_METHODS.homeWidgetsDelete]: AuthOrchestrationOperateScope,
  [WS_METHODS.homeWidgetsApplyEdits]: AuthOrchestrationOperateScope,
  [WS_METHODS.scheduledTasksRunNow]: AuthOrchestrationOperateScope,
  [WS_METHODS.scheduledTasksRotateWebhookToken]: AuthOrchestrationOperateScope,
  [ORCHESTRATION_V2_WS_METHODS.stopWorkflow]: AuthOrchestrationOperateScope,
  // bottega: Terminal control follows the destination thread's operate grant.
  [ORCHESTRATION_V2_WS_METHODS.stopBackgroundCommands]: AuthOrchestrationOperateScope,
  // An answer, a resume and a cancel each decide what a run's agents do next.
  [WS_METHODS.workflowsAnswer]: AuthOrchestrationOperateScope,
  [WS_METHODS.workflowsResume]: AuthOrchestrationOperateScope,
  [WS_METHODS.workflowsCancel]: AuthOrchestrationOperateScope,
  // The server runs this file: saving it is running code there, as a terminal does.
  [WS_METHODS.workflowsSaveDefinition]: AuthTerminalOperateScope,
  [WS_METHODS.workflowsDeleteDefinition]: AuthTerminalOperateScope,
  // Force stop kills agent processes, as Stop on a terminal does.
  [ORCHESTRATION_V2_WS_METHODS.forceStopThread]: AuthOrchestrationOperateScope,
  // A guest link hands thread access to someone outside, like a pairing link.
  [WS_METHODS.guestShareCreate]: AuthAccessWriteScope,
  // bottega: An address update decides where a peer credential may travel.
  [WS_METHODS.peerLinksUpdateRoutes]: AuthAccessWriteScope,
  [WS_METHODS.peerLinksLink]: AuthAccessWriteScope,
  [WS_METHODS.peerLinksUnlink]: AuthAccessWriteScope,
  // bottega: require the same access as unlink.
  [WS_METHODS.peerLinksRevokeRetired]: AuthAccessWriteScope,
  [WS_METHODS.peerLinksConfirmRevocation]: AuthAccessWriteScope,
  // A link lets every agent here reach the other environment: Settings' bar.
  [WS_METHODS.peerLinksAnswerRequest]: AuthAccessWriteScope,
  [WS_METHODS.peerLinksPairClient]: AuthAccessWriteScope,
  [WS_METHODS.peerLinksPairLink]: AuthAccessWriteScope,
  // Moving a thread ends its work here and starts it on the linked environment.
  [WS_METHODS.threadHandoffStart]: AuthOrchestrationOperateScope,
  [WS_METHODS.threadHandoffCancel]: AuthOrchestrationOperateScope,
  [WS_METHODS.threadHandoffAdopt]: AuthOrchestrationOperateScope,
  // Send stores and sends a report from a thread's turn: the bar of running that thread.
  [WS_METHODS.agentFeedbackAnswerRequest]: AuthOrchestrationOperateScope,
} as const;
export type ClientGuardedRpcTag = keyof typeof CLIENT_GUARDED_RPC_SCOPES;

const decodePrepareThread = Schema.decodeUnknownSync(GitPreparePullRequestThreadInput);
const decodeStackedAction = Schema.decodeUnknownSync(GitRunStackedActionInput);
const decodeLinkPairing = Schema.decodeUnknownSync(PeerLinkLinkPairingInput);

export function clientRpcRequiredScopes(
  method: string,
  input: unknown,
): readonly AuthEnvironmentScope[] {
  if (method === WS_METHODS.gitPreparePullRequestThread && input !== undefined) {
    const payload = decodePrepareThread(input);
    if (payload.mode === "worktree" && payload.threadId !== undefined)
      return [AuthSourceControlWriteScope, AuthOrchestrationOperateScope];
  }
  if (method === WS_METHODS.gitRunStackedAction && input !== undefined) {
    const payload = decodeStackedAction(input);
    if (
      payload.threadId !== undefined &&
      (payload.action === "create_pr" || payload.action === "commit_push_pr")
    )
      return [AuthSourceControlWriteScope, AuthOrchestrationReadScope];
  }
  // Handing out access takes holding it: the caller gets back a credential it can spend itself.
  if (method === WS_METHODS.peerLinksPairLink && input !== undefined) {
    const held = mcpClientScopes(decodeLinkPairing(input).access);
    return [AuthAccessWriteScope, ...held];
  }
  if (method === WS_METHODS.guestShareCreate) {
    return [AuthAccessWriteScope, AuthOrchestrationReadScope];
  }
  // Checking a secret source resolves a caller-named reference and applies it to providers.
  if (method === WS_METHODS.serverCheckSecretSource) {
    return [AuthSettingsWriteScope, AuthProvidersManageScope];
  }
  // bottega: Discovering and enabling locally installed CLI providers mutates server provider settings.
  if (
    method === WS_METHODS.serverRefreshProviders &&
    typeof input === "object" &&
    input !== null &&
    "discoverInstalled" in input &&
    (input as { readonly discoverInstalled?: unknown }).discoverInstalled === true
  ) {
    return [AuthProvidersManageScope, AuthOrchestrationReadScope];
  }
  return Object.hasOwn(CLIENT_GUARDED_RPC_SCOPES, method)
    ? [CLIENT_GUARDED_RPC_SCOPES[method as ClientGuardedRpcTag]]
    : [];
}
