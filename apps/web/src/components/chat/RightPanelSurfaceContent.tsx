// bottega: Keep App documents mounted while switching panel surfaces and same-project threads.
import { AppPanelSurfaces } from "../../bottega/apps/AppPage";
import type { WarmPanelAppEntry } from "../../bottega/apps/appPanelKeepAlive.logic";
// bottega: Resolve cross-checkout workspace metadata when Files targets another thread in a group.
import { useTargetedFileSurfaceProps } from "../../bottega/panel/multiColumnTargetSurface";
import { useGT } from "gt-react";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { EditorId } from "@t3tools/contracts/editor";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { PreviewAnnotationPayload } from "@t3tools/contracts/ipc";
import type { IssueTrackerKind } from "@t3tools/contracts/issue";
import type { ResolvedKeybindingsConfig } from "@t3tools/contracts/keybindings";
import type { ProjectScript } from "@t3tools/contracts/project";
import type {
  ThreadLinkedPullRequest,
  ThreadPullRequestLink,
} from "@t3tools/contracts/threadPullRequest";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { lazy, Suspense } from "react";
import { LinkedThreadPane } from "./LinkedThreadPane";
import SideThreadPane from "./SideThreadPane";
import { ThreadSubagentsPanel } from "./ThreadSubagentsPanel";
import type { ComposerImageAttachment, DraftId } from "../../composerDraftStore";
import type { ShortcutMatchContext } from "../../keybindings";
import { trackRequiredChunkLoad } from "../../lib/chunkReloadGuard";
import type { SideChatParentPanel } from "../../lib/sideChatPane";
import {
  type FileTabMode,
  type RightPanelSurface,
  useRightPanelStore,
} from "../../rightPanelStore";
import {
  PersistentThreadTerminalPanel,
  type PersistentThreadTerminalPanelProps,
} from "../PersistentThreadTerminals";
import { getConfiguredPreviewUrls } from "../preview/previewEmptyStateLogic";
import { pullRequestPanelContext } from "../pullRequest/pullRequestDetail.logic";
import { PullRequestDetailGhost } from "../pullRequest/PullRequestGhosts";
import { PullRequestsUnavailableState } from "../pullRequest/PullRequestsUnavailableState";
import {
  loadIssueDetailPanel,
  loadPullRequestDetailPanel,
  loadThreadPullRequestsPanel,
} from "./rightPanelSurfacePreload";

const PreviewPanel = lazy(() =>
  import("../preview/PreviewPanel").then((module) => ({ default: module.PreviewPanel })),
);
const DiffPanel = lazy(() => import("../DiffPanel"));
const DevicePanel = lazy(() =>
  import("../device/DevicePanel").then((module) => ({ default: module.DevicePanel })),
);
const FilePreviewPanel = lazy(() => import("../files/FilePreviewPanel"));
const PullRequestDetailPanel = lazy(() => trackRequiredChunkLoad(loadPullRequestDetailPanel));
const IssueDetailPanel = lazy(() => trackRequiredChunkLoad(loadIssueDetailPanel));
const ThreadPullRequestsPanel = lazy(() => trackRequiredChunkLoad(loadThreadPullRequestsPanel));

type RightPanelTerminalProps = Omit<
  PersistentThreadTerminalPanelProps,
  "visible" | "threadRef" | "surface"
>;

interface RightPanelPullRequestProps {
  readonly capabilityKnown: boolean;
  readonly supported: boolean;
  readonly projectId: ProjectId | null;
  readonly pullRequests: ReadonlyArray<ThreadPullRequestLink>;
  readonly linkedPullRequest: ThreadLinkedPullRequest | null;
  readonly branchPullRequest: ThreadLinkedPullRequest | null | undefined;
  readonly onBack: (() => void) | undefined;
}

interface RightPanelFileProps {
  readonly onAttachFile?: ((readFile: () => Promise<File>) => Promise<void>) | undefined;
  readonly projectId?: ProjectId | undefined;
  readonly projectName: string | null;
  readonly workspaceRoot: string | undefined;
  readonly availableEditors: ReadonlyArray<EditorId>;
  readonly pendingSurfaceIds: ReadonlySet<string>;
  readonly onOpenFile: (relativePath: string, tabMode?: FileTabMode) => void;
  readonly onPendingChange: (relativePath: string, pending: boolean) => void;
}

type RightPanelSurfaceContentProps = {
  readonly surface: RightPanelSurface | null;
  readonly activeSurfaceId: string | null;
  readonly threadRef: ScopedThreadRef;
  /** Null for a new thread that has no server thread yet. */
  readonly serverThreadRef: ScopedThreadRef | null;
  readonly environmentId: EnvironmentId;
  readonly visible: boolean;
  readonly composerDraftTarget: ScopedThreadRef | DraftId;
  readonly keybindings: ResolvedKeybindingsConfig;
  readonly previewScripts: ReadonlyArray<ProjectScript> | undefined;
  readonly workspaceMutationId: string | null;
  /** What the diff is read under, as the Changes totals are; see `useWorkspaceRevision`. */
  readonly workspaceRevision: string | null;
  readonly getShortcutContext: () => ShortcutMatchContext;
  readonly onSendAnnotation: (
    annotation: PreviewAnnotationPayload,
    image: ComposerImageAttachment | null,
  ) => void;
  readonly onCloseSurface: (surface: RightPanelSurface) => void;
  readonly terminal: RightPanelTerminalProps;
  readonly pullRequest: RightPanelPullRequestProps;
  readonly issuesSupported: boolean;
  readonly files: RightPanelFileProps;
  readonly sideChatParentPanel: SideChatParentPanel;
  readonly onBackToSubagents?: (() => void) | undefined;
  readonly onOpenInMainView?:
    | ((surface: Extract<RightPanelSurface, { kind: "thread" | "linked-thread" }>) => void)
    | undefined;
  // bottega: Multi-column card props forwarded to preview, side-chat, app, and group linked-items surfaces.
  readonly cardEmbedded?: boolean;
  readonly layoutVersion?: string | number | undefined;
  readonly actionBusActive?: boolean;
  readonly groupMembers?: ReadonlyArray<EnvironmentThreadShell> | undefined;
  // bottega: Warm same-project App pool entries, host scope, and active state for parked cross-thread cards.
  readonly warmAppEntries?: ReadonlyArray<WarmPanelAppEntry> | undefined;
  readonly appSurfaceActive?: boolean | undefined;
  readonly appHostScopeKey?: string | undefined;
};

// bottega: App tabs own a document for the lifetime of their open tab (and stay warm across same-project threads).
export function RightPanelSurfaceContent(
  props: RightPanelSurfaceContentProps & { readonly surfaces: ReadonlyArray<RightPanelSurface> },
) {
  return (
    <>
      <RightPanelActiveSurface {...props} />
      <AppPanelSurfaces
        surfaces={props.surfaces}
        warmEntries={props.warmAppEntries}
        activeSurfaceId={props.surface?.id ?? null}
        appSurfaceActive={props.appSurfaceActive ?? true}
        hostScopeKey={props.appHostScopeKey}
        threadRef={props.threadRef}
        // bottega: Omit duplicate inset border when rendered inside a Multi-column card.
        cardEmbedded={props.cardEmbedded === true}
      />
    </>
  );
}

function RightPanelActiveSurface(props: RightPanelSurfaceContentProps) {
  const { surface, threadRef, visible, onCloseSurface } = props;
  // bottega: Gate card-owned keyboard shortcuts on the active card while keeping all cards visible.
  const shortcutsActive = visible && (props.actionBusActive ?? true);
  // bottega: Resolve optional cross-checkout targetThreadRef for Files surfaces in thread groups.
  const targetedFile = useTargetedFileSurfaceProps({
    hostThreadRef: threadRef,
    defaultEnvironmentId: props.environmentId,
    defaultComposerDraftTarget: props.composerDraftTarget,
    defaultWorkspaceMutationId: props.workspaceMutationId,
    defaultFiles: props.files,
    surface,
  });
  const gt = useGT();
  if (surface === null) return null;
  switch (surface.kind) {
    case "app":
      return null;
    case "preview":
      return (
        <Suspense fallback={null}>
          <PreviewPanel
            mode="embedded"
            // bottega: Route cross-environment group artifact previews to their owning server threadRef.
            threadRef={
              (surface.resourceId !== null ? surface.targetThreadRef : undefined) ?? threadRef
            }
            tabId={surface.resourceId}
            configuredUrls={getConfiguredPreviewUrls(props.previewScripts)}
            visible={visible}
            // bottega: Forward Multi-column card framing, reorder layout version, and active action-bus routing.
            cardEmbedded={props.cardEmbedded === true}
            {...(props.layoutVersion !== undefined ? { layoutVersion: props.layoutVersion } : {})}
            actionBusActive={props.actionBusActive ?? true}
            onSendAnnotation={props.onSendAnnotation}
          />
        </Suspense>
      );
    case "terminal":
      return (
        <PersistentThreadTerminalPanel
          {...props.terminal}
          visible={visible}
          threadRef={threadRef}
          surface={surface}
        />
      );
    case "diff": {
      // bottega: Allow Diff cards to inspect another checkout's threadRef in Multi-column thread groups.
      const diffTargetRef = surface.targetThreadRef ?? props.serverThreadRef;
      const diffKeyRef = surface.targetThreadRef ?? threadRef;
      return (
        <Suspense fallback={null}>
          <DiffPanel
            key={scopedThreadKey(diffKeyRef)}
            mode="embedded"
            threadRef={diffTargetRef}
            composerDraftTarget={surface.targetThreadRef ?? props.composerDraftTarget}
            workspaceMutationId={surface.targetThreadRef ? null : props.workspaceRevision}
            visible={visible}
          />
        </Suspense>
      );
    }
    case "pull-request": {
      const pullRequest = props.pullRequest;
      if (!pullRequest.capabilityKnown) return <PullRequestDetailGhost />;
      if (!pullRequest.supported) {
        return (
          <PullRequestsUnavailableState
            title={gt`Pull requests unavailable`}
            error={gt`Update this environment's Bottega server to browse pull requests.`}
          />
        );
      }
      return (
        <Suspense fallback={null}>
          <PullRequestDetailPanel
            getShortcutContext={props.getShortcutContext}
            // bottega: Only the active card handles pull-request shortcuts when multiple cards are visible.
            shortcutsEnabled={shortcutsActive && props.activeSurfaceId === surface.id}
            key={`${scopedThreadKey(threadRef)}:${surface.id}`}
            environmentId={
              (surface.environmentId as EnvironmentId | undefined) ?? props.environmentId
            }
            onSelectPullRequest={(reference) => {
              useRightPanelStore.getState().openPullRequest(threadRef, {
                ...(surface.environmentId === undefined
                  ? {}
                  : { environmentId: surface.environmentId }),
                projectId: reference.projectId,
                repository: reference.repository,
                number: reference.number,
                ...(reference.host ? { host: reference.host } : {}),
              });
            }}
            threadRef={threadRef}
            reference={{
              projectId: surface.projectId as ProjectId,
              ...(surface.host ? { host: surface.host } : {}),
              repository: surface.repository,
              number: surface.number,
            }}
            initialTab={surface.detailTab ?? "summary"}
            revealUrl={surface.revealUrl}
            onRevealSettled={(revealUrl) => {
              useRightPanelStore
                .getState()
                .settlePullRequestReveal(threadRef, surface.id, revealUrl);
            }}
            onTabChange={(tab) => {
              useRightPanelStore.getState().setPullRequestDetailTab(threadRef, surface.id, tab);
            }}
            context={pullRequestPanelContext(
              {
                projectId: pullRequest.projectId,
                pullRequests: pullRequest.pullRequests,
                linkedPullRequest: pullRequest.linkedPullRequest,
                branchPullRequest: pullRequest.branchPullRequest,
              },
              surface,
            )}
            composerDraftTarget={props.composerDraftTarget}
            onBack={pullRequest.onBack}
          />
        </Suspense>
      );
    }
    case "issue":
      if (!props.pullRequest.capabilityKnown) return <PullRequestDetailGhost />;
      if (!props.issuesSupported) {
        return (
          <PullRequestsUnavailableState
            title={gt`Issues unavailable`}
            error={gt`Update this environment's Bottega server to browse issues.`}
          />
        );
      }
      return (
        <Suspense fallback={null}>
          <IssueDetailPanel
            key={`${surface.environmentId ?? props.environmentId}:${surface.id}`}
            environmentId={
              (surface.environmentId as EnvironmentId | undefined) ?? props.environmentId
            }
            reference={{
              projectId: surface.projectId as ProjectId,
              tracker: surface.tracker as IssueTrackerKind,
              ...(surface.host ? { host: surface.host } : {}),
              scope: surface.scope,
              key: surface.key,
            }}
            url={surface.url}
            threadRef={threadRef}
            onSelectPullRequest={(reference) => {
              useRightPanelStore.getState().openPullRequest(threadRef, {
                ...(surface.environmentId === undefined
                  ? {}
                  : { environmentId: surface.environmentId }),
                projectId: reference.projectId,
                repository: reference.repository,
                number: reference.number,
                ...(reference.host ? { host: reference.host } : {}),
              });
            }}
            onSelectIssue={({ host, ...reference }) => {
              useRightPanelStore.getState().openIssue(threadRef, {
                ...(surface.environmentId === undefined
                  ? {}
                  : { environmentId: surface.environmentId }),
                ...reference,
                ...(host ? { host } : {}),
              });
            }}
          />
        </Suspense>
      );
    case "pull-requests":
      return (
        <Suspense fallback={null}>
          {/* bottega: Forward group members so Linked items aggregates PRs across the Multi-column group. */}
          <ThreadPullRequestsPanel threadRef={threadRef} groupMembers={props.groupMembers} />
        </Suspense>
      );
    case "subagents":
      return <ThreadSubagentsPanel key={scopedThreadKey(threadRef)} threadRef={threadRef} />;
    case "thread":
      // Not lazy: revealing a suspended tiptap editor tears down its view and crashes the composer.
      return (
        <SideThreadPane
          key={surface.id}
          parentRef={threadRef}
          surface={surface}
          parentPanel={props.sideChatParentPanel}
          onClose={() => onCloseSurface(surface)}
          onBackToSubagents={props.onBackToSubagents}
          onOpenInMainView={
            props.onOpenInMainView ? () => props.onOpenInMainView?.(surface) : undefined
          }
          // bottega: Omit duplicate inset border and close button inside a Multi-column card.
          cardEmbedded={props.cardEmbedded === true}
        />
      );
    case "linked-thread":
      return (
        <LinkedThreadPane
          key={surface.id}
          panelRef={threadRef}
          surface={surface}
          visible={visible && props.activeSurfaceId === surface.id}
          onBackToSubagents={props.onBackToSubagents}
          onOpenInMainView={
            props.onOpenInMainView ? () => props.onOpenInMainView?.(surface) : undefined
          }
          onClose={() => onCloseSurface(surface)}
        />
      );
    case "device":
      return (
        <Suspense fallback={null}>
          <DevicePanel
            mode="embedded"
            threadRef={threadRef}
            key={surface.id}
            surface={surface}
            visible={visible}
            // bottega: Keep floating device actions scoped to this card in Multi-column mode.
            cardEmbedded={props.cardEmbedded === true}
            onDismissSetup={() => {
              props.onCloseSurface(surface);
              useRightPanelStore.getState().show(threadRef);
            }}
          />
        </Suspense>
      );
    case "files":
    case "file": {
      const files = targetedFile.files;
      const attachment = surface.kind === "file" ? surface.attachment : undefined;
      if (!attachment && (files.projectName === null || !files.workspaceRoot)) return null;
      return (
        <Suspense fallback={null}>
          <FilePreviewPanel
            key={`${targetedFile.environmentId}:${
              attachment ? `attachment:${attachment.id}` : files.workspaceRoot
            }`}
            environmentId={targetedFile.environmentId}
            cwd={files.workspaceRoot ?? ""}
            projectName={files.projectName ?? ""}
            projectId={files.projectId}
            threadRef={targetedFile.targetThreadRef}
            // bottega: Pass host panelThreadRef and checkout surfaceTargetThreadRef so editing keeps scoped group previews.
            panelThreadRef={threadRef}
            surfaceTargetThreadRef={surface.targetThreadRef}
            composerDraftTarget={targetedFile.composerDraftTarget}
            keybindings={props.keybindings}
            availableEditors={files.availableEditors}
            // bottega: Only the active card handles open-in-editor file shortcuts when multiple cards are visible.
            openInShortcutEnabled={shortcutsActive}
            relativePath={surface.kind === "file" ? surface.relativePath : null}
            {...(attachment ? { attachment } : {})}
            revealLine={surface.kind === "file" ? (surface.revealLine ?? null) : null}
            revealRequestId={surface.kind === "file" ? surface.revealRequestId : 0}
            onOpenFile={files.onOpenFile}
            onAttachFile={files.onAttachFile}
            onNavigateFolder={(relativePath, folderTrail, keepSource) =>
              useRightPanelStore
                .getState()
                .navigateFolder(threadRef, surface.id, relativePath, folderTrail, keepSource)
            }
            folderTrail={surface.folderTrail}
            onPendingChange={files.onPendingChange}
            selectedFilePending={surface.kind === "file" && files.pendingSurfaceIds.has(surface.id)}
            workspaceMutationId={targetedFile.workspaceMutationId}
          />
        </Suspense>
      );
    }
  }
}
