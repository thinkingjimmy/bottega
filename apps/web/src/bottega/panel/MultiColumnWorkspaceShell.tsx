/**
 * [INPUT]: Active thread panel state, responsive breakpoint state, preview metadata, launcher actions, main conversation children, and fallback right panel.
 * [OUTPUT]: Unified Multi-column workspace hook (with effective-layout quota host sync), framing CSS constants, header control, and MultiColumnWorkspaceShell hosting animated equal-width cards and the narrow-screen sheet under one stable tree.
 * [POS]: Single Bottega workspace shell entry point called by inherited ChatView.tsx when Labs Workspace layout is set to Multi-column.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import {
  resolveDesktopWorkspaceLayout,
  type PreviewSessionSnapshot,
  type ResolvedKeybindingsConfig,
  type ScopedThreadRef,
} from "@t3tools/contracts";
import { Atom } from "effect/reactivity";
import { T, useGT } from "gt-react";
import { PanelRightOpenIcon } from "lucide-react";
import {
  useLayoutEffect,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from "react";

import { openArtifactList } from "~/bottega/apps/appRpc";
import { isVisiblePanel } from "~/bottega/featureVisibility";
import { dockFloatingPreviewInPanel } from "~/components/preview/agentOpenedPreviews";
import { Button } from "~/components/ui/button";
import { useClientSettings } from "~/hooks/useSettings";
import type { ShortcutMatchContext } from "~/keybindings";
import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";
import {
  readActivePreviewSessions,
  setActivePreviewTab,
  type DesktopPreviewOverlay,
} from "~/previewStateStore";
import {
  type RightPanelSurface,
  type ThreadRightPanelState,
  useRightPanelStore,
} from "~/rightPanelStore";
import { useEnvironmentQuery } from "~/state/query";
import { environmentThreadShells } from "~/state/threads";

import { MultiColumnAddMenu, type MultiColumnAddMenuProps } from "./MultiColumnAddMenu";
import { MultiColumnCardDeck } from "./MultiColumnCardDeck";
import { useMultiColumnContainerSelection } from "./multiColumnContainerSelection";
import {
  canRevealMultiColumnCard,
  deriveMultiColumnDeck,
  EMPTY_MULTI_COLUMN_DECK,
  type MultiColumnCard,
  type MultiColumnDeck,
} from "./multiColumnDeck.logic";
import { MULTI_COLUMN_TOP_SHELF_HEIGHT } from "./multiColumnMotion.logic";
import { MultiColumnResizeHandle } from "./MultiColumnResizeHandle";
import {
  buildMultiColumnGridTemplateColumns,
  getMultiColumnWeightsSnapshot,
  MULTI_COLUMN_CHAT_COLUMN_ID,
  resetMultiColumnWeights,
  resolveMultiColumnFractions,
  setMultiColumnWeights,
  subscribeMultiColumnWeights,
} from "./multiColumnResize.logic";
import { registerMultiColumnQuotaHost } from "./multiColumnStore.logic";
import { MultiColumnTopShelf } from "./MultiColumnTopShelf";
import { useMultiColumnTransition } from "./useMultiColumnTransition";

export type MultiColumnAddActionProps = Omit<
  MultiColumnAddMenuProps,
  | "threadRef"
  | "deck"
  | "previewSessions"
  | "keybindings"
  | "getShortcutContext"
  | "onRestoreCard"
  | "onFocusCard"
  | "enforceQuotas"
  | "compactTrigger"
>;

export interface MultiColumnWorkspaceState {
  /** True whenever Labs Multi-column is selected on a desktop/web main thread (both wide cards and narrow sheet). */
  readonly selected: boolean;
  /** True only when the equal-width card layout is actively rendered (wide viewport, not narrow sheet). */
  readonly cardsActive: boolean;
  /** True when the viewport is at or below the narrow sheet breakpoint while Multi-column is selected. */
  readonly compactSheet: boolean;
  /** True when the full-width Multi-column top shelf is shown above the card grid. */
  readonly shelfActive: boolean;
  readonly threadRef: ScopedThreadRef | null;
  readonly surfaces: ReadonlyArray<RightPanelSurface>;
  readonly deck: MultiColumnDeck;
}

export interface MultiColumnWorkspaceShellProps {
  readonly workspace: MultiColumnWorkspaceState;
  readonly containerRef?: ((node: HTMLDivElement | null) => void) | undefined;
  readonly mainThreadTitle: string;
  readonly activeSurfaceId: string | null;
  readonly rightPanelOpen: boolean;
  readonly previewServerEpoch?: string | null | undefined;
  readonly previewSessions: Readonly<Record<string, PreviewSessionSnapshot>>;
  readonly desktopByTabId: Readonly<Record<string, DesktopPreviewOverlay>>;
  readonly terminalLabelsById: ReadonlyMap<string, string>;
  readonly keybindings?: ResolvedKeybindingsConfig | undefined;
  readonly getShortcutContext?: (() => ShortcutMatchContext) | undefined;
  readonly addActions: MultiColumnAddActionProps;
  readonly onCloseSheet?: (() => void) | undefined;
  readonly onCloseSurface: (surface: RightPanelSurface) => void;
  readonly onCloseSelectedSurfaces: (surfaces: ReadonlyArray<RightPanelSurface>) => void;
  readonly onReorderSurfaces?: ((orderedSurfaceIds: readonly string[]) => void) | undefined;
  readonly renderCardSurface: (input: {
    readonly surface: RightPanelSurface;
    readonly active: boolean;
    readonly hidden: boolean;
    readonly layoutVersion: string;
  }) => ReactNode;
  readonly children: ReactNode;
}

/**
 * Frames ChatView's main conversation column as a first-class workspace card on the sidebar canvas
 * whenever Labs Multi-column cards are active (both idle single-column and multi-column) so adding
 * or closing cards smoothly shrinks and expands the same card element without re-wrapping.
 */
export const MULTI_COLUMN_CHAT_COLUMN_CLASS =
  "[[data-multi-column-canvas=true]>&]:row-start-2 [[data-multi-column-canvas=true]>&]:col-start-1 [[data-multi-column-canvas=true]>&]:overflow-hidden [[data-multi-column-canvas=true]>&]:rounded-xl [[data-multi-column-canvas=true]>&]:border [[data-multi-column-canvas=true]>&]:border-border/80 [[data-multi-column-canvas=true]>&]:bg-background [[data-multi-column-canvas=true]>&]:surface-grain [[data-multi-column-canvas=true]>&]:shadow-sm/5";

/**
 * Switches ChatView's header into a compact card header while the Multi-column top shelf owns the
 * window titlebar, keeping the thread details toggle centered inside the thread card's top-right.
 */
export const MULTI_COLUMN_CHAT_HEADER_CLASS =
  "[[data-multi-column-workspace=active]_&]:h-10! [[data-multi-column-workspace=active]_&]:min-h-10! [[data-multi-column-workspace=active]_&]:pl-3! [[data-multi-column-workspace=active]_&]:pr-3! [[data-multi-column-workspace=active]_&]:[-webkit-app-region:no-drag] [[data-multi-column-workspace=active]_&]:[&_[data-workspace-titlebar-controls]]:inset-y-0 [[data-multi-column-workspace=active]_&]:[&_[data-workspace-titlebar-controls]]:right-2.5 [[data-multi-column-workspace=active]_&]:[&_[data-workspace-titlebar-controls]]:h-full";

const EMPTY_SIDE_CHATS: ReadonlyArray<EnvironmentThreadShell> = [];
const EMPTY_SIDE_CHATS_ATOM = Atom.make(EMPTY_SIDE_CHATS);
const EMPTY_SURFACES: ReadonlyArray<RightPanelSurface> = [];

/**
 * Shared restore action enforcing the same category quota as + Add when cards are active.
 */
function restoreMultiColumnCard(
  threadRef: ScopedThreadRef,
  deck: MultiColumnDeck,
  card: MultiColumnCard,
  enforceQuotas: boolean,
): boolean {
  if (enforceQuotas && !canRevealMultiColumnCard(deck, card.category).allowed) return false;
  useRightPanelStore.getState().restoreSurfaces(threadRef, card.surfaceIds, card.surface.id);
  dockFloatingPreviewInPanel(threadRef);
  if (card.surface.kind === "preview" && card.surface.resourceId) {
    setActivePreviewTab(threadRef, card.surface.resourceId);
  }
  return true;
}

function focusMultiColumnCard(threadRef: ScopedThreadRef, card: MultiColumnCard): void {
  useRightPanelStore.getState().activateSurface(threadRef, card.surface.id);
  dockFloatingPreviewInPanel(threadRef);
  if (card.surface.kind === "preview" && card.surface.resourceId) {
    setActivePreviewTab(threadRef, card.surface.resourceId);
  }
}

function multiColumnWorkspaceContainerProps(
  cardsActive: boolean,
  shelfActive: boolean,
  fractions: readonly number[],
): { readonly className: string; readonly style: CSSProperties | undefined } {
  if (!cardsActive) {
    return {
      className: "relative flex min-h-0 min-w-0 flex-1 overflow-hidden bg-background",
      style: undefined,
    };
  }
  return {
    className: cn(
      "relative grid min-h-0 min-w-0 flex-1 gap-0 overflow-hidden bg-sidebar surface-grain pl-0 pr-1 pb-1",
      shelfActive
        ? "pt-0 [--workspace-topbar-height:var(--workspace-window-topbar-height)]"
        : "pt-1 [--workspace-topbar-height:calc(var(--workspace-window-topbar-height)_-_0.5rem_-_2px)]",
      "[[data-sidebar-state=collapsed]:not([data-sidebar-drag-state=expanded])_&]:pl-1 [[data-sidebar-drag-state=collapsed]_&]:pl-1 motion-safe:[[data-sidebar-motion=true]_&]:transition-[padding-left] [[data-sidebar-motion=true]_&]:duration-(--sidebar-motion-duration) [[data-sidebar-motion=true]_&]:ease-(--sidebar-motion-easing) [[data-sidebar-drag-state]_&]:transition-none!",
      "[&[data-multi-column-transitioning=true]]:isolate",
      "[&[data-multi-column-resizing=true]_iframe]:pointer-events-none [&[data-multi-column-resizing=true]_webview]:pointer-events-none",
    ),
    style: {
      gridTemplateRows: shelfActive
        ? `${MULTI_COLUMN_TOP_SHELF_HEIGHT} minmax(0, 1fr)`
        : "0px minmax(0, 1fr)",
      gridTemplateColumns: shelfActive
        ? buildMultiColumnGridTemplateColumns(fractions)
        : "minmax(0, 1fr)",
    },
  };
}

function useMultiColumnDeck(input: {
  readonly enabled: boolean;
  readonly compactSheet?: boolean | undefined;
  readonly threadRef: ScopedThreadRef | null;
  readonly rightPanelOpen: boolean;
  readonly surfaces: ReadonlyArray<RightPanelSurface>;
  readonly minimizedSurfaceIds: ReadonlyArray<string>;
  readonly activeSurfaceId: string | null;
  readonly previewSessions: Readonly<Record<string, PreviewSessionSnapshot>>;
}): MultiColumnDeck {
  const sideChats = useAtomValue(
    input.enabled && input.threadRef !== null
      ? environmentThreadShells.sideChatsAtom(input.threadRef)
      : EMPTY_SIDE_CHATS_ATOM,
  );
  const selectedSurfaceIdByContainer = useMultiColumnContainerSelection(
    input.enabled ? input.threadRef : null,
  );
  if (!input.enabled || input.threadRef === null) {
    return EMPTY_MULTI_COLUMN_DECK;
  }
  const sideChatThreadIds = new Set(sideChats.map((thread) => thread.id));
  return deriveMultiColumnDeck({
    surfaces: input.surfaces,
    minimizedSurfaceIds: input.minimizedSurfaceIds,
    selectedSurfaceIdByContainer,
    activeSurfaceId: input.activeSurfaceId,
    rightPanelOpen: input.rightPanelOpen,
    compactSheet: input.compactSheet,
    previewSessions: input.previewSessions,
    sideChatThreadIds,
  });
}

/**
 * Single hook called by ChatView to derive Multi-column workspace state and sync
 * effective card-layout quota registration with rightPanelStore.
 */
export function useMultiColumnWorkspace(input: {
  readonly embedded: boolean;
  readonly poppedOut: boolean;
  readonly compactSheet: boolean;
  readonly threadRef: ScopedThreadRef | null;
  readonly rightPanelState: ThreadRightPanelState;
  readonly previewSessions: Readonly<Record<string, PreviewSessionSnapshot>>;
}): MultiColumnWorkspaceState {
  const layout = useClientSettings((settings) => resolveDesktopWorkspaceLayout(settings));
  const selected = !input.embedded && !input.poppedOut && layout === "multi-column";
  const cardsActive = selected && !input.compactSheet;
  const surfaces = selected
    ? input.rightPanelState.surfaces.filter((surface) => isVisiblePanel(surface.kind))
    : EMPTY_SURFACES;
  const deck = useMultiColumnDeck({
    enabled: selected,
    compactSheet: input.compactSheet,
    threadRef: input.threadRef,
    rightPanelOpen: input.rightPanelState.isOpen,
    surfaces,
    minimizedSurfaceIds: input.rightPanelState.minimizedSurfaceIds ?? [],
    activeSurfaceId: input.rightPanelState.activeSurfaceId,
    previewSessions: input.previewSessions,
  });

  const environmentId = input.threadRef?.environmentId ?? null;
  const threadId = input.threadRef?.threadId ?? null;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers this thread's active card host with rightPanelStore so quotas apply only while the card layout is actually active
  useLayoutEffect(() => {
    if (!cardsActive || environmentId === null || threadId === null) return;
    const ref = scopeThreadRef(environmentId, threadId);
    const threadKey = scopedThreadKey(ref);
    const unregister = registerMultiColumnQuotaHost(threadKey, {
      getPreviewSessions: () => readActivePreviewSessions()[threadKey]?.sessions ?? {},
    });
    useRightPanelStore.getState().reconcileMultiColumnQuotas(ref);
    return unregister;
  }, [cardsActive, environmentId, threadId]);

  return {
    selected,
    cardsActive,
    compactSheet: selected && input.compactSheet,
    shelfActive: cardsActive && deck.shelfActive,
    threadRef: input.threadRef,
    surfaces,
    deck,
  };
}

export function MultiColumnHeaderAddTrigger(props: {
  readonly workspace: MultiColumnWorkspaceState;
  readonly previewSessions: Readonly<Record<string, PreviewSessionSnapshot>>;
  readonly keybindings?: ResolvedKeybindingsConfig | undefined;
  readonly getShortcutContext?: (() => ShortcutMatchContext) | undefined;
  readonly addActions: MultiColumnAddActionProps;
}) {
  const gt = useGT();
  const threadRef = props.workspace.threadRef;
  if (!props.workspace.cardsActive || threadRef === null) return null;
  const deck = props.workspace.deck;
  return (
    <div
      data-multi-column-header-trigger=""
      className="flex shrink-0 items-center gap-1.5 [-webkit-app-region:no-drag]"
    >
      {deck.collapsedWithRetained ? (
        <Button
          variant="outline"
          size="sm-pill"
          data-multi-column-restore-workspace=""
          aria-label={gt`Restore cards (${{ count: deck.retainedCount }})`}
          onClick={() => useRightPanelStore.getState().show(threadRef)}
        >
          <PanelRightOpenIcon className="size-3.5" />
          <span>
            <T>Restore</T> ({deck.retainedCount})
          </span>
        </Button>
      ) : null}
      <MultiColumnAddMenu
        {...props.addActions}
        threadRef={threadRef}
        deck={deck}
        previewSessions={props.previewSessions}
        keybindings={props.keybindings}
        getShortcutContext={props.getShortcutContext}
        onRestoreCard={(card) => restoreMultiColumnCard(threadRef, deck, card, true)}
        onFocusCard={(card) => focusMultiColumnCard(threadRef, card)}
      />
    </div>
  );
}

function MultiColumnWorkspaceShelfSlot(props: {
  readonly threadRef: ScopedThreadRef;
  readonly mainThreadTitle: string;
  readonly surfaces: ReadonlyArray<RightPanelSurface>;
  readonly deck: MultiColumnDeck;
  readonly previewSessions: Readonly<Record<string, PreviewSessionSnapshot>>;
  readonly desktopByTabId: Readonly<Record<string, DesktopPreviewOverlay>>;
  readonly terminalLabelsById: ReadonlyMap<string, string>;
  readonly onCloseSurface: (surface: RightPanelSurface) => void;
  readonly onCloseSelectedSurfaces: (surfaces: ReadonlyArray<RightPanelSurface>) => void;
  readonly className?: string | undefined;
}) {
  const hasMinimizedArtifact = props.deck.minimizedCards.some(
    (card) => card.category === "artifact",
  );
  const artifactListQuery = useEnvironmentQuery(
    hasMinimizedArtifact
      ? openArtifactList({ environmentId: props.threadRef.environmentId, input: {} })
      : null,
  );
  if (!props.deck.shelfActive) return null;

  const artifactThumbnailByArtifactId = new Map<string, string>();
  for (const artifact of artifactListQuery.data?.artifacts ?? []) {
    if (artifact.thumbnailUrl) {
      artifactThumbnailByArtifactId.set(artifact.id, artifact.thumbnailUrl);
    }
  }

  const handleCloseCard = (card: MultiColumnCard) => {
    const owned = props.surfaces.filter((surface) => card.surfaceIds.includes(surface.id));
    if (owned.length === 0) return;
    if (owned.length === 1) {
      props.onCloseSurface(owned[0]!);
      return;
    }
    props.onCloseSelectedSurfaces(owned);
  };

  return (
    <MultiColumnTopShelf
      threadRef={props.threadRef}
      deck={props.deck}
      mainThreadTitle={props.mainThreadTitle}
      previewSessions={props.previewSessions}
      desktopByTabId={props.desktopByTabId}
      terminalLabelsById={props.terminalLabelsById}
      artifactThumbnailByArtifactId={artifactThumbnailByArtifactId}
      onRestoreCard={(card) => restoreMultiColumnCard(props.threadRef, props.deck, card, true)}
      onCloseCard={handleCloseCard}
      className={props.className}
    />
  );
}

function MultiColumnWorkspaceDeckSlot(props: {
  readonly threadRef: ScopedThreadRef;
  readonly surfaces: ReadonlyArray<RightPanelSurface>;
  readonly activeSurfaceId: string | null;
  readonly deck: MultiColumnDeck;
  readonly compactSheet: boolean;
  readonly sheetOpen: boolean;
  readonly layoutRevision: number;
  readonly previewServerEpoch?: string | null | undefined;
  readonly previewSessions: Readonly<Record<string, PreviewSessionSnapshot>>;
  readonly desktopByTabId: Readonly<Record<string, DesktopPreviewOverlay>>;
  readonly terminalLabelsById: ReadonlyMap<string, string>;
  readonly keybindings?: ResolvedKeybindingsConfig | undefined;
  readonly getShortcutContext?: (() => ShortcutMatchContext) | undefined;
  readonly addActions: MultiColumnAddActionProps;
  readonly onCloseSheet?: (() => void) | undefined;
  readonly onCloseSurface: (surface: RightPanelSurface) => void;
  readonly onCloseSelectedSurfaces: (surfaces: ReadonlyArray<RightPanelSurface>) => void;
  readonly onReorderSurfaces: (orderedSurfaceIds: readonly string[]) => void;
  readonly renderCardSurface: (input: {
    readonly surface: RightPanelSurface;
    readonly active: boolean;
    readonly hidden: boolean;
    readonly layoutVersion: string;
  }) => ReactNode;
}) {
  if (props.deck.mountedCards.length === 0 && !(props.compactSheet && props.sheetOpen)) return null;

  const activeCardId =
    props.deck.visibleCards.find(
      (card) => props.activeSurfaceId !== null && card.surfaceIds.includes(props.activeSurfaceId),
    )?.id ??
    props.deck.visibleCards.at(-1)?.id ??
    null;

  const handleCloseCard = (card: MultiColumnCard) => {
    const owned = props.surfaces.filter((surface) => card.surfaceIds.includes(surface.id));
    if (owned.length === 0) return;
    if (owned.length === 1) {
      props.onCloseSurface(owned[0]!);
      return;
    }
    props.onCloseSelectedSurfaces(owned);
  };

  const sheetAddMenuProps: MultiColumnAddMenuProps | undefined = props.compactSheet
    ? {
        ...props.addActions,
        threadRef: props.threadRef,
        deck: props.deck,
        previewSessions: props.previewSessions,
        keybindings: props.keybindings,
        getShortcutContext: props.getShortcutContext,
        enforceQuotas: false,
        onRestoreCard: (card) => restoreMultiColumnCard(props.threadRef, props.deck, card, false),
        onFocusCard: (card) => focusMultiColumnCard(props.threadRef, card),
      }
    : undefined;

  return (
    <MultiColumnCardDeck
      threadRef={props.threadRef}
      surfaces={props.surfaces}
      allCards={props.deck.allCards}
      visibleCards={props.deck.visibleCards}
      mountedCards={props.deck.mountedCards}
      activeCardId={activeCardId}
      shelfActive={props.deck.shelfActive}
      compactSheet={props.compactSheet}
      sheetOpen={props.sheetOpen}
      layoutRevision={props.layoutRevision}
      previewServerEpoch={props.previewServerEpoch ?? null}
      previewSessions={props.previewSessions}
      desktopByTabId={props.desktopByTabId}
      terminalLabelsById={props.terminalLabelsById}
      addMenuProps={sheetAddMenuProps}
      onCloseSheet={props.onCloseSheet}
      onFocusCard={(card) => focusMultiColumnCard(props.threadRef, card)}
      onSelectContainerSurface={(_card, surface) => {
        useRightPanelStore.getState().activateSurface(props.threadRef, surface.id);
        if (surface.kind === "preview" && surface.resourceId) {
          setActivePreviewTab(props.threadRef, surface.resourceId);
        }
      }}
      onCloseSingleSurface={props.onCloseSurface}
      onMinimizeCard={(card) =>
        useRightPanelStore.getState().minimizeSurfaces(props.threadRef, card.surfaceIds)
      }
      onCloseCard={handleCloseCard}
      onReorderSurfaces={props.onReorderSurfaces}
      renderSurface={({ card, active, hidden, layoutVersion }) =>
        props.renderCardSurface({ surface: card.surface, active, hidden, layoutVersion })
      }
    />
  );
}

export function MultiColumnWorkspaceShell({
  workspace,
  containerRef,
  mainThreadTitle,
  activeSurfaceId,
  rightPanelOpen,
  previewServerEpoch,
  previewSessions,
  desktopByTabId,
  terminalLabelsById,
  keybindings,
  getShortcutContext,
  addActions,
  onCloseSheet,
  onCloseSurface,
  onCloseSelectedSurfaces,
  onReorderSurfaces,
  renderCardSurface,
  children,
}: MultiColumnWorkspaceShellProps) {
  const threadRef = workspace.threadRef;
  const threadKey = threadRef ? scopedThreadKey(threadRef) : null;
  const [layoutRevision, setLayoutRevision] = useState(0);
  const weightsById = useSyncExternalStore(
    subscribeMultiColumnWeights,
    () => getMultiColumnWeightsSnapshot(threadKey),
    () => getMultiColumnWeightsSnapshot(null),
  );

  const columnIds = [
    MULTI_COLUMN_CHAT_COLUMN_ID,
    ...workspace.deck.visibleCards.map((card) => card.id),
  ];
  const retainColumnIds = [
    MULTI_COLUMN_CHAT_COLUMN_ID,
    ...workspace.deck.allCards.map((card) => card.id),
  ];
  const fractions = resolveMultiColumnFractions(columnIds, weightsById);
  const minimizedCardIds = workspace.deck.minimizedCards.map((card) => card.id);
  const hasVisiblePreviewCard = workspace.deck.visibleCards.some(
    (card) => card.surface.kind === "preview" && card.surface.resourceId !== undefined,
  );

  const { shellRef, ghostHostRef } = useMultiColumnTransition({
    threadKey,
    cardsActive: workspace.selected && workspace.cardsActive,
    shelfActive: workspace.selected && workspace.shelfActive,
    columnIds,
    fractions,
    minimizedCardIds,
    onTransitionSettled: () => {
      if (hasVisiblePreviewCard) {
        setLayoutRevision((current) => current + 1);
      }
    },
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- mirrors the pinned + Add trigger width into a CSS variable so the top shelf reserves its exact footprint without overlapping minimized chips
  useLayoutEffect(() => {
    const shell = shellRef.current;
    if (!shell || !workspace.cardsActive || threadKey === null) {
      shell?.style.removeProperty("--multi-column-add-width");
      return;
    }
    const addButton = shell.querySelector<HTMLElement>("[data-multi-column-add-button]");
    if (!addButton) return;
    const syncWidth = () => {
      const width = Math.ceil(addButton.getBoundingClientRect().width);
      if (width > 0) {
        shell.style.setProperty("--multi-column-add-width", `${width}px`);
      }
    };
    syncWidth();
    return observeResize(addButton, syncWidth);
  }, [shellRef, threadKey, workspace.cardsActive]);

  const attachShellRef = (node: HTMLDivElement | null) => {
    shellRef.current = node;
    containerRef?.(node);
  };

  if (!workspace.selected) {
    return (
      <div
        ref={attachShellRef}
        className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden bg-background"
      >
        {children}
      </div>
    );
  }

  const container = multiColumnWorkspaceContainerProps(
    workspace.cardsActive,
    workspace.shelfActive,
    fractions,
  );
  const handleReorderSurfaces =
    onReorderSurfaces ??
    ((orderedIds: readonly string[]) => {
      if (threadRef) useRightPanelStore.getState().reorderSurfaces(threadRef, orderedIds);
    });

  return (
    <div
      ref={attachShellRef}
      data-multi-column-canvas={workspace.cardsActive ? "true" : undefined}
      data-multi-column-workspace={
        workspace.cardsActive ? (workspace.shelfActive ? "active" : "idle") : "sheet"
      }
      className={container.className}
      style={container.style}
    >
      {workspace.cardsActive && threadRef ? (
        <MultiColumnWorkspaceShelfSlot
          threadRef={threadRef}
          mainThreadTitle={mainThreadTitle}
          surfaces={workspace.surfaces}
          deck={workspace.deck}
          previewSessions={previewSessions}
          desktopByTabId={desktopByTabId}
          terminalLabelsById={terminalLabelsById}
          onCloseSurface={onCloseSurface}
          onCloseSelectedSurfaces={onCloseSelectedSurfaces}
          className="col-span-full row-start-1 -mr-1 [[data-sidebar-state=collapsed]:not([data-sidebar-drag-state=expanded])_&]:-ml-1 [[data-sidebar-drag-state=collapsed]_&]:-ml-1"
        />
      ) : null}

      {children}

      {threadRef ? (
        <MultiColumnWorkspaceDeckSlot
          threadRef={threadRef}
          surfaces={workspace.surfaces}
          activeSurfaceId={activeSurfaceId}
          deck={workspace.deck}
          compactSheet={workspace.compactSheet}
          sheetOpen={rightPanelOpen}
          layoutRevision={layoutRevision}
          previewServerEpoch={previewServerEpoch}
          previewSessions={previewSessions}
          desktopByTabId={desktopByTabId}
          terminalLabelsById={terminalLabelsById}
          keybindings={keybindings}
          getShortcutContext={getShortcutContext}
          addActions={addActions}
          onCloseSheet={onCloseSheet}
          onCloseSurface={onCloseSurface}
          onCloseSelectedSurfaces={onCloseSelectedSurfaces}
          onReorderSurfaces={handleReorderSurfaces}
          renderCardSurface={renderCardSurface}
        />
      ) : null}

      {workspace.shelfActive && threadKey !== null && workspace.deck.visibleCards.length > 0
        ? workspace.deck.visibleCards.map((card, gapIndex) => (
            <MultiColumnResizeHandle
              key={`resize-${card.id}`}
              gapIndex={gapIndex}
              columnIds={columnIds}
              fractions={fractions}
              onCommitWeights={(nextWeights) =>
                setMultiColumnWeights(threadKey, nextWeights, retainColumnIds)
              }
              onResetWeights={() => resetMultiColumnWeights(threadKey, columnIds)}
            />
          ))
        : null}

      {workspace.cardsActive ? (
        <span
          ref={ghostHostRef}
          aria-hidden="true"
          data-multi-column-ghost-layer=""
          className="pointer-events-none absolute inset-0 -z-1 overflow-hidden"
        />
      ) : null}

      {workspace.compactSheet && rightPanelOpen ? (
        <div
          data-multi-column-sheet-backdrop=""
          aria-hidden
          onClick={onCloseSheet}
          className="fixed inset-0 z-[45] bg-background/60 backdrop-blur-xs"
        />
      ) : null}
    </div>
  );
}
