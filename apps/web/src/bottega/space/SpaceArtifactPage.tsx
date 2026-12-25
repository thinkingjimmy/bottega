/**
 * [INPUT]: Open Artifact ID, environment ID, entry source (Space vs sidebar), and live Open Artifact events.
 * [OUTPUT]: Symmetric Space workbench with a single-or-multi-tab creation pane and an on-demand right-hand Chat pane.
 * [POS]: Mounted at /apps/space/artifact/$artifactId for both Space-launched and sidebar-pinned artifacts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import {
  AuthOrchestrationOperateScope,
  AuthOrchestrationReadScope,
  AuthPreviewOperateScope,
} from "@t3tools/contracts/auth";
import { ThreadId, type EnvironmentId, type ProjectId } from "@t3tools/contracts/baseSchemas";
import {
  BOTTEGA_BASE_APP_ID,
  baseTableFromRoute,
  type OpenArtifactChanged,
  type OpenArtifactId,
  type OpenArtifactSummary,
  type OpenArtifactThreadState,
  type OpenArtifactTypeId,
  type SpaceArtifactToolbarAction,
  type SpaceArtifactToolbarConfig,
} from "@t3tools/contracts/bottega";
import type { DesktopPreviewSpaceToolbarDragRegion } from "@t3tools/contracts/ipc";
import type { PreviewRuntime, PreviewSessionSnapshot } from "@t3tools/contracts/preview";
import { Link, useNavigate } from "@tanstack/react-router";
import * as Atom from "effect/reactivity/Atom";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { T, useGT, useMessages } from "gt-react";
import {
  ChevronLeftIcon,
  EllipsisIcon,
  FolderInputIcon,
  LoaderCircleIcon,
  PencilIcon,
  PinIcon,
  PinOffIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { useContext, useEffect, useEffectEvent, useRef, useState } from "react";
import { rendersServerTabNatively, usePreviewAvailable } from "~/browser/previewRuntime";
import { WorkspacePageHeader } from "~/components/WorkspacePageHeader";
import { PreviewView } from "~/components/preview/PreviewView";
import { Button } from "~/components/ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "~/components/ui/menu";
import { SidebarInset } from "~/components/ui/sidebar";
import { toastManager } from "~/components/ui/toast";
import { isElectron } from "~/env";
import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";
import { COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS } from "~/workspaceTitlebar";
import {
  applyPreviewServerSnapshot,
  previewNavStatus,
  useThreadPreviewState,
} from "~/previewStateStore";
import { primaryEnvironmentIdAtom } from "~/state/primaryEnvironment";
import { useProjects, useQuietThreadShell } from "~/state/entities";
import { previewEnvironment } from "~/state/preview";
import { useEnvironmentScope } from "~/state/session";
import { AppView } from "../apps/AppPage";
import { baseTableNameKey } from "../base/baseChatStore.logic";
import { useDirectoryCatalog } from "../directory/AppDirectory";
import {
  deleteOpenArtifact,
  openArtifactChanges,
  activateOpenArtifact,
  openOpenArtifact,
  resolveOpenArtifactChat,
  restoreOpenArtifact,
  runAppCommand,
  setOpenArtifactToolbar,
  updateOpenArtifact,
} from "../apps/appRpc";
import {
  resolveDesktopArtifactBridgeRequest,
  setSpaceArtifactBridgeState,
  type SpaceDesktopCommentNeedsChatDetail,
  type SpaceDesktopToolbarActionDetail,
  type SpaceDesktopToolbarDragRegionDetail,
  type SpaceDesktopToolbarErrorDetail,
  type SpaceDesktopToolbarReadyDetail,
} from "../artifacts/artifactWebviewBridge";
import { artifactPreviewRuntime } from "../artifacts/openArtifactPreview";
import { bottegaComposerSkillLabels } from "@t3tools/shared/composerContextReferences";
import { RenameItemDialog } from "./RenameItemDialog";
import { SpaceMoveToFolderDialog } from "./SpaceMoveToFolderDialog";
import { useSpaceFolderCatalog } from "./spaceFolderRpc";
import { spaceSearchToReturnParams, type SpaceRouteSearch } from "./spaceReturnLocation";
import {
  getCachedOpenArtifactSeed,
  rememberOpenArtifactSummary,
} from "./spaceArtifactSummaryCache.logic";
import { isSpaceArtifactSurfaceReady } from "./spaceArtifactSurface.logic";
import type { SpaceStreamLifecycleState } from "./spaceStreamReadiness.logic";
import {
  consumePendingSpaceDesignOptions,
  seedSpaceArtifactDesignDraft,
} from "./spaceDesignDefaults";
import { SpaceAskAgentControl } from "./SpaceAskAgentControl";
import { SpaceChatPane } from "./SpaceChatPane";
import { SpaceTypeIcon } from "./spaceTypes";
import {
  SpaceWorkbenchCardTargetContext,
  type SpaceWorkbenchCardTarget,
} from "./spaceWorkbenchContext";
import { warmRemotePreviewTunnel } from "./warmRemotePreviewTunnel";

const IDLE_OPEN_ARTIFACT_CHANGE = Atom.make<AsyncResult.AsyncResult<OpenArtifactChanged, unknown>>(
  AsyncResult.initial(),
);

type SpaceArtifactTab = {
  readonly id: string;
  readonly kind: "artifact";
  readonly artifactId: typeof OpenArtifactId.Type;
  readonly title: string;
  readonly type: OpenArtifactTypeId;
  readonly pinned?: boolean;
  readonly summary: OpenArtifactSummary | null;
  readonly previewTabId: string | null;
  readonly previewRuntime: PreviewRuntime | null;
  readonly serverStreamState: SpaceStreamLifecycleState;
  readonly toolbarReady: boolean;
  readonly toolbarSyncFailed?: boolean;
  readonly shellToolbarError?: boolean;
  readonly error: string | null;
};

function createInitialArtifactTab(
  environmentId: EnvironmentId | null,
  artifactId: typeof OpenArtifactId.Type,
): SpaceArtifactTab {
  const seed = getCachedOpenArtifactSeed(environmentId, artifactId);
  return {
    id: artifactTabKey(artifactId),
    kind: "artifact",
    artifactId,
    title: seed?.title ?? "",
    type: seed?.type ?? "design",
    pinned: seed?.pinned ?? false,
    summary: null,
    previewTabId: null,
    previewRuntime: null,
    serverStreamState: "pending",
    toolbarReady: false,
    error: null,
  };
}

function isSpaceShellAvailable(
  artifactId: typeof OpenArtifactId.Type,
  navStatus: PreviewSessionSnapshot["navStatus"] | null,
): boolean {
  if (!navStatus) return true;
  if (navStatus._tag === "LoadFailed") return false;
  if ("url" in navStatus) {
    const parsed = URL.parse(navStatus.url);
    if (!parsed || parsed.pathname !== `/a/${artifactId}`) return false;
  }
  return true;
}

interface SpaceToolbarMetrics {
  readonly insetLeft: number;
  readonly insetRight: number;
  readonly toolbarHeight: number | null;
}

const DEFAULT_SPACE_TOOLBAR_METRICS: SpaceToolbarMetrics = {
  insetLeft: 0,
  insetRight: 0,
  toolbarHeight: null,
};

function readSpaceToolbarMetrics(probe: HTMLElement): SpaceToolbarMetrics {
  const style = getComputedStyle(probe);
  const paddingLeft = Number.parseFloat(style.paddingLeft) || 0;
  const paddingRight = Number.parseFloat(style.paddingRight) || 0;
  const height = Math.round(probe.getBoundingClientRect().height);
  return {
    insetLeft: paddingLeft > 0 ? Math.max(0, Math.round(paddingLeft - 10)) : 0,
    insetRight: paddingRight > 0 ? Math.max(0, Math.round(paddingRight - 8)) : 0,
    toolbarHeight: height >= 32 && height <= 80 ? height : null,
  };
}

type SpaceBaseTab = {
  readonly id: string;
  readonly kind: "base";
  readonly projectId: ProjectId;
  readonly route: string;
  readonly title: string;
};

type SpaceWorkbenchTab = SpaceArtifactTab | SpaceBaseTab;

type PendingArtifactFeedback =
  | { readonly kind: "server"; readonly pendingRequestId: string }
  | { readonly kind: "desktop"; readonly tabId: string; readonly replayId: string };

function discardPendingFeedback(current: PendingArtifactFeedback | null): void {
  if (current?.kind === "desktop") {
    resolveDesktopArtifactBridgeRequest(current.tabId, current.replayId, "discard");
  }
}

function artifactTabKey(artifactId: typeof OpenArtifactId.Type): string {
  return `artifact:${artifactId}`;
}

function SpaceArtifactMoreMenu({
  artifact,
  onTogglePin,
  onMoveToFolder,
  onRename,
  onDelete,
}: {
  readonly artifact: OpenArtifactSummary;
  readonly onTogglePin: () => void;
  readonly onMoveToFolder: () => void;
  readonly onRename: () => void;
  readonly onDelete: () => void;
}) {
  const gt = useGT();
  return (
    <div className="[-webkit-app-region:no-drag] shrink-0">
      <Menu>
        <MenuTrigger
          render={
            <Button
              type="button"
              size="icon-xs"
              variant="ghost-muted"
              aria-label={gt`More options for ${{ name: artifact.title }}`}
            />
          }
        >
          <EllipsisIcon className="size-4" />
        </MenuTrigger>
        <MenuPopup surface="solid" align="end">
          <MenuItem onClick={onTogglePin}>
            {artifact.pinned ? <PinOffIcon /> : <PinIcon />}
            {artifact.pinned ? <T>Remove from sidebar</T> : <T>Add to sidebar</T>}
          </MenuItem>
          <MenuItem onClick={onMoveToFolder}>
            <FolderInputIcon />
            <T>Move to folder…</T>
          </MenuItem>
          <MenuItem onClick={onRename}>
            <PencilIcon />
            <T>Rename</T>
          </MenuItem>
          <MenuItem variant="destructive" onClick={onDelete}>
            <Trash2Icon />
            <T>Delete</T>
          </MenuItem>
        </MenuPopup>
      </Menu>
    </div>
  );
}

function SpaceArtifactMoveDialogHost({
  environmentId,
  artifact,
  onClose,
}: {
  readonly environmentId: EnvironmentId;
  readonly artifact: OpenArtifactSummary;
  readonly onClose: () => void;
}) {
  const { index, environmentStatusById } = useSpaceFolderCatalog();
  return (
    <SpaceMoveToFolderDialog
      target={{
        kind: "artifact",
        environmentId,
        projectId: artifact.projectId,
        projectName: artifact.projectName,
        artifactId: artifact.id,
        title: artifact.title,
      }}
      folderIndex={index}
      catalogStatus={environmentStatusById.get(environmentId) ?? "pending"}
      onClose={onClose}
    />
  );
}

function SpaceBaseTabMoreMenu({
  tableName,
  onMoveToFolder,
}: {
  readonly tableName: string;
  readonly onMoveToFolder: () => void;
}) {
  const gt = useGT();
  return (
    <div className="[-webkit-app-region:no-drag] shrink-0">
      <Menu>
        <MenuTrigger
          render={
            <Button
              type="button"
              size="icon-xs"
              variant="ghost-muted"
              aria-label={gt`More options for ${{ name: tableName }}`}
            />
          }
        >
          <EllipsisIcon className="size-4" />
        </MenuTrigger>
        <MenuPopup surface="solid" align="end">
          <MenuItem onClick={onMoveToFolder}>
            <FolderInputIcon />
            <T>Move to folder…</T>
          </MenuItem>
        </MenuPopup>
      </Menu>
    </div>
  );
}

function SpaceBaseTabMoveDialogHost({
  environmentId,
  projectId,
  tableName,
  onClose,
}: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly tableName: string;
  readonly onClose: () => void;
}) {
  const { index, environmentStatusById } = useSpaceFolderCatalog();
  const { groups: directoryGroups } = useDirectoryCatalog();
  const projects = useProjects();
  const directoryGroup = directoryGroups.find((group) => group.environmentId === environmentId);
  const baseProject = directoryGroup?.baseProjects.find(
    (entry) => entry.app.projectId === projectId,
  );
  const targetNameKey = baseTableNameKey(tableName);
  const matchedTable = baseProject?.tables.find(
    (entry) => baseTableNameKey(entry.name) === targetNameKey,
  );
  const tableId = matchedTable?.tableId?.trim() || undefined;
  const projectName =
    baseProject?.app.projectName ??
    projects.find((project) => project.environmentId === environmentId && project.id === projectId)
      ?.title ??
    projectId;
  const folderStatus = environmentStatusById.get(environmentId) ?? "pending";
  const catalogStatus = !tableId
    ? directoryGroup?.failed
      ? "failed"
      : directoryGroup?.pending || !directoryGroup
        ? "pending"
        : folderStatus
    : folderStatus;
  return (
    <SpaceMoveToFolderDialog
      target={{
        kind: "base",
        environmentId,
        projectId,
        projectName,
        ...(tableId ? { tableId } : {}),
        tableName,
        title: tableName,
      }}
      folderIndex={index}
      catalogStatus={catalogStatus}
      onClose={onClose}
    />
  );
}

function SpaceArtifactSingleHeader({
  fromSpace,
  spaceReturnSearch,
  showBackDivider,
  title,
  type,
  activeArtifact,
  canMutateArtifact,
  onTogglePin,
  onMoveToFolder,
  onRename,
  onDelete,
}: {
  readonly fromSpace: boolean;
  readonly spaceReturnSearch: SpaceRouteSearch;
  readonly showBackDivider: boolean;
  readonly title: string;
  readonly type: OpenArtifactTypeId;
  readonly activeArtifact: OpenArtifactSummary | null;
  readonly canMutateArtifact: boolean;
  readonly onTogglePin: () => void;
  readonly onMoveToFolder: () => void;
  readonly onRename: () => void;
  readonly onDelete: () => void;
}) {
  return (
    <WorkspacePageHeader electron={isElectron} className="border-b border-border/60">
      {fromSpace ? (
        <>
          <Link
            to="/apps/space"
            search={spaceReturnSearch}
            className="[-webkit-app-region:no-drag] flex shrink-0 items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
          >
            <ChevronLeftIcon className="size-4" />
            <T>Space</T>
          </Link>
          {showBackDivider && title ? (
            <span aria-hidden="true" className="h-4 w-px shrink-0 bg-border/80" />
          ) : null}
        </>
      ) : null}
      {title ? (
        <h1 className="flex min-w-0 flex-1 items-center gap-1.5 text-sm font-medium">
          <SpaceTypeIcon type={type} className="size-4" tinted />
          <span className="truncate">{title}</span>
        </h1>
      ) : (
        <div className="flex-1" />
      )}
      {activeArtifact && canMutateArtifact ? (
        <SpaceArtifactMoreMenu
          artifact={activeArtifact}
          onTogglePin={onTogglePin}
          onMoveToFolder={onMoveToFolder}
          onRename={onRename}
          onDelete={onDelete}
        />
      ) : null}
    </WorkspacePageHeader>
  );
}

export function SpaceArtifactPage({
  artifactId,
  environmentId: requestedEnvironmentId,
  fromSpace = false,
  spaceReturnSearch,
}: {
  artifactId: typeof OpenArtifactId.Type;
  environmentId?: EnvironmentId | undefined;
  fromSpace?: boolean;
  spaceReturnSearch?: SpaceRouteSearch | undefined;
}) {
  const primaryEnvironmentId = useAtomValue(primaryEnvironmentIdAtom);
  const environmentId = requestedEnvironmentId ?? primaryEnvironmentId;
  return (
    <SpaceArtifactWorkbench
      key={environmentId ?? ""}
      artifactId={artifactId}
      environmentId={environmentId}
      primaryEnvironmentId={primaryEnvironmentId}
      fromSpace={fromSpace}
      spaceReturnSearch={spaceReturnSearch}
    />
  );
}

function SpaceArtifactTabPane({
  tab,
  environmentId,
  visible,
  previewAvailable,
  canOpenArtifact,
  hidePendingFallback = false,
  readInitialSpaceToolbar,
  onOpened,
  onError,
  onSpaceStreamState,
}: {
  readonly tab: SpaceArtifactTab;
  readonly environmentId: EnvironmentId | null;
  readonly visible: boolean;
  readonly previewAvailable: boolean;
  readonly canOpenArtifact: boolean;
  readonly hidePendingFallback?: boolean;
  readonly readInitialSpaceToolbar: () => SpaceArtifactToolbarConfig | null;
  readonly onOpened: (
    artifactId: typeof OpenArtifactId.Type,
    summary: OpenArtifactSummary,
    previewTabId: string,
    previewRuntime: PreviewRuntime,
  ) => void;
  readonly onError: (artifactId: typeof OpenArtifactId.Type, message: string) => void;
  readonly onSpaceStreamState?: (
    artifactId: typeof OpenArtifactId.Type,
    state: SpaceStreamLifecycleState,
  ) => void;
}) {
  const gt = useGT();
  const registry = useContext(RegistryContext);
  const syntheticThreadId = ThreadId.make(`space-artifact-${tab.artifactId}`);
  const threadRef = environmentId ? scopeThreadRef(environmentId, syntheticThreadId) : null;

  const reportOpened = useEffectEvent(onOpened);
  const reportError = useEffectEvent(onError);
  const readInitialToolbar = useEffectEvent(readInitialSpaceToolbar);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Boots the server preview session for this artifact tab and always closes it on unmount or late cancellation.
  useEffect(() => {
    if (!environmentId || !canOpenArtifact) return;
    let cancelled = false;
    let openedPreviewTabId: string | null = null;
    const runtime = artifactPreviewRuntime(environmentId);
    const initialSpaceToolbar = runtime === "server" ? readInitialToolbar() : null;
    if (runtime === "desktop") {
      warmRemotePreviewTunnel(environmentId);
    }
    const closePreview = (previewTabId: string) => {
      void runAtomCommand(
        registry,
        previewEnvironment.close,
        {
          environmentId,
          input: {
            threadId: ThreadId.make(`space-artifact-${tab.artifactId}`),
            tabId: previewTabId,
          },
        },
        { reportFailure: false },
      );
    };
    void runAppCommand(registry, openOpenArtifact, {
      environmentId,
      input: {
        id: tab.artifactId,
        runtime,
        ...(initialSpaceToolbar ? { spaceToolbar: initialSpaceToolbar } : {}),
      },
    })
      .then((opened) => {
        if (cancelled) {
          closePreview(opened.preview.tabId);
          return;
        }
        openedPreviewTabId = opened.preview.tabId;
        const ref = scopeThreadRef(
          environmentId,
          ThreadId.make(`space-artifact-${tab.artifactId}`),
        );
        applyPreviewServerSnapshot(ref, opened.preview);
        reportOpened(
          tab.artifactId,
          opened.artifact,
          opened.preview.tabId,
          opened.preview.runtime ?? runtime,
        );
      })
      .catch((cause) => {
        if (cancelled) return;
        reportError(
          tab.artifactId,
          cause instanceof Error && cause.message.trim()
            ? cause.message
            : gt`Could not open this artifact.`,
        );
      });
    return () => {
      cancelled = true;
      if (openedPreviewTabId) {
        closePreview(openedPreviewTabId);
      }
    };
  }, [canOpenArtifact, environmentId, gt, registry, tab.artifactId]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- report the active desktop visit to the host only when a live pane becomes visible
  useEffect(() => {
    if (!visible || !environmentId || !canOpenArtifact || !tab.previewTabId || tab.error) return;
    void runAppCommand(registry, activateOpenArtifact, {
      environmentId,
      input: { id: tab.artifactId, tabId: tab.previewTabId },
    }).catch(() => {});
  }, [
    visible,
    environmentId,
    canOpenArtifact,
    tab.artifactId,
    tab.previewTabId,
    tab.error,
    registry,
  ]);

  if (tab.error) {
    return (
      <div
        className={cn(
          "grid min-h-0 flex-1 place-items-center p-6 text-center",
          !visible && "hidden",
        )}
      >
        <div className="space-y-2">
          <p role="alert" className="text-sm text-muted-foreground">
            {tab.error}
          </p>
          <Button size="sm" variant="outline" render={<Link to="/apps/space" />}>
            <T>Back to Space</T>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div
      data-space-tab-pane={tab.id}
      className={cn("flex min-h-0 min-w-0 flex-1 flex-col", !visible && "hidden")}
    >
      {!previewAvailable || !canOpenArtifact ? (
        <div className="grid min-h-0 flex-1 place-items-center p-6 text-center text-sm text-muted-foreground">
          <T>This preview is not available in this session.</T>
        </div>
      ) : threadRef && tab.previewTabId ? (
        <PreviewView
          threadRef={threadRef}
          tabId={tab.previewTabId}
          visible={visible}
          framed={false}
          onSpaceStreamState={(state) => onSpaceStreamState?.(tab.artifactId, state)}
        />
      ) : hidePendingFallback ? (
        <div className="min-h-0 flex-1 bg-background" />
      ) : (
        <div className="grid min-h-0 flex-1 place-items-center p-6 text-center text-sm text-muted-foreground">
          <T>Opening artifact…</T>
        </div>
      )}
    </div>
  );
}

function SpaceArtifactWorkbench({
  artifactId,
  environmentId,
  primaryEnvironmentId,
  fromSpace,
  spaceReturnSearch: requestedSpaceReturnSearch,
}: {
  artifactId: typeof OpenArtifactId.Type;
  environmentId: EnvironmentId | null;
  primaryEnvironmentId: EnvironmentId | null;
  fromSpace: boolean;
  spaceReturnSearch?: SpaceRouteSearch | undefined;
}) {
  const gt = useGT();
  const translate = useMessages();
  const registry = useContext(RegistryContext);
  const navigate = useNavigate();
  const previewAvailable = usePreviewAvailable(environmentId);
  const canOperatePreview = useEnvironmentScope(environmentId, AuthPreviewOperateScope);
  const canReadLibrary = useEnvironmentScope(environmentId, AuthOrchestrationReadScope);
  const canMutateArtifact = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const canOpenArtifact = canOperatePreview && canReadLibrary;

  const initialTabId = artifactTabKey(artifactId);
  const [tabs, setTabs] = useState<ReadonlyArray<SpaceWorkbenchTab>>(() => [
    createInitialArtifactTab(environmentId, artifactId),
  ]);
  const [activeTabId, setActiveTabId] = useState<string>(initialTabId);
  const [chatThreadId, setChatThreadId] = useState<ThreadId | null>(null);
  const [chatFocusSignal, setChatFocusSignal] = useState(0);
  const [askPopoverOpen, setAskPopoverOpen] = useState(false);
  const [pendingFeedback, setPendingFeedback] = useState<PendingArtifactFeedback | null>(null);
  const [resolvingChat, setResolvingChat] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [baseMoveOpen, setBaseMoveOpen] = useState(false);
  const spaceReturnSearch = fromSpace ? (requestedSpaceReturnSearch ?? {}) : {};
  const nextBaseTabSeqRef = useRef(1);
  const [toolbarMetrics, setToolbarMetrics] = useState<SpaceToolbarMetrics>(
    DEFAULT_SPACE_TOOLBAR_METRICS,
  );
  const [toolbarDragRegion, setToolbarDragRegion] = useState<{
    readonly key: string;
    readonly region: DesktopPreviewSpaceToolbarDragRegion;
  } | null>(null);
  const toolbarProbeRef = useRef<HTMLDivElement | null>(null);
  const syncedUrlArtifactIdRef = useRef<typeof OpenArtifactId.Type>(artifactId);
  const lastSentServerToolbarRef = useRef<Map<string, string>>(new Map());
  const syncedBridgeArtifactIdsRef = useRef<Set<string>>(new Set());
  const readyTabIdsRef = useRef<Set<string>>(new Set());
  const errorTabIdsRef = useRef<Set<string>>(new Set());

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Measures workspace topbar height and collapsed-sidebar/WCO insets so the merged Shell toolbar aligns cleanly without a duplicate header row.
  useEffect(() => {
    const probe = toolbarProbeRef.current;
    if (!probe) return;
    const sync = () => {
      const next = readSpaceToolbarMetrics(probe);
      setToolbarMetrics((previous) =>
        previous.insetLeft === next.insetLeft &&
        previous.insetRight === next.insetRight &&
        previous.toolbarHeight === next.toolbarHeight
          ? previous
          : next,
      );
    };
    sync();
    const wrapper = probe.closest('[data-slot="sidebar-wrapper"]');
    const inset = probe.closest('[data-slot="sidebar-inset"]');
    const observed: Element[] = [probe];
    if (inset) observed.push(inset);
    const stopResize = observeResize(observed, sync);
    const observer = wrapper ? new MutationObserver(sync) : null;
    observer?.observe(wrapper!, {
      attributes: true,
      attributeFilter: [
        "data-sidebar-state",
        "data-sidebar-drag-state",
        "data-workspace-frame",
        "data-workspace-top-tabs",
      ],
    });
    window.addEventListener("resize", sync);
    return () => {
      stopResize();
      observer?.disconnect();
      window.removeEventListener("resize", sync);
    };
  }, []);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Resets the workbench when navigating externally to a different artifact while preserving multi-tab state on internal URL sync.
  useEffect(() => {
    if (artifactId === syncedUrlArtifactIdRef.current) return;
    syncedUrlArtifactIdRef.current = artifactId;
    const nextTabId = artifactTabKey(artifactId);
    setTabs([createInitialArtifactTab(environmentId, artifactId)]);
    setActiveTabId(nextTabId);
    setChatThreadId(null);
    setAskPopoverOpen(false);
    setMoveOpen(false);
    setBaseMoveOpen(false);
    setPendingFeedback((previous) => {
      discardPendingFeedback(previous);
      return null;
    });
  }, [artifactId, environmentId]);

  const activeTab = tabs.find((tab) => tab.id === activeTabId) ?? tabs[0]!;
  const activeArtifactTab = activeTab.kind === "artifact" ? activeTab : null;
  const activeBaseTab = activeTab.kind === "base" ? activeTab : null;
  const activeBaseTableName = activeBaseTab ? baseTableFromRoute(activeBaseTab.route) : undefined;
  const activeArtifact = activeArtifactTab?.summary ?? null;
  const activeArtifactThreadRef =
    environmentId && activeArtifactTab
      ? scopeThreadRef(
          environmentId,
          ThreadId.make(`space-artifact-${activeArtifactTab.artifactId}`),
        )
      : null;
  const activePreviewState = useThreadPreviewState(activeArtifactThreadRef);
  const activePreviewSession = activeArtifactTab?.previewTabId
    ? (activePreviewState.sessions[activeArtifactTab.previewTabId] ?? null)
    : null;
  const activePreviewDesktopOverlay = activeArtifactTab?.previewTabId
    ? (activePreviewState.desktopByTabId[activeArtifactTab.previewTabId] ?? null)
    : null;
  const activePreviewNavStatus = activePreviewSession
    ? previewNavStatus(activePreviewSession, activePreviewDesktopOverlay)
    : null;
  const desktopBridgeReady =
    activeArtifactTab?.previewRuntime !== "desktop" ||
    Boolean(window.desktopBridge?.preview.setArtifactBridge);
  const activeNativeServerTab =
    environmentId !== null &&
    rendersServerTabNatively(environmentId, primaryEnvironmentId, activePreviewSession);
  const activeIsServerStream =
    activeArtifactTab?.previewRuntime === "server" && !activeNativeServerTab;
  const activeStreamStalled =
    activeIsServerStream && activeArtifactTab?.serverStreamState === "stalled";
  const activeShellAvailable =
    activeArtifactTab !== null &&
    !activeArtifactTab.toolbarSyncFailed &&
    !activeArtifactTab.shellToolbarError &&
    !activeStreamStalled &&
    desktopBridgeReady &&
    isSpaceShellAvailable(activeArtifactTab.artifactId, activePreviewNavStatus);
  const activeOwnerShell = useQuietThreadShell(
    environmentId && activeArtifact?.threadId
      ? scopeThreadRef(environmentId, activeArtifact.threadId)
      : null,
  );
  const liveThreadState: OpenArtifactThreadState = activeOwnerShell
    ? activeOwnerShell.deletedAt != null
      ? "none"
      : activeOwnerShell.archivedAt != null
        ? "archived"
        : activeOwnerShell.settledAt != null || activeOwnerShell.settledOverride === "settled"
          ? "settled"
          : "active"
    : (activeArtifact?.threadState ?? "none");
  const liveThreadId = liveThreadState === "none" ? null : (activeArtifact?.threadId ?? null);
  const liveThreadTitle =
    liveThreadState === "none"
      ? null
      : (activeOwnerShell?.title ?? activeArtifact?.threadTitle ?? null);
  const isMultiTab = tabs.length > 1;
  const useMergedShellToolbar = Boolean(
    !isMultiTab &&
    activeArtifactTab !== null &&
    !activeArtifactTab.error &&
    activeShellAvailable &&
    previewAvailable &&
    canOpenArtifact,
  );
  const activeNavStatusTag = activePreviewNavStatus?._tag ?? "Idle";
  const activeSurfaceState = activeArtifactTab
    ? {
        previewTabId: activeArtifactTab.previewTabId,
        isServerStream: activeIsServerStream,
        serverStreamState: activeArtifactTab.serverStreamState,
        navStatusTag: activeNavStatusTag,
        toolbarReady: activeArtifactTab.toolbarReady,
      }
    : null;
  const activeSurfaceReady =
    activeSurfaceState !== null && isSpaceArtifactSurfaceReady(activeSurfaceState);
  const showSpaceLoadingCover = Boolean(useMergedShellToolbar && !activeSurfaceReady);
  const isFillViewport =
    !activePreviewSession?.viewport || activePreviewSession.viewport._tag === "fill";
  const activeZoomFactor = activePreviewDesktopOverlay?.zoomFactor ?? 1;
  const toolbarDragHeight =
    activeZoomFactor > 0 && activeZoomFactor < 1
      ? `calc(var(--workspace-topbar-height) * ${activeZoomFactor})`
      : undefined;
  const activeToolbarDragRegionKey =
    useMergedShellToolbar && isElectron && isFillViewport && activeArtifactTab?.previewTabId
      ? `${activeArtifactTab.artifactId}:${activeArtifactTab.previewTabId}`
      : null;
  const activeToolbarDragRegion =
    activeToolbarDragRegionKey !== null && toolbarDragRegion?.key === activeToolbarDragRegionKey
      ? toolbarDragRegion.region
      : null;
  const buildSpaceToolbarConfig = (
    pinned: boolean,
    title: string | null,
  ): SpaceArtifactToolbarConfig => ({
    showBack: fromSpace,
    showMore: canMutateArtifact,
    pinned,
    insetLeft: toolbarMetrics.insetLeft,
    insetRight: toolbarMetrics.insetRight,
    toolbarHeight: toolbarMetrics.toolbarHeight,
    labels: {
      back: gt`Space`,
      backAriaLabel: gt`Back to Space`,
      more: gt`More options for ${{ name: title || gt`Untitled` }}`,
      addToSidebar: gt`Add to sidebar`,
      removeFromSidebar: gt`Remove from sidebar`,
      moveToFolder: gt`Move to folder…`,
      rename: gt`Rename`,
      delete: gt`Delete`,
    },
  });
  const activeSpaceToolbarConfig = useMergedShellToolbar
    ? buildSpaceToolbarConfig(
        activeArtifact?.pinned ?? activeArtifactTab?.pinned ?? false,
        activeArtifact?.title ?? (activeArtifactTab?.title || null),
      )
    : null;
  const activeSpaceToolbarKey = JSON.stringify(activeSpaceToolbarConfig);

  const changeStream = useAtomValue(
    environmentId ? openArtifactChanges({ environmentId, input: {} }) : IDLE_OPEN_ARTIFACT_CHANGE,
  );
  const latestChange = changeStream._tag === "Success" ? changeStream.value : null;
  const handledEventIdRef = useRef<string | null>(null);

  function updateArtifactTab(
    targetArtifactId: typeof OpenArtifactId.Type,
    updater: (tab: SpaceArtifactTab) => SpaceArtifactTab,
  ) {
    setTabs((current) => {
      let changed = false;
      const next = current.map((tab) => {
        if (tab.kind !== "artifact" || tab.artifactId !== targetArtifactId) return tab;
        const updated = updater(tab);
        if (updated !== tab) changed = true;
        return updated;
      });
      return changed ? next : current;
    });
  }

  function updateBaseTab(targetTabId: string, updater: (tab: SpaceBaseTab) => SpaceBaseTab) {
    setTabs((current) => {
      let changed = false;
      const next = current.map((tab) => {
        if (tab.kind !== "base" || tab.id !== targetTabId) return tab;
        const updated = updater(tab);
        if (updated !== tab) changed = true;
        return updated;
      });
      return changed ? next : current;
    });
  }

  function focusChat(nextThreadId: ThreadId) {
    setChatThreadId(nextThreadId);
    setChatFocusSignal((count) => count + 1);
  }

  async function resolveAndOpenChat(
    targetArtifactId: typeof OpenArtifactId.Type,
    mode: "new" | "reopen",
    pending?: PendingArtifactFeedback | null,
  ) {
    if (!environmentId || resolvingChat) return;
    setResolvingChat(true);
    setAskPopoverOpen(false);
    let succeeded = false;
    try {
      const resolved = await runAppCommand(registry, resolveOpenArtifactChat, {
        environmentId,
        input: {
          id: targetArtifactId,
          mode,
          ...(pending?.kind === "server" ? { pendingRequestId: pending.pendingRequestId } : {}),
        },
      });
      succeeded = true;
      setPendingFeedback(null);
      rememberOpenArtifactSummary(environmentId, resolved.artifact);
      updateArtifactTab(targetArtifactId, (tab) => ({
        ...tab,
        title: resolved.artifact.title,
        type: resolved.artifact.type,
        pinned: resolved.artifact.pinned,
        summary: resolved.artifact,
      }));
      if (resolved.artifact.type === "design" || resolved.artifact.type === "slides") {
        if (!pending) {
          const localPending = consumePendingSpaceDesignOptions(environmentId, targetArtifactId);
          const pendingDesignOptions = resolved.pendingDesignOptions ?? localPending;
          if (pendingDesignOptions) {
            const skillId =
              resolved.artifact.type === "slides"
                ? ("open-artifact-create-slides" as const)
                : ("design-options" as const);
            seedSpaceArtifactDesignDraft({
              environmentId,
              threadId: resolved.threadId,
              designOptions: { ...pendingDesignOptions, artifactId: targetArtifactId },
              skillId,
              chipLabel: translate(bottegaComposerSkillLabels[skillId]),
            });
          }
        } else if (resolved.pendingFeedbackDelivered === true) {
          consumePendingSpaceDesignOptions(environmentId, targetArtifactId);
        }
      }
      focusChat(resolved.threadId);
      if (resolved.pendingFeedbackDelivered === false) {
        toastManager.add({
          type: "error",
          title: gt`Could not deliver your pending comment. Please send it again.`,
        });
      }
      if (pending?.kind === "desktop") {
        resolveDesktopArtifactBridgeRequest(pending.tabId, pending.replayId, "replay");
      }
    } catch (cause) {
      toastManager.add({
        type: "error",
        title:
          cause instanceof Error && cause.message.trim()
            ? cause.message
            : gt`Could not open conversation.`,
      });
    }
    if (!succeeded) {
      discardPendingFeedback(pending ?? null);
      setPendingFeedback(null);
    }
    setResolvingChat(false);
  }

  function triggerAskFlow(input: {
    readonly artifactId: typeof OpenArtifactId.Type;
    readonly threadId: ThreadId | null;
    readonly threadState: OpenArtifactThreadState;
    readonly toggleIfActive: boolean;
    readonly pending?: PendingArtifactFeedback | null;
  }) {
    if (input.threadState === "active" && input.threadId !== null) {
      if (input.toggleIfActive && chatThreadId === input.threadId) {
        setChatThreadId(null);
      } else {
        focusChat(input.threadId);
      }
      return;
    }
    if (input.threadState === "none") {
      void resolveAndOpenChat(input.artifactId, "new", input.pending);
      return;
    }
    setPendingFeedback((previous) => {
      discardPendingFeedback(previous);
      return input.pending ?? null;
    });
    setAskPopoverOpen(true);
  }

  function selectTab(nextTabId: string) {
    setActiveTabId(nextTabId);
    setAskPopoverOpen(false);
    setMoveOpen(false);
    setBaseMoveOpen(false);
    setPendingFeedback((previous) => {
      discardPendingFeedback(previous);
      return null;
    });
  }

  function closeTab(targetTabId: string) {
    const current = tabs;
    if (current.length <= 1) return;
    const index = current.findIndex((tab) => tab.id === targetTabId);
    if (index === -1) return;
    const closingTab = current[index]!;
    const nextTabs = current.filter((tab) => tab.id !== targetTabId);
    const fallback = nextTabs[Math.min(index, nextTabs.length - 1)]!;

    setTabs(nextTabs);
    if (activeTabId === targetTabId) {
      setActiveTabId(fallback.id);
      setAskPopoverOpen(false);
      setPendingFeedback((previous) => {
        discardPendingFeedback(previous);
        return null;
      });
    }

    // Keep the browser URL synchronized whenever the URL's artifact tab is closed or deleted.
    if (closingTab.kind === "artifact" && closingTab.artifactId === artifactId) {
      const nextArtifactTab =
        fallback.kind === "artifact"
          ? fallback
          : nextTabs.find((tab): tab is SpaceArtifactTab => tab.kind === "artifact");
      if (nextArtifactTab) {
        syncedUrlArtifactIdRef.current = nextArtifactTab.artifactId;
        void navigate({
          to: "/apps/space/artifact/$artifactId",
          params: { artifactId: nextArtifactTab.artifactId },
          search: {
            ...(environmentId ? { environmentId } : {}),
            ...(fromSpace
              ? { from: "space" as const, ...spaceSearchToReturnParams(spaceReturnSearch) }
              : {}),
          },
          replace: true,
        });
      } else {
        void navigate({ to: "/apps/space", search: spaceReturnSearch, replace: true });
      }
    }
  }

  async function handleTogglePin() {
    if (!environmentId || !activeArtifact) return;
    try {
      const updated = await runAppCommand(registry, updateOpenArtifact, {
        environmentId,
        input: { id: activeArtifact.id, pinned: !activeArtifact.pinned },
      });
      rememberOpenArtifactSummary(environmentId, updated);
      updateArtifactTab(activeArtifact.id, (tab) => ({
        ...tab,
        pinned: updated.pinned,
        summary: updated,
      }));
    } catch {
      toastManager.add({ type: "error", title: gt`Could not update the sidebar.` });
    }
  }

  async function handleRename(nextTitle: string) {
    if (!environmentId || !activeArtifact) return;
    const updated = await runAppCommand(registry, updateOpenArtifact, {
      environmentId,
      input: { id: activeArtifact.id, title: nextTitle },
    });
    rememberOpenArtifactSummary(environmentId, updated);
    updateArtifactTab(activeArtifact.id, (tab) => ({
      ...tab,
      title: updated.title,
      pinned: updated.pinned,
      summary: updated,
    }));
  }

  async function handleDelete() {
    if (!environmentId || !activeArtifact) return;
    const deletedTitle = activeArtifact.title;
    const deletedId = activeArtifact.id;
    try {
      await runAppCommand(registry, deleteOpenArtifact, {
        environmentId,
        input: { id: deletedId },
      });
      toastManager.add({
        type: "info",
        title: gt`Moved "${{ name: deletedTitle }}" to trash`,
        actionProps: {
          children: gt`Undo`,
          onClick: () => {
            void runAppCommand(registry, restoreOpenArtifact, {
              environmentId,
              input: { id: deletedId },
            }).catch(() => {
              toastManager.add({
                type: "error",
                title: gt`Could not restore "${{ name: deletedTitle }}".`,
              });
            });
          },
        },
      });
      if (tabs.length > 1) {
        closeTab(artifactTabKey(deletedId));
      } else {
        await navigate({ to: "/apps/space", search: spaceReturnSearch, replace: true });
      }
    } catch {
      toastManager.add({
        type: "error",
        title: gt`Could not delete "${{ name: deletedTitle }}".`,
      });
    }
  }

  function runSpaceToolbarAction(action: SpaceArtifactToolbarAction) {
    if (action === "space_back") {
      void navigate({ to: "/apps/space", search: spaceReturnSearch });
    } else if (action === "space_toggle_pin") {
      void handleTogglePin();
    } else if (action === "space_move_to_folder") {
      setMoveOpen(true);
    } else if (action === "space_rename") {
      setRenameOpen(true);
    } else if (action === "space_delete") {
      void handleDelete();
    }
  }

  const handleServerArtifactEvent = useEffectEvent((event: NonNullable<typeof latestChange>) => {
    if (!activeArtifactTab || event.id !== activeArtifactTab.artifactId) return;
    const mergedThreadId =
      event.threadId !== undefined ? event.threadId : (activeArtifact?.threadId ?? null);
    const mergedThreadState: OpenArtifactThreadState =
      event.threadState ?? activeArtifact?.threadState ?? "none";
    const mergedThreadTitle =
      event.threadTitle !== undefined ? event.threadTitle : (activeArtifact?.threadTitle ?? null);

    if (
      event.threadId !== undefined ||
      event.threadState !== undefined ||
      event.threadTitle !== undefined
    ) {
      updateArtifactTab(activeArtifactTab.artifactId, (tab) =>
        tab.summary
          ? {
              ...tab,
              summary: {
                ...tab.summary,
                threadId: mergedThreadId,
                threadState: mergedThreadState,
                threadTitle: mergedThreadTitle,
              },
            }
          : tab,
      );
    }

    if (event.reason === "space_toolbar_ready") {
      if (event.tabId !== undefined) {
        readyTabIdsRef.current.add(event.tabId);
      }
      if (
        activeArtifactTab.previewTabId !== null &&
        (event.tabId === undefined || event.tabId === activeArtifactTab.previewTabId)
      ) {
        updateArtifactTab(activeArtifactTab.artifactId, (tab) =>
          tab.toolbarReady && !tab.shellToolbarError
            ? tab
            : { ...tab, toolbarReady: true, shellToolbarError: false },
        );
      }
    } else if (event.reason === "space_toolbar_error") {
      if (event.tabId !== undefined) {
        errorTabIdsRef.current.add(event.tabId);
      }
      if (
        activeArtifactTab.previewTabId !== null &&
        (event.tabId === undefined || event.tabId === activeArtifactTab.previewTabId)
      ) {
        updateArtifactTab(activeArtifactTab.artifactId, (tab) =>
          tab.shellToolbarError ? tab : { ...tab, shellToolbarError: true },
        );
      }
    } else if (
      event.reason === "space_back" ||
      event.reason === "space_toggle_pin" ||
      event.reason === "space_move_to_folder" ||
      event.reason === "space_rename" ||
      event.reason === "space_delete"
    ) {
      if (
        event.tabId !== undefined &&
        event.tabId === activeArtifactTab.previewTabId &&
        (event.reason === "space_back" ? fromSpace : canMutateArtifact)
      ) {
        runSpaceToolbarAction(event.reason);
      }
    } else if (event.reason === "ask_agent") {
      triggerAskFlow({
        artifactId: activeArtifactTab.artifactId,
        threadId: mergedThreadId,
        threadState: mergedThreadState,
        toggleIfActive: true,
      });
    } else if (event.reason === "comment_sent" && mergedThreadId !== null) {
      if (
        environmentId &&
        (activeArtifactTab.type === "design" || activeArtifactTab.type === "slides")
      ) {
        consumePendingSpaceDesignOptions(environmentId, activeArtifactTab.artifactId);
      }
      focusChat(mergedThreadId);
    } else if (event.reason === "comment_needs_chat") {
      triggerAskFlow({
        artifactId: activeArtifactTab.artifactId,
        threadId: mergedThreadId,
        threadState: mergedThreadState,
        toggleIfActive: false,
        pending: event.pendingRequestId
          ? { kind: "server", pendingRequestId: event.pendingRequestId }
          : null,
      });
    }
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Reacts once per eventId to server-emitted Ask agent, comment send, and toolbar events for the active artifact.
  useEffect(() => {
    if (!latestChange || !latestChange.eventId) return;
    if (handledEventIdRef.current === latestChange.eventId) return;
    handledEventIdRef.current = latestChange.eventId;
    handleServerArtifactEvent(latestChange);
  }, [latestChange]);

  const readActiveSpaceToolbarConfig = useEffectEvent(() => activeSpaceToolbarConfig);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Keeps Desktop Electron and Server Browser bridges in sync with each open Space artifact's threadState and merged toolbar config.
  useEffect(() => {
    const activeToolbar = readActiveSpaceToolbarConfig();
    const artifactTabs = tabs.filter((tab): tab is SpaceArtifactTab => tab.kind === "artifact");
    const currentArtifactIds = new Set<string>();
    const currentServerKeys = new Set<string>();
    for (const tab of artifactTabs) {
      currentArtifactIds.add(tab.artifactId);
      const isActive = activeArtifactTab?.id === tab.id;
      const tabToolbar = isActive ? activeToolbar : null;
      setSpaceArtifactBridgeState(tab.artifactId, {
        threadState: isActive ? liveThreadState : (tab.summary?.threadState ?? "none"),
        spaceToolbar: tabToolbar,
      });
      if (environmentId && tab.previewRuntime === "server" && tab.previewTabId) {
        const key = `${tab.artifactId}:${tab.previewTabId}`;
        currentServerKeys.add(key);
        const serialized = isActive ? activeSpaceToolbarKey : "null";
        if (lastSentServerToolbarRef.current.get(key) !== serialized) {
          lastSentServerToolbarRef.current.set(key, serialized);
          if ((tab.toolbarSyncFailed || tab.shellToolbarError) && tabToolbar === null) continue;
          const targetArtifactId = tab.artifactId;
          const targetTabId = tab.previewTabId;
          void runAppCommand(registry, setOpenArtifactToolbar, {
            environmentId,
            input: {
              id: targetArtifactId,
              tabId: targetTabId,
              spaceToolbar: tabToolbar,
            },
          })
            .then(() => {
              if (tabToolbar !== null) {
                setTabs((current) =>
                  current.map((entry) =>
                    entry.kind === "artifact" &&
                    entry.artifactId === targetArtifactId &&
                    entry.previewTabId === targetTabId &&
                    entry.toolbarSyncFailed
                      ? { ...entry, toolbarSyncFailed: false }
                      : entry,
                  ),
                );
              }
            })
            .catch(() => {
              if (tabToolbar !== null) {
                setTabs((current) =>
                  current.map((entry) =>
                    entry.kind === "artifact" &&
                    entry.artifactId === targetArtifactId &&
                    entry.previewTabId === targetTabId
                      ? { ...entry, toolbarSyncFailed: true }
                      : entry,
                  ),
                );
              }
            });
        }
      }
    }
    for (const previousId of syncedBridgeArtifactIdsRef.current) {
      if (!currentArtifactIds.has(previousId)) {
        setSpaceArtifactBridgeState(previousId, null);
      }
    }
    syncedBridgeArtifactIdsRef.current = currentArtifactIds;
    for (const key of lastSentServerToolbarRef.current.keys()) {
      if (!currentServerKeys.has(key)) {
        lastSentServerToolbarRef.current.delete(key);
      }
    }
  }, [
    activeArtifactTab?.id,
    activeSpaceToolbarKey,
    environmentId,
    liveThreadState,
    registry,
    tabs,
  ]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Releases Desktop bridge entries when the Space workbench unmounts.
  useEffect(() => {
    return () => {
      for (const id of syncedBridgeArtifactIdsRef.current) {
        setSpaceArtifactBridgeState(id, null);
      }
      syncedBridgeArtifactIdsRef.current.clear();
      lastSentServerToolbarRef.current.clear();
    };
  }, []);

  const handleDesktopToolbarActionEvent = useEffectEvent((event: Event) => {
    const detail = (event as CustomEvent<SpaceDesktopToolbarActionDetail>).detail;
    if (
      !activeArtifactTab ||
      detail?.artifactId !== activeArtifactTab.artifactId ||
      detail.tabId !== activeArtifactTab.previewTabId
    ) {
      return;
    }
    if (detail.action === "space_back" ? !fromSpace : !canMutateArtifact) return;
    runSpaceToolbarAction(detail.action);
  });

  const handleDesktopToolbarDragRegionEvent = useEffectEvent((event: Event) => {
    const detail = (event as CustomEvent<SpaceDesktopToolbarDragRegionDetail>).detail;
    if (
      !activeArtifactTab ||
      detail?.artifactId !== activeArtifactTab.artifactId ||
      detail.tabId !== activeArtifactTab.previewTabId
    ) {
      return;
    }
    const key = `${detail.artifactId}:${detail.tabId}`;
    if (detail.dragRegion === null) {
      setToolbarDragRegion((previous) => (previous?.key === key ? null : previous));
      return;
    }
    const nextRegion = detail.dragRegion;
    setToolbarDragRegion((previous) =>
      previous?.key === key &&
      previous.region.leftRatio === nextRegion.leftRatio &&
      previous.region.widthRatio === nextRegion.widthRatio
        ? previous
        : { key, region: nextRegion },
    );
  });

  const handleDesktopToolbarReadyEvent = useEffectEvent((event: Event) => {
    const detail = (event as CustomEvent<SpaceDesktopToolbarReadyDetail>).detail;
    if (!detail?.artifactId) return;
    if (detail.tabId) {
      readyTabIdsRef.current.add(detail.tabId);
    }
    if (
      !activeArtifactTab ||
      detail.artifactId !== activeArtifactTab.artifactId ||
      (detail.tabId &&
        activeArtifactTab.previewTabId !== null &&
        detail.tabId !== activeArtifactTab.previewTabId)
    ) {
      return;
    }
    if (activeArtifactTab.previewTabId === null) return;
    updateArtifactTab(activeArtifactTab.artifactId, (tab) =>
      tab.toolbarReady && !tab.shellToolbarError
        ? tab
        : { ...tab, toolbarReady: true, shellToolbarError: false },
    );
  });

  const handleDesktopToolbarErrorEvent = useEffectEvent((event: Event) => {
    const detail = (event as CustomEvent<SpaceDesktopToolbarErrorDetail>).detail;
    if (!detail?.artifactId) return;
    if (detail.tabId) {
      errorTabIdsRef.current.add(detail.tabId);
    }
    if (
      !activeArtifactTab ||
      detail.artifactId !== activeArtifactTab.artifactId ||
      (detail.tabId &&
        activeArtifactTab.previewTabId !== null &&
        detail.tabId !== activeArtifactTab.previewTabId)
    ) {
      return;
    }
    if (activeArtifactTab.previewTabId === null) return;
    updateArtifactTab(activeArtifactTab.artifactId, (tab) =>
      tab.shellToolbarError ? tab : { ...tab, shellToolbarError: true },
    );
  });

  const handleDesktopAskEvent = useEffectEvent((event: Event) => {
    const detail = (event as CustomEvent<{ readonly artifactId?: string }>).detail;
    if (!activeArtifactTab || detail?.artifactId !== activeArtifactTab.artifactId) return;
    triggerAskFlow({
      artifactId: activeArtifactTab.artifactId,
      threadId: liveThreadId,
      threadState: liveThreadState,
      toggleIfActive: true,
    });
  });

  const handleDesktopCommentSentEvent = useEffectEvent((event: Event) => {
    const detail = (event as CustomEvent<{ readonly artifactId?: string }>).detail;
    if (!activeArtifactTab || detail?.artifactId !== activeArtifactTab.artifactId) return;
    if (
      environmentId &&
      (activeArtifactTab.type === "design" || activeArtifactTab.type === "slides")
    ) {
      consumePendingSpaceDesignOptions(environmentId, activeArtifactTab.artifactId);
    }
    if (liveThreadId !== null) {
      focusChat(liveThreadId);
    }
  });

  const handleDesktopCommentNeedsChatEvent = useEffectEvent((event: Event) => {
    const detail = (event as CustomEvent<SpaceDesktopCommentNeedsChatDetail>).detail;
    if (!activeArtifactTab || detail?.artifactId !== activeArtifactTab.artifactId) return;
    triggerAskFlow({
      artifactId: activeArtifactTab.artifactId,
      threadId: liveThreadId,
      threadState: liveThreadState,
      toggleIfActive: false,
      pending: detail.replayId
        ? { kind: "desktop", tabId: detail.tabId, replayId: detail.replayId }
        : null,
    });
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Bridges Electron desktop webview Ask agent, comment-send, and Space toolbar events into the Space workbench flow.
  useEffect(() => {
    window.addEventListener("bottega:space-ask-agent", handleDesktopAskEvent);
    window.addEventListener("bottega:space-comment-sent", handleDesktopCommentSentEvent);
    window.addEventListener("bottega:space-comment-needs-chat", handleDesktopCommentNeedsChatEvent);
    window.addEventListener("bottega:space-toolbar-action", handleDesktopToolbarActionEvent);
    window.addEventListener(
      "bottega:space-toolbar-drag-region",
      handleDesktopToolbarDragRegionEvent,
    );
    window.addEventListener("bottega:space-toolbar-ready", handleDesktopToolbarReadyEvent);
    window.addEventListener("bottega:space-toolbar-error", handleDesktopToolbarErrorEvent);
    return () => {
      window.removeEventListener("bottega:space-ask-agent", handleDesktopAskEvent);
      window.removeEventListener("bottega:space-comment-sent", handleDesktopCommentSentEvent);
      window.removeEventListener(
        "bottega:space-comment-needs-chat",
        handleDesktopCommentNeedsChatEvent,
      );
      window.removeEventListener("bottega:space-toolbar-action", handleDesktopToolbarActionEvent);
      window.removeEventListener(
        "bottega:space-toolbar-drag-region",
        handleDesktopToolbarDragRegionEvent,
      );
      window.removeEventListener("bottega:space-toolbar-ready", handleDesktopToolbarReadyEvent);
      window.removeEventListener("bottega:space-toolbar-error", handleDesktopToolbarErrorEvent);
    };
  }, []);

  const workbenchCardTarget: SpaceWorkbenchCardTarget = {
    openArtifact(input) {
      const nextId = artifactTabKey(input.artifactId);
      setTabs((current) => {
        if (current.some((tab) => tab.id === nextId)) return current;
        return [
          ...current,
          {
            id: nextId,
            kind: "artifact",
            artifactId: input.artifactId,
            title: input.title,
            type: input.type ?? "design",
            pinned: false,
            summary: null,
            previewTabId: null,
            previewRuntime: null,
            serverStreamState: "pending",
            toolbarReady: false,
            error: null,
          },
        ];
      });
      selectTab(nextId);
    },
    openBase(input) {
      const existing = tabs.find(
        (tab): tab is SpaceBaseTab =>
          tab.kind === "base" && tab.projectId === input.projectId && tab.route === input.route,
      );
      if (existing) {
        selectTab(existing.id);
        return;
      }
      const nextId = `base:${nextBaseTabSeqRef.current++}`;
      setTabs((current) => [
        ...current,
        {
          id: nextId,
          kind: "base",
          projectId: input.projectId,
          route: input.route,
          title: input.title,
        },
      ]);
      selectTab(nextId);
    },
  };

  const askPopoverProps = activeArtifact
    ? {
        threadTitle: liveThreadTitle,
        busy: resolvingChat,
        popoverOpen: askPopoverOpen,
        onPopoverOpenChange: (nextOpen: boolean) => {
          setAskPopoverOpen(nextOpen);
          if (!nextOpen) {
            setPendingFeedback((previous) => {
              discardPendingFeedback(previous);
              return null;
            });
          }
        },
        onAdoptNew: () => {
          void resolveAndOpenChat(activeArtifact.id, "new", pendingFeedback);
        },
        onReopenOriginal: () => {
          void resolveAndOpenChat(activeArtifact.id, "reopen", pendingFeedback);
        },
      }
    : null;

  return (
    <SidebarInset>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col lg:flex-row">
        <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
          <div
            ref={toolbarProbeRef}
            aria-hidden="true"
            className={cn(
              "pointer-events-none invisible absolute top-0 left-0 -z-10 h-[var(--workspace-topbar-height)] w-0 overflow-hidden",
              isElectron && "wco:pr-(--workspace-native-controls-inset)",
              COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS,
            )}
          />
          {useMergedShellToolbar ? (
            isElectron ? (
              <>
                {toolbarMetrics.insetLeft > 0 ? (
                  <div
                    aria-hidden="true"
                    className="drag-region absolute top-0 left-0 z-[35] h-[var(--workspace-topbar-height)]"
                    style={{ width: toolbarMetrics.insetLeft }}
                  />
                ) : null}
                {activeToolbarDragRegion ? (
                  <div
                    aria-hidden="true"
                    data-space-toolbar-drag-region=""
                    className="drag-region absolute top-0 z-[35] h-[var(--workspace-topbar-height)]"
                    style={{
                      left: `${activeToolbarDragRegion.leftRatio * 100}%`,
                      width: `${activeToolbarDragRegion.widthRatio * 100}%`,
                      ...(toolbarDragHeight !== undefined ? { height: toolbarDragHeight } : {}),
                    }}
                  />
                ) : null}
                {toolbarMetrics.insetRight > 0 ? (
                  <div
                    aria-hidden="true"
                    className="drag-region absolute top-0 right-0 z-[35] h-[var(--workspace-topbar-height)]"
                    style={{ width: toolbarMetrics.insetRight }}
                  />
                ) : null}
              </>
            ) : null
          ) : isMultiTab ? (
            <WorkspacePageHeader electron={isElectron} className="border-b border-border/60">
              {fromSpace ? (
                <Link
                  to="/apps/space"
                  search={spaceReturnSearch}
                  className="[-webkit-app-region:no-drag] flex shrink-0 items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
                >
                  <ChevronLeftIcon className="size-4" />
                  <T>Space</T>
                </Link>
              ) : null}

              <div
                role="tablist"
                aria-label={gt`Open creations`}
                data-space-workbench-tabs=""
                className="[-webkit-app-region:no-drag] flex min-w-0 flex-1 items-center gap-1 overflow-x-auto"
              >
                {tabs.map((tab) => {
                  const selected = tab.id === activeTab.id;
                  const label = tab.title || (tab.kind === "base" ? "Base" : gt`Untitled`);
                  return (
                    <div
                      key={tab.id}
                      role="presentation"
                      data-space-tab={tab.id}
                      data-active={selected ? "true" : "false"}
                      className={cn(
                        "group flex max-w-52 shrink-0 items-center gap-1 rounded-md border px-2 py-1 text-xs transition-colors",
                        selected
                          ? "border-border bg-muted/70 font-medium text-foreground"
                          : "border-transparent text-muted-foreground hover:bg-muted/40 hover:text-foreground",
                      )}
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left"
                        onClick={() => selectTab(tab.id)}
                      >
                        {tab.kind === "artifact" ? (
                          <SpaceTypeIcon type={tab.type} className="size-3.5 shrink-0" tinted />
                        ) : (
                          <SpaceTypeIcon type="base" className="size-3.5 shrink-0" tinted />
                        )}
                        <span className="truncate">{label}</span>
                      </button>
                      <button
                        type="button"
                        aria-label={gt`Close ${{ name: label }}`}
                        className="cursor-pointer rounded p-0.5 text-muted-foreground opacity-70 hover:bg-background/80 hover:text-foreground hover:opacity-100"
                        onClick={() => closeTab(tab.id)}
                      >
                        <XIcon className="size-3" />
                      </button>
                    </div>
                  );
                })}
              </div>

              {activeArtifact && canMutateArtifact ? (
                <SpaceArtifactMoreMenu
                  artifact={activeArtifact}
                  onTogglePin={() => void handleTogglePin()}
                  onMoveToFolder={() => setMoveOpen(true)}
                  onRename={() => setRenameOpen(true)}
                  onDelete={() => void handleDelete()}
                />
              ) : activeBaseTab && activeBaseTableName && canMutateArtifact ? (
                <SpaceBaseTabMoreMenu
                  tableName={activeBaseTableName}
                  onMoveToFolder={() => setBaseMoveOpen(true)}
                />
              ) : null}
            </WorkspacePageHeader>
          ) : (
            <SpaceArtifactSingleHeader
              fromSpace={fromSpace}
              spaceReturnSearch={spaceReturnSearch}
              showBackDivider={false}
              title={activeArtifact?.title ?? activeArtifactTab?.title ?? ""}
              type={activeArtifact?.type ?? activeArtifactTab?.type ?? "design"}
              activeArtifact={activeArtifact}
              canMutateArtifact={canMutateArtifact}
              onTogglePin={() => void handleTogglePin()}
              onMoveToFolder={() => setMoveOpen(true)}
              onRename={() => setRenameOpen(true)}
              onDelete={() => void handleDelete()}
            />
          )}

          {askPopoverProps ? (
            <div className="pointer-events-none absolute bottom-14 left-1/2 z-30 -translate-x-1/2">
              <div className="pointer-events-auto">
                <SpaceAskAgentControl {...askPopoverProps} />
              </div>
            </div>
          ) : null}

          {showSpaceLoadingCover && activeArtifactTab ? (
            <div
              data-space-artifact-loading=""
              className="absolute inset-0 z-40 flex flex-col bg-background"
            >
              <SpaceArtifactSingleHeader
                fromSpace={fromSpace}
                spaceReturnSearch={spaceReturnSearch}
                showBackDivider
                title={activeArtifactTab.title}
                type={activeArtifactTab.type}
                activeArtifact={activeArtifact}
                canMutateArtifact={canMutateArtifact}
                onTogglePin={() => void handleTogglePin()}
                onMoveToFolder={() => setMoveOpen(true)}
                onRename={() => setRenameOpen(true)}
                onDelete={() => void handleDelete()}
              />
              <div role="status" className="grid min-h-0 flex-1 place-items-center bg-muted/35 p-6">
                <span className="sr-only">
                  <T>Opening artifact…</T>
                </span>
                <LoaderCircleIcon
                  aria-hidden="true"
                  className="size-5 animate-spin text-muted-foreground/60"
                />
              </div>
            </div>
          ) : null}

          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            {tabs.map((tab) => {
              const visible = tab.id === activeTab.id;
              if (tab.kind === "artifact") {
                return (
                  <SpaceArtifactTabPane
                    key={tab.id}
                    tab={tab}
                    environmentId={environmentId}
                    visible={visible}
                    previewAvailable={previewAvailable}
                    canOpenArtifact={canOpenArtifact}
                    hidePendingFallback={showSpaceLoadingCover && visible}
                    readInitialSpaceToolbar={() =>
                      !isMultiTab
                        ? buildSpaceToolbarConfig(
                            tab.summary?.pinned ?? tab.pinned ?? false,
                            tab.title || null,
                          )
                        : null
                    }
                    onOpened={(openedId, summary, previewTabId, previewRuntime) => {
                      if (environmentId) {
                        rememberOpenArtifactSummary(environmentId, summary);
                      }
                      updateArtifactTab(openedId, (current) => ({
                        ...current,
                        title: summary.title,
                        type: summary.type,
                        pinned: summary.pinned,
                        summary,
                        previewTabId,
                        previewRuntime,
                        serverStreamState: "pending",
                        toolbarReady:
                          current.toolbarReady || readyTabIdsRef.current.has(previewTabId),
                        toolbarSyncFailed: false,
                        shellToolbarError: errorTabIdsRef.current.has(previewTabId),
                        error: null,
                      }));
                    }}
                    onSpaceStreamState={(targetId, streamState) => {
                      updateArtifactTab(targetId, (current) =>
                        current.serverStreamState === streamState
                          ? current
                          : { ...current, serverStreamState: streamState },
                      );
                    }}
                    onError={(erroredId, message) => {
                      updateArtifactTab(erroredId, (current) => ({
                        ...current,
                        error: message,
                      }));
                    }}
                  />
                );
              }
              return (
                <div
                  key={tab.id}
                  data-space-tab-pane={tab.id}
                  className={cn("flex min-h-0 min-w-0 flex-1 flex-col", !visible && "hidden")}
                >
                  <AppView
                    app={{ projectId: tab.projectId, appId: BOTTEGA_BASE_APP_ID }}
                    environmentId={environmentId}
                    surface="panel"
                    route={tab.route}
                    onRoute={(nextRoute) => {
                      const nextTable = baseTableFromRoute(nextRoute);
                      updateBaseTab(tab.id, (current) => {
                        const nextTitle = nextTable ?? current.title;
                        if (current.route === nextRoute && current.title === nextTitle) {
                          return current;
                        }
                        return { ...current, route: nextRoute, title: nextTitle };
                      });
                    }}
                  />
                </div>
              );
            })}
          </div>
        </div>

        {chatThreadId && environmentId ? (
          <SpaceWorkbenchCardTargetContext value={workbenchCardTarget}>
            <SpaceChatPane
              environmentId={environmentId}
              threadId={chatThreadId}
              focusSignal={chatFocusSignal}
              onClose={() => setChatThreadId(null)}
            />
          </SpaceWorkbenchCardTargetContext>
        ) : null}
      </div>

      {activeArtifact ? (
        <RenameItemDialog
          key={`${activeArtifact.id}:${activeArtifact.title}:${renameOpen ? "1" : "0"}`}
          open={renameOpen}
          initialTitle={activeArtifact.title}
          onOpenChange={setRenameOpen}
          onConfirm={handleRename}
        />
      ) : null}

      {moveOpen && activeArtifact && environmentId ? (
        <SpaceArtifactMoveDialogHost
          environmentId={environmentId}
          artifact={activeArtifact}
          onClose={() => setMoveOpen(false)}
        />
      ) : null}

      {baseMoveOpen && activeBaseTab && activeBaseTableName && environmentId ? (
        <SpaceBaseTabMoveDialogHost
          environmentId={environmentId}
          projectId={activeBaseTab.projectId}
          tableName={activeBaseTableName}
          onClose={() => setBaseMoveOpen(false)}
        />
      ) : null}
    </SidebarInset>
  );
}
