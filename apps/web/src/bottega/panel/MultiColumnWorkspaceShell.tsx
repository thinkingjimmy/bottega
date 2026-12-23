/**
 * [INPUT]: Active thread panel state, thread group state, responsive breakpoint state, preview metadata, launcher actions, main conversation children, and fallback right panel.
 * [OUTPUT]: Unified Multi-column workspace hook (with effective-layout quota host sync, group-level stable layout engine, silent multi-column card focus tracking, single-card maximize/restore, and Track 2-compatible groupContext), framing CSS constants, peer main-chat column/header components (preserving SquareMenuIcon details trigger + unified [⋯][×] controls), header control, and MultiColumnWorkspaceShell hosting unified drag-and-drop resizable cards and the narrow-screen sheet under one stable tree.
 * [POS]: Single Bottega workspace shell entry point called by inherited ChatView.tsx when Labs Workspace layout is set to Multi-column.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  closestCenter,
  DndContext,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DraggableAttributes,
} from "@dnd-kit/core";
import { restrictToHorizontalAxis } from "@dnd-kit/modifiers";
import { horizontalListSortingStrategy, SortableContext, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import { filterVisibleThreadListThreads } from "@t3tools/client-runtime/state/thread-list";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import {
  AuthOrchestrationOperateScope,
  AuthTerminalOperateScope,
  resolveDesktopWorkspaceLayout,
  type EnvironmentId,
  type PreviewSessionSnapshot,
  type ResolvedKeybindingsConfig,
  type ScopedProjectRef,
  type ScopedThreadRef,
  type ThreadGroup,
} from "@t3tools/contracts";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { Atom } from "effect/reactivity";
import { T, useGT, useMessages } from "gt-react";
import {
  CircleCheckIcon,
  EllipsisIcon,
  GripVerticalIcon,
  Maximize2Icon,
  Minimize2Icon,
  PanelRightOpenIcon,
  Undo2Icon,
  UngroupIcon,
  XIcon,
} from "lucide-react";
import {
  createContext,
  use,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentPropsWithoutRef,
  type ComponentPropsWithRef,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";

import { openArtifactList } from "~/bottega/apps/appRpc";
import { isVisiblePanel } from "~/bottega/featureVisibility";
import { recallCheckoutIsRepo } from "~/components/ChatView.logic";
import { dockFloatingPreviewInPanel } from "~/components/preview/agentOpenedPreviews";
import { threadGroupDestinations, useSnoozeWakeClock } from "~/components/Sidebar.logic";
import type { SnoozeChoice } from "~/components/customSnoozeDialogStore";
import {
  openThreadGroupDialog,
  ungrouped,
  useSetThreadGroups,
} from "~/components/ThreadGroupDialog";
import { Button } from "~/components/ui/button";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "~/components/ui/menu";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { useOptionalSidebarVisibility } from "~/components/ui/sidebar";
import { stackedThreadToast, toastManager } from "~/components/ui/toast";
import { useNewThreadHandler } from "~/hooks/useHandleNewThread";
import { useClientSettings } from "~/hooks/useSettings";
import { useThreadActions } from "~/hooks/useThreadActions";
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
import { planAdvanceToNextThread } from "~/advanceToNextThread";
import { settleAndAdvance } from "~/settleAndAdvance";
import {
  readEnvironmentServerConfigLoaded,
  readEnvironmentThreadGroupsEnabled,
  useDelegatedUnderParent,
  useQuietThreadShell,
  useVisibleThreadShells,
} from "~/state/entities";
import { environmentSummaries } from "~/state/presentation";
import { environmentProjects } from "~/state/projects";
import { useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { readEnvironmentScope, useEnvironmentsWithScope } from "~/state/session";
import { environmentThreadShells } from "~/state/threads";
import { threadTriagePermitted } from "~/state/use-orchestration-command";

import { resolveMultiColumnGroupActionTargets } from "~/bottega/sidebar/multiColumnSidebarGroups.logic";
import { MultiColumnAddMenu, type MultiColumnAddMenuProps } from "./MultiColumnAddMenu";
import { type WarmPanelAppEntry } from "../apps/appPanelKeepAlive.logic";
import { MultiColumnCardDeck } from "./MultiColumnCardDeck";
import { useMultiColumnContainerSelection } from "./multiColumnContainerSelection";
import {
  canRevealMultiColumnCard,
  deriveMultiColumnDeck,
  EMPTY_MULTI_COLUMN_DECK,
  reorderMultiColumnColumnIds,
  reorderMultiColumnSurfaces,
  type MultiColumnCard,
  type MultiColumnDeck,
} from "./multiColumnDeck.logic";
import {
  buildMultiColumnGroupCheckoutTargets,
  canonicalKeyToLocalColumnId,
  getMultiColumnGroupLayoutSnapshot,
  groupPeerThreadSurface,
  isPortableGroupToolSurface,
  localColumnIdToCanonicalKey,
  parseGroupThreadColumnKey,
  planGroupDissolutionSurfaceIds,
  planHideColumnFromGroupLayout,
  planOpenGroupThreadInLayout,
  planReorderGroupLayoutColumns,
  planSettleGroupThreadInLayout,
  reconcileMultiColumnGroupLayout,
  resetMultiColumnGroupWeights,
  resolveMultiColumnWorkspaceColumns,
  scopedRefForThreadSurface,
  setMultiColumnGroupLayout,
  subscribeMultiColumnGroupLayouts,
  updateMultiColumnGroupWeights,
  type MultiColumnGroupLayoutRecord,
  type MultiColumnGroupWorkspaceContext,
} from "./multiColumnGroupWorkspace.logic";
import { MULTI_COLUMN_TOP_SHELF_HEIGHT } from "./multiColumnMotion.logic";
import { MultiColumnResizeHandle } from "./MultiColumnResizeHandle";
import {
  buildMultiColumnGridTemplateColumns,
  getMultiColumnWeightsSnapshot,
  MULTI_COLUMN_CHAT_COLUMN_ID,
  multiColumnCardGridColumn,
  remapMultiColumnWeights,
  resetMultiColumnWeights,
  resolveMultiColumnFractions,
  setMultiColumnWeights,
  subscribeMultiColumnWeights,
} from "./multiColumnResize.logic";
import { registerMultiColumnQuotaHost } from "./multiColumnStore.logic";
import { useMergedGroupPreviewSessions } from "./multiColumnTargetSurface";
import { MultiColumnTopShelf } from "./MultiColumnTopShelf";
import { useMultiColumnTransition } from "./useMultiColumnTransition";

export type {
  MultiColumnGroupCheckoutTarget,
  MultiColumnGroupWorkspaceContext,
} from "./multiColumnGroupWorkspace.logic";

export type MultiColumnAddActionProps = Omit<
  MultiColumnAddMenuProps,
  | "threadRef"
  | "deck"
  | "previewSessions"
  | "keybindings"
  | "getShortcutContext"
  | "onRestoreCard"
  | "onFocusCard"
  | "groupContext"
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
  /** True when Multi-column cards are active on a thread belonging to a group while threadGroupsEnabled is on. */
  readonly groupMode: boolean;
  readonly groupId: string | null;
  readonly groupLayout: MultiColumnGroupLayoutRecord | null;
  /** Track 2-compatible group context for TopShelf group pill/status chips and + Add group menus. */
  readonly groupContext: MultiColumnGroupWorkspaceContext | null;
  readonly threadRef: ScopedThreadRef | null;
  readonly surfaces: ReadonlyArray<RightPanelSurface>;
  readonly previewSessions: Readonly<Record<string, PreviewSessionSnapshot>>;
  readonly deck: MultiColumnDeck;
  /** Logical ordered visible column IDs (may place `"chat"` at any index or omit it when hidden). */
  readonly orderedColumnIds: readonly string[];
  /** Currently rendered column IDs (1 item when a card is maximized, otherwise `orderedColumnIds`). */
  readonly renderedColumnIds: readonly string[];
  readonly mainChatVisible: boolean;
  /** True when the main conversation column is hidden (group-hidden or obscured by another maximized card). */
  readonly mainChatHidden: boolean;
  readonly maximizedColumnId: string | null;
  readonly mainThreadSettled: boolean;
  readonly groupThreadRefByCardId: ReadonlyMap<string, ScopedThreadRef>;
  readonly toggleMaximizeColumn: (columnId: string) => void;
  readonly clearMaximize: () => void;
  readonly hideColumn: (columnId: string) => void;
  readonly reorderColumns: (sourceColumnId: string, targetColumnId: string) => void;
  readonly settleCardThread: (ref: ScopedThreadRef) => void;
  readonly reopenCardThread: (ref: ScopedThreadRef) => void;
  readonly removeCardThreadFromGroup: (ref: ScopedThreadRef) => void;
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
  readonly warmAppEntries?: ReadonlyArray<WarmPanelAppEntry> | undefined;
  readonly renderCardSurface: (input: {
    readonly surface: RightPanelSurface;
    readonly active: boolean;
    readonly hidden: boolean;
    readonly parked?: boolean | undefined;
    readonly threadRef?: ScopedThreadRef | undefined;
    readonly layoutVersion: string;
  }) => ReactNode;
  readonly children: ReactNode;
}

/**
 * Frames ChatView's main conversation column as a first-class workspace card on the sidebar canvas
 * whenever Labs Multi-column cards are active (both idle single-column and multi-column) so adding,
 * reordering, hiding, or maximizing cards smoothly updates the same mounted card element without re-wrapping.
 */
export const MULTI_COLUMN_CHAT_COLUMN_CLASS =
  "[[data-multi-column-canvas=true]>&]:row-start-2 [[data-multi-column-canvas=true]>&]:[grid-column:var(--multi-column-chat-col,1)] [[data-multi-column-chat-hidden=true]>&]:hidden [[data-multi-column-canvas=true]>&]:overflow-hidden [[data-multi-column-canvas=true]>&]:rounded-xl [[data-multi-column-canvas=true]>&]:border [[data-multi-column-canvas=true]>&]:border-border/80 [[data-multi-column-canvas=true]>&[data-multi-column-focused=true]]:border-border [[data-multi-column-canvas=true]>&[data-multi-column-focused=true]]:shadow-sm/10 [[data-multi-column-canvas=true]>&]:bg-background [[data-multi-column-canvas=true]>&]:surface-grain [[data-multi-column-canvas=true]>&]:shadow-sm/5 [[data-multi-column-canvas=true]>&]:transition-[border-color,box-shadow] [[data-multi-column-canvas=true]>&]:duration-150 [[data-multi-column-canvas=true]>&[data-multi-column-focused=false]_[data-chat-header]_h2]:text-muted-foreground [[data-multi-column-canvas=true]>&[data-multi-column-focused=false]_[data-chat-header]_h2]:font-normal [[data-multi-column-canvas=true]>&_[data-chat-header]_h2]:transition-colors [[data-multi-column-canvas=true]>&_[data-chat-header]_h2]:duration-150";

/**
 * Switches ChatView's header into a compact card header while the Multi-column top shelf owns the
 * window titlebar, keeping the thread details toggle and card window actions aligned inside the card header.
 */
export const MULTI_COLUMN_CHAT_HEADER_CLASS =
  "[[data-multi-column-workspace=active]_&]:h-10! [[data-multi-column-workspace=active]_&]:min-h-10! [[data-multi-column-workspace=active]_&]:gap-1.5 [[data-multi-column-workspace=active]_&]:pl-2.5! [[data-multi-column-workspace=active]_&]:pr-2.5! [[data-multi-column-workspace=active]_&]:[-webkit-app-region:no-drag] [[data-multi-column-workspace=active]_&]:[&_[data-workspace-titlebar-controls]]:static! [[data-multi-column-workspace=active]_&]:[&_[data-workspace-titlebar-controls]]:inset-auto [[data-multi-column-workspace=active]_&]:[&_[data-workspace-titlebar-controls]]:h-auto";

const DRAG_MODIFIERS = [restrictToHorizontalAxis];
const FALSE_ATOM = Atom.make(false);
const EMPTY_SIDE_CHATS: ReadonlyArray<EnvironmentThreadShell> = [];
const EMPTY_SIDE_CHATS_ATOM = Atom.make(EMPTY_SIDE_CHATS);
const EMPTY_PROJECTS: ReadonlyArray<EnvironmentProject> = [];
const EMPTY_PROJECTS_ATOM = Atom.make(EMPTY_PROJECTS);
const EMPTY_ENV_IDS: ReadonlyArray<EnvironmentId> = [];
const EMPTY_ENV_IDS_ATOM = Atom.make(EMPTY_ENV_IDS);
const EMPTY_IDENTITIES: ReadonlyArray<{
  readonly environmentId: EnvironmentId;
  readonly label: string;
}> = [];
const EMPTY_IDENTITIES_ATOM = Atom.make(EMPTY_IDENTITIES);
const EMPTY_SURFACES: ReadonlyArray<RightPanelSurface> = [];

interface MultiColumnChatColumnContextValue {
  readonly cardsActive: boolean;
  readonly shelfActive: boolean;
  readonly groupMode: boolean;
  readonly draggable: boolean;
  readonly visible: boolean;
  readonly hiddenByMaximize: boolean;
  readonly isMaximized: boolean;
  readonly isFocused: boolean;
  readonly visualOrder: number | undefined;
  readonly gridColumn: number | undefined;
  readonly totalVisibleColumns: number;
  readonly mainThreadTitle: string;
  readonly isSettled: boolean;
  readonly canSettle: boolean;
  readonly canEditGroup: boolean;
  readonly onFocus: () => void;
  readonly onToggleMaximize: () => void;
  readonly onHide: () => void;
  readonly onSettle: () => void;
  readonly onReopen: () => void;
  readonly onRemoveFromGroup: () => void;
}

const MultiColumnChatColumnContext = createContext<MultiColumnChatColumnContextValue | null>(null);

type SortableListeners = ReturnType<typeof useSortable>["listeners"];

interface MainChatDragHandleBinding {
  readonly attributes: DraggableAttributes;
  readonly listeners: SortableListeners;
}

const MultiColumnMainChatDragHandleContext = createContext<MainChatDragHandleBinding | null>(null);

function MultiColumnSortableMainChatColumn({
  chatColumn,
  className,
  style,
  hidden: propHidden,
  children,
  ...rest
}: ComponentPropsWithoutRef<"div"> & {
  readonly chatColumn: MultiColumnChatColumnContextValue;
}) {
  const effectivelyHidden =
    propHidden === true ||
    (chatColumn.cardsActive && (!chatColumn.visible || chatColumn.hiddenByMaximize));
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: MULTI_COLUMN_CHAT_COLUMN_ID,
    disabled:
      !chatColumn.cardsActive ||
      !chatColumn.draggable ||
      effectivelyHidden ||
      chatColumn.isMaximized,
  });

  const mergedStyle: CSSProperties | undefined =
    chatColumn.cardsActive && !effectivelyHidden
      ? {
          ...style,
          order: chatColumn.visualOrder,
          gridRow: 2,
          gridColumn: chatColumn.gridColumn,
          transform: CSS.Translate.toString(transform),
          transition,
        }
      : style;

  return (
    <MultiColumnMainChatDragHandleContext value={{ attributes, listeners }}>
      <div
        {...rest}
        ref={setNodeRef}
        hidden={effectivelyHidden}
        data-multi-column-focused={
          chatColumn.cardsActive && !effectivelyHidden
            ? chatColumn.isFocused
              ? "true"
              : "false"
            : undefined
        }
        data-multi-column-chat-maximized={
          chatColumn.cardsActive && !effectivelyHidden && chatColumn.isMaximized
            ? "true"
            : undefined
        }
        data-multi-column-maximized-hidden={
          chatColumn.cardsActive && chatColumn.hiddenByMaximize && chatColumn.visible
            ? MULTI_COLUMN_CHAT_COLUMN_ID
            : undefined
        }
        data-multi-column-chat-off-canvas={
          chatColumn.cardsActive && !chatColumn.visible ? "true" : undefined
        }
        onPointerDownCapture={(event) => {
          rest.onPointerDownCapture?.(event);
          if (chatColumn.cardsActive && !effectivelyHidden && !chatColumn.isFocused) {
            chatColumn.onFocus();
          }
        }}
        onFocusCapture={(event) => {
          rest.onFocusCapture?.(event);
          if (chatColumn.cardsActive && !effectivelyHidden && !chatColumn.isFocused) {
            chatColumn.onFocus();
          }
        }}
        className={cn(
          className,
          chatColumn.cardsActive && "group/mc-card",
          effectivelyHidden && "hidden",
          chatColumn.cardsActive && isDragging && "z-40 opacity-90 shadow-md",
        )}
        style={mergedStyle}
      >
        {children}
      </div>
    </MultiColumnMainChatDragHandleContext>
  );
}

/**
 * Drop-in wrapper for ChatView's `[data-chat-column]` element that makes the main conversation
 * a peer draggable, hideable, maximizable card when Labs Multi-column is selected while keeping
 * one stable tree across wide cards and narrow sheet breakpoints.
 */
export function MultiColumnMainChatColumn(props: ComponentPropsWithoutRef<"div">) {
  const chatColumn = use(MultiColumnChatColumnContext);
  if (!chatColumn) {
    return <div {...props} />;
  }
  return <MultiColumnSortableMainChatColumn {...props} chatColumn={chatColumn} />;
}

/**
 * Renders the main Chat card's drag handle inside `<header data-chat-header>` during group
 * multi-column mode so the main Chat column can be reordered among peer cards.
 */
export function MultiColumnMainChatHeaderLeading() {
  const gt = useGT();
  const chatColumn = use(MultiColumnChatColumnContext);
  const dragBinding = use(MultiColumnMainChatDragHandleContext);
  if (!chatColumn?.cardsActive || !chatColumn.groupMode || !chatColumn.draggable) return null;
  return (
    <button
      type="button"
      {...dragBinding?.attributes}
      {...dragBinding?.listeners}
      disabled={chatColumn.isMaximized}
      data-multi-column-drag-handle={MULTI_COLUMN_CHAT_COLUMN_ID}
      aria-label={gt`Drag to reorder ${{ title: chatColumn.mainThreadTitle }}`}
      className={cn(
        "inline-flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground/70 transition-colors [-webkit-app-region:no-drag] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:outline-none",
        chatColumn.isMaximized
          ? "cursor-default opacity-40"
          : "cursor-grab hover:bg-accent/60 hover:text-foreground active:cursor-grabbing",
      )}
    >
      <GripVerticalIcon className="size-3.5" />
    </button>
  );
}

/**
 * Renders the main Chat card's trailing header controls (original thread details toggle + unified
 * `[⋯]` card menu + `[×]` hide button in group mode) inside `<header data-chat-header>`, using
 * silent-focus opacity reveal when multiple columns are open.
 */
export function MultiColumnMainChatHeaderTrailing(props: { readonly children?: ReactNode }) {
  const gt = useGT();
  const chatColumn = use(MultiColumnChatColumnContext);
  const [menuOpen, setMenuOpen] = useState(false);
  if (!chatColumn?.cardsActive || !chatColumn.shelfActive) {
    return <>{props.children}</>;
  }

  const canHide = chatColumn.totalVisibleColumns > 1;
  const canToggleMaximize = chatColumn.isMaximized || chatColumn.totalVisibleColumns >= 2;
  const title = chatColumn.mainThreadTitle;
  const showMoreMenu = chatColumn.groupMode || canToggleMaximize;
  const quietUnfocused = chatColumn.totalVisibleColumns >= 2 && !chatColumn.isFocused && !menuOpen;

  return (
    <div
      data-multi-column-main-chat-actions=""
      className={cn(
        "flex shrink-0 items-center gap-0.5 transition-opacity duration-150 [-webkit-app-region:no-drag]",
        // Match the original SquareMenu thread details toggle to the card header's compact 24px / 14px control scale.
        "[&_[data-thread-panel-toggle]_button]:size-6! [&_[data-thread-panel-toggle]_button]:rounded-md! [&_[data-thread-panel-toggle]_button]:p-0! [&_[data-thread-panel-toggle]_button]:text-muted-foreground [&_[data-thread-panel-toggle]_button]:hover:text-foreground [&_[data-thread-panel-toggle]_button[aria-pressed=true]]:text-foreground [&_[data-thread-panel-toggle]_svg]:size-3.5!",
        quietUnfocused
          ? "opacity-0 group-hover/mc-card:opacity-100 focus-within:opacity-100 has-[[aria-pressed=true]]:opacity-100"
          : "opacity-100",
      )}
    >
      {props.children}
      {showMoreMenu ? (
        <Menu open={menuOpen} onOpenChange={setMenuOpen}>
          <SharedTooltipTrigger
            label={gt`More actions`}
            side="bottom"
            render={
              <MenuTrigger
                render={
                  <Button
                    variant="ghost-muted"
                    size="icon-xs"
                    data-multi-column-card-more={MULTI_COLUMN_CHAT_COLUMN_ID}
                    aria-label={gt`More actions for ${{ label: title }}`}
                  />
                }
              />
            }
          >
            <EllipsisIcon />
          </SharedTooltipTrigger>
          <MenuPopup align="end" side="bottom" sideOffset={6}>
            {chatColumn.groupMode ? (
              chatColumn.isSettled ? (
                <MenuItem
                  disabled={!chatColumn.canSettle}
                  data-multi-column-reopen-card={MULTI_COLUMN_CHAT_COLUMN_ID}
                  onClick={chatColumn.onReopen}
                >
                  <Undo2Icon />
                  <span>{gt`Reopen`}</span>
                </MenuItem>
              ) : (
                <MenuItem
                  disabled={!chatColumn.canSettle}
                  data-multi-column-settle-card={MULTI_COLUMN_CHAT_COLUMN_ID}
                  onClick={chatColumn.onSettle}
                >
                  <CircleCheckIcon />
                  <span>{gt`Settle`}</span>
                </MenuItem>
              )
            ) : null}
            {canToggleMaximize ? (
              <MenuItem
                data-multi-column-maximize-card={MULTI_COLUMN_CHAT_COLUMN_ID}
                onClick={chatColumn.onToggleMaximize}
              >
                {chatColumn.isMaximized ? <Minimize2Icon /> : <Maximize2Icon />}
                <span>{chatColumn.isMaximized ? gt`Restore` : gt`Maximize`}</span>
              </MenuItem>
            ) : null}
            {chatColumn.groupMode ? (
              <>
                <MenuSeparator />
                <MenuItem
                  disabled={!chatColumn.canEditGroup}
                  onClick={chatColumn.onRemoveFromGroup}
                >
                  <UngroupIcon />
                  <span>{gt`Remove from group`}</span>
                </MenuItem>
              </>
            ) : null}
          </MenuPopup>
        </Menu>
      ) : null}
      {chatColumn.groupMode ? (
        <SharedTooltipTrigger
          label={canHide ? gt`Hide from canvas` : gt`At least one card must stay visible`}
          side="bottom"
          disabled={false}
          render={
            <Button
              variant="ghost-muted"
              size="icon-xs"
              disabled={!canHide}
              data-multi-column-hide-card={MULTI_COLUMN_CHAT_COLUMN_ID}
              aria-label={gt`Hide ${{ title }}`}
              onClick={() => {
                if (canHide) chatColumn.onHide();
              }}
            >
              <XIcon />
            </Button>
          }
        />
      ) : null}
    </div>
  );
}

/**
 * Drop-in wrapper for ChatView's `<header data-chat-header>` that lets double-clicking the header
 * background toggle single-card Maximize/Restore while Multi-column cards have >= 2 visible columns.
 */
export function MultiColumnMainChatHeader({
  onDoubleClick,
  ...props
}: ComponentPropsWithRef<"header">) {
  const handleMaximizeDoubleClick = useMultiColumnMainChatHeaderDoubleClick();
  return (
    <header
      {...props}
      onDoubleClick={(event) => {
        onDoubleClick?.(event);
        if (!event.defaultPrevented) handleMaximizeDoubleClick?.(event);
      }}
    />
  );
}

function useMultiColumnMainChatHeaderDoubleClick():
  | ((event: ReactMouseEvent<HTMLElement>) => void)
  | undefined {
  const chatColumn = use(MultiColumnChatColumnContext);
  if (
    !chatColumn?.cardsActive ||
    !chatColumn.shelfActive ||
    (!chatColumn.isMaximized && chatColumn.totalVisibleColumns < 2)
  ) {
    return undefined;
  }
  return (event: ReactMouseEvent<HTMLElement>) => {
    if (
      (event.target as HTMLElement).closest(
        "button, a, input, [role='button'], [role='menuitem']",
      ) !== null
    ) {
      return;
    }
    chatColumn.onToggleMaximize();
  };
}

/**
 * Shared restore action enforcing the same category quota as + Add when cards are active.
 */
function restoreMultiColumnCard(
  threadRef: ScopedThreadRef,
  deck: MultiColumnDeck,
  card: MultiColumnCard,
  enforceQuotas: boolean,
  onClearMaximize?: () => void,
): boolean {
  if (enforceQuotas && !canRevealMultiColumnCard(deck, card.category).allowed) return false;
  onClearMaximize?.();
  useRightPanelStore.getState().restoreSurfaces(threadRef, card.surfaceIds, card.surface.id);
  dockFloatingPreviewInPanel(threadRef);
  if (card.surface.kind === "preview" && card.surface.resourceId) {
    setActivePreviewTab(card.surface.targetThreadRef ?? threadRef, card.surface.resourceId);
  }
  return true;
}

function focusMultiColumnCard(
  threadRef: ScopedThreadRef,
  card: MultiColumnCard,
  onClearMaximize?: () => void,
): void {
  onClearMaximize?.();
  useRightPanelStore.getState().activateSurface(threadRef, card.surface.id);
  dockFloatingPreviewInPanel(threadRef);
  if (card.surface.kind === "preview" && card.surface.resourceId) {
    setActivePreviewTab(card.surface.targetThreadRef ?? threadRef, card.surface.resourceId);
  }
}

function multiColumnWorkspaceContainerProps(
  cardsActive: boolean,
  shelfActive: boolean,
  fractions: readonly number[],
  chatGridColumn: number | undefined,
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
      ...(chatGridColumn !== undefined
        ? ({ "--multi-column-chat-col": String(chatGridColumn) } as CSSProperties)
        : {}),
    },
  };
}

function useMultiColumnDeck(input: {
  readonly enabled: boolean;
  readonly compactSheet?: boolean | undefined;
  readonly groupMode?: boolean | undefined;
  readonly groupMemberThreadKeys?: ReadonlySet<string> | undefined;
  readonly threadRef: ScopedThreadRef | null;
  readonly rightPanelOpen: boolean;
  readonly surfaces: ReadonlyArray<RightPanelSurface>;
  readonly minimizedSurfaceIds: ReadonlyArray<string>;
  readonly activeSurfaceId: string | null;
  readonly previewSessions: Readonly<Record<string, PreviewSessionSnapshot>>;
  readonly sideChatThreadIds: ReadonlySet<string>;
}): MultiColumnDeck {
  const selectedSurfaceIdByContainer = useMultiColumnContainerSelection(
    input.enabled ? input.threadRef : null,
  );
  if (!input.enabled || input.threadRef === null) {
    return EMPTY_MULTI_COLUMN_DECK;
  }
  return deriveMultiColumnDeck({
    surfaces: input.surfaces,
    minimizedSurfaceIds: input.minimizedSurfaceIds,
    selectedSurfaceIdByContainer,
    activeSurfaceId: input.activeSurfaceId,
    rightPanelOpen: input.rightPanelOpen,
    compactSheet: input.compactSheet,
    groupMode: input.groupMode,
    groupMemberThreadKeys: input.groupMemberThreadKeys,
    activeEnvironmentId: input.threadRef.environmentId,
    previewSessions: input.previewSessions,
    sideChatThreadIds: input.sideChatThreadIds,
  });
}

function resolveGroupWithIcon(
  group: ThreadGroup,
  members: readonly EnvironmentThreadShell[],
): ThreadGroup {
  if (group.icon) return group;
  const icon = members.find((member) => member.group?.icon)?.group?.icon;
  return icon ? { ...group, icon } : group;
}

/**
 * Single hook called by ChatView to derive Multi-column workspace state, synchronize group-level
 * stable layouts, enforce effective card-layout quotas, and construct Track 2-compatible groupContext.
 */
export function useMultiColumnWorkspace(input: {
  readonly embedded: boolean;
  readonly poppedOut: boolean;
  readonly compactSheet: boolean;
  readonly threadRef: ScopedThreadRef | null;
  readonly rightPanelState: ThreadRightPanelState;
  readonly previewSessions: Readonly<Record<string, PreviewSessionSnapshot>>;
  readonly onAddFilesForThread?: ((ref: ScopedThreadRef) => void) | undefined;
  readonly onAddDiffForThread?: ((ref: ScopedThreadRef) => void) | undefined;
  readonly onAddTerminalForThread?: ((ref: ScopedThreadRef) => void) | undefined;
}): MultiColumnWorkspaceState {
  const gt = useGT();
  const messages = useMessages();
  const layout = useClientSettings((settings) => resolveDesktopWorkspaceLayout(settings));
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const selected = !input.embedded && !input.poppedOut && layout === "multi-column";
  const cardsActive = selected && !input.compactSheet;
  const environmentId = input.threadRef?.environmentId ?? null;
  const threadId = input.threadRef?.threadId ?? null;
  const threadKey = input.threadRef ? scopedThreadKey(input.threadRef) : null;

  const sideChats = useAtomValue(
    selected && input.threadRef !== null
      ? environmentThreadShells.sideChatsAtom(input.threadRef)
      : EMPTY_SIDE_CHATS_ATOM,
  );
  const sideChatThreadIds = new Set(sideChats.map((thread) => thread.id));

  const threadGroupsEnabled = useAtomValue(
    selected && environmentId !== null
      ? serverEnvironment.threadGroupsEnabledAtom(environmentId)
      : FALSE_ATOM,
  );
  const activeThreadShell = useQuietThreadShell(selected ? input.threadRef : null);
  const rawActiveGroup =
    cardsActive && threadGroupsEnabled ? (activeThreadShell?.group ?? null) : null;
  const groupMode = rawActiveGroup !== null && input.threadRef !== null;
  const groupId = rawActiveGroup?.id ?? null;

  const visibleThreadShells = useVisibleThreadShells(groupMode);
  const delegatedUnderParent = useDelegatedUnderParent();
  const groupMembers =
    groupMode && groupId !== null
      ? filterVisibleThreadListThreads(visibleThreadShells, { delegatedUnderParent }).filter(
          (thread) => thread.group?.id === groupId,
        )
      : EMPTY_SIDE_CHATS;
  const activeGroup =
    rawActiveGroup !== null ? resolveGroupWithIcon(rawActiveGroup, groupMembers) : null;
  const groupMemberThreadKeys = new Set<string>(
    groupMembers.map((member) => scopedThreadKey(scopeThreadRef(member.environmentId, member.id))),
  );
  if (groupMode && threadKey !== null) {
    groupMemberThreadKeys.add(threadKey);
  }

  const sidebarExpanded = useOptionalSidebarVisibility() ?? true;
  const storedGroupLayout = useSyncExternalStore(
    subscribeMultiColumnGroupLayouts,
    () => getMultiColumnGroupLayoutSnapshot(groupId),
    () => null,
  );

  const surfaces = selected
    ? input.rightPanelState.surfaces.filter(
        (surface) =>
          isVisiblePanel(surface.kind) &&
          (groupMode || !(surface.kind === "thread" && surface.groupPeer === true)),
      )
    : EMPTY_SURFACES;
  const mergedPreviewSessions = useMergedGroupPreviewSessions(
    input.threadRef,
    surfaces,
    input.previewSessions,
  );
  const deck = useMultiColumnDeck({
    enabled: selected,
    compactSheet: input.compactSheet,
    groupMode,
    groupMemberThreadKeys: groupMode ? groupMemberThreadKeys : undefined,
    threadRef: input.threadRef,
    rightPanelOpen: input.rightPanelState.isOpen,
    surfaces,
    minimizedSurfaceIds: input.rightPanelState.minimizedSurfaceIds ?? [],
    activeSurfaceId: input.rightPanelState.activeSurfaceId,
    previewSessions: mergedPreviewSessions,
    sideChatThreadIds,
  });

  const groupThreadRefByCardId = new Map<string, ScopedThreadRef>();
  if (environmentId !== null) {
    for (const card of deck.allCards) {
      if (card.category === "group-thread" && card.surface.kind === "thread") {
        groupThreadRefByCardId.set(card.id, scopedRefForThreadSurface(card.surface, environmentId));
      }
    }
  }

  // Single-card maximize state scoped to the active group or thread so route changes reset cleanly.
  const maximizeScopeKey = groupId !== null ? `group:${groupId}` : (threadKey ?? "");
  const [maximizedState, setMaximizedState] = useState<{
    readonly scopeKey: string;
    readonly columnId: string;
  } | null>(null);
  const activeMaximizedColumnId =
    cardsActive && maximizedState !== null && maximizedState.scopeKey === maximizeScopeKey
      ? maximizedState.columnId
      : null;

  const resolvedColumns = resolveMultiColumnWorkspaceColumns({
    groupMode,
    activeThreadRef: input.threadRef,
    groupLayout: storedGroupLayout,
    visibleDeckCardIds: deck.visibleCards.map((card) => card.id),
    groupThreadRefByCardId,
    maximizedColumnId: activeMaximizedColumnId,
  });

  // Automatically exit maximize when a brand-new card opens while a card is maximized.
  const prevOrderedIdsRef = useRef<{
    readonly scopeKey: string;
    readonly ids: readonly string[];
  } | null>(null);
  const clearMaximize = () => {
    setMaximizedState(null);
  };
  const toggleMaximizeColumn = (columnId: string) => {
    if (!cardsActive) return;
    setMaximizedState((current) => {
      if (
        current !== null &&
        current.scopeKey === maximizeScopeKey &&
        current.columnId === columnId
      ) {
        return null;
      }
      if (resolvedColumns.orderedColumnIds.length < 2) return null;
      if (!resolvedColumns.orderedColumnIds.includes(columnId)) return null;
      return { scopeKey: maximizeScopeKey, columnId };
    });
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- restores split layout automatically when a new card enters the canvas while another card is maximized
  useLayoutEffect(() => {
    const prev = prevOrderedIdsRef.current;
    const nextIds = resolvedColumns.orderedColumnIds;
    prevOrderedIdsRef.current = { scopeKey: maximizeScopeKey, ids: nextIds };
    if (activeMaximizedColumnId === null || prev === null || prev.scopeKey !== maximizeScopeKey) {
      return;
    }
    const prevSet = new Set(prev.ids);
    const hasNewColumn = nextIds.some((id) => !prevSet.has(id));
    if (hasNewColumn || nextIds.length < 2 || !nextIds.includes(activeMaximizedColumnId)) {
      setMaximizedState(null);
    }
  }, [activeMaximizedColumnId, maximizeScopeKey, resolvedColumns.orderedColumnIds]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers this thread's active card host with rightPanelStore so quotas apply only while the card layout is actually active
  useLayoutEffect(() => {
    if (!cardsActive || environmentId === null || threadId === null) return;
    const ref = scopeThreadRef(environmentId, threadId);
    const key = scopedThreadKey(ref);
    const unregister = registerMultiColumnQuotaHost(key, {
      getPreviewSessions: () => readActivePreviewSessions()[key]?.sessions ?? {},
    });
    useRightPanelStore.getState().reconcileMultiColumnQuotas(ref);
    return unregister;
  }, [cardsActive, environmentId, threadId]);

  // Reconcile group-level stable layouts, hydrate peer cards + portable tools on group entry,
  // auto-open live Agent threads (< 4 total visible columns), and clean up removed/dissolved peer cards.
  const lastGroupSyncRef = useRef<{
    threadKey: string | null;
    groupId: string | null;
    hydratedEntryKey: string | null;
    memberKeys: ReadonlySet<string>;
  }>({
    threadKey: null,
    groupId: null,
    hydratedEntryKey: null,
    memberKeys: new Set(),
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- synchronizes group-level persistent layout with rightPanelStore peer surfaces and cleans up peer cards on removal/dissolution
  useLayoutEffect(() => {
    const prev = lastGroupSyncRef.current;
    if (!cardsActive || environmentId === null || threadId === null || threadKey === null) {
      if (!input.embedded && environmentId !== null && threadId !== null) {
        const stalePeerIds = input.rightPanelState.surfaces
          .filter((surface) => surface.kind === "thread" && surface.groupPeer === true)
          .map((surface) => surface.id);
        if (stalePeerIds.length > 0) {
          useRightPanelStore
            .getState()
            .syncGroupWorkspaceSurfaces(scopeThreadRef(environmentId, threadId), {
              removeSurfaceIds: stalePeerIds,
            });
        }
      }
      lastGroupSyncRef.current = {
        threadKey,
        groupId: null,
        hydratedEntryKey: null,
        memberKeys: new Set(),
      };
      return;
    }

    const ref = scopeThreadRef(environmentId, threadId);

    // Exiting group mode on the same route thread (group dissolved or active thread removed from group).
    if (!groupMode || groupId === null) {
      if (prev.threadKey === threadKey && prev.groupId !== null) {
        const removeIds = planGroupDissolutionSurfaceIds({
          surfaces: input.rightPanelState.surfaces,
          activeThreadRef: ref,
          sideChatThreadIds,
          previousGroupMemberKeys: prev.memberKeys,
        });
        if (removeIds.length > 0) {
          useRightPanelStore
            .getState()
            .syncGroupWorkspaceSurfaces(ref, { removeSurfaceIds: removeIds });
        }
      } else if (activeThreadShell !== null) {
        // Also strip stale groupPeer surfaces if the group dissolved while viewing another thread.
        const stalePeerIds = input.rightPanelState.surfaces
          .filter((surface) => surface.kind === "thread" && surface.groupPeer === true)
          .map((surface) => surface.id);
        if (stalePeerIds.length > 0) {
          useRightPanelStore
            .getState()
            .syncGroupWorkspaceSurfaces(ref, { removeSurfaceIds: stalePeerIds });
        }
      }
      lastGroupSyncRef.current = {
        threadKey,
        groupId: null,
        hydratedEntryKey: null,
        memberKeys: new Set(),
      };
      return;
    }

    const entryKey = `${groupId}|${threadKey}`;
    const existingLayout = getMultiColumnGroupLayoutSnapshot(groupId);
    const isLiveSameGroup = prev.groupId === groupId && prev.hydratedEntryKey === entryKey;
    const isLiveEntryFromUngrouped = prev.threadKey === threadKey && prev.groupId === null;
    const mirrorLiveTools = isLiveSameGroup;

    const liveToolCardIds = deck.visibleCards
      .filter((card) => card.category !== "group-thread")
      .map((card) => card.id);
    const liveToolSurfaces = input.rightPanelState.surfaces.filter((surface) => {
      if (surface.kind !== "thread") return true;
      if (surface.groupPeer === true) return false;
      const surfaceScopedKey = scopedThreadKey(scopedRefForThreadSurface(surface, environmentId));
      return !groupMemberThreadKeys.has(surfaceScopedKey);
    });
    const liveToolSurfaceIdSet = new Set<string>(liveToolSurfaces.map((surface) => surface.id));
    const liveMinimizedToolSurfaceIds = (input.rightPanelState.minimizedSurfaceIds ?? []).filter(
      (id) => liveToolSurfaceIdSet.has(id),
    );

    const reconciled = reconcileMultiColumnGroupLayout({
      existingLayout,
      activeThreadRef: ref,
      members: groupMembers,
      liveToolCardIds,
      liveToolSurfaces,
      liveMinimizedToolSurfaceIds,
      seedWeightsByLocalId: getMultiColumnWeightsSnapshot(threadKey),
      sidebarExpanded,
      isLiveSameGroup,
      isLiveEntryFromUngrouped,
      mirrorLiveTools,
    });

    if (reconciled.changed) {
      setMultiColumnGroupLayout(groupId, reconciled.layout);
    }

    // Derive desired peer thread surfaces for this route thread.
    const desiredPeerSurfaces = new Map<string, RightPanelSurface>();
    for (const columnKey of reconciled.layout.visibleColumnKeys) {
      const peerRef = parseGroupThreadColumnKey(columnKey);
      if (!peerRef) continue;
      if (peerRef.environmentId === environmentId && peerRef.threadId === threadId) continue;
      const peerSurface = groupPeerThreadSurface(peerRef, environmentId);
      desiredPeerSurfaces.set(peerSurface.id, peerSurface);
    }

    const currentSurfacesById = new Map<string, RightPanelSurface>(
      input.rightPanelState.surfaces.map((surface) => [surface.id, surface]),
    );
    const currentMinimizedSet = new Set<string>(input.rightPanelState.minimizedSurfaceIds ?? []);

    const addSurfaces: RightPanelSurface[] = [];
    const removeSurfaceIds: string[] = [];
    const restoreSurfaceIds: string[] = [];
    const minimizeSurfaceIds: string[] = [];

    for (const [surfaceId, peerSurface] of desiredPeerSurfaces) {
      const existing = currentSurfacesById.get(surfaceId);
      if (!existing || (existing.kind === "thread" && existing.groupPeer !== true)) {
        addSurfaces.push(peerSurface);
      }
      if (currentMinimizedSet.has(surfaceId)) {
        restoreSurfaceIds.push(surfaceId);
      }
    }

    // Remove peer group surfaces that are no longer visible in the reconciled group layout.
    for (const surface of input.rightPanelState.surfaces) {
      if (surface.kind !== "thread") continue;
      const surfaceScopedKey = scopedThreadKey(scopedRefForThreadSurface(surface, environmentId));
      const isPeerSurface =
        surface.groupPeer === true || groupMemberThreadKeys.has(surfaceScopedKey);
      if (isPeerSurface && !desiredPeerSurfaces.has(surface.id)) {
        removeSurfaceIds.push(surface.id);
      }
    }

    // On group entry (or switching between members of the same group), hydrate portable tool surfaces
    // from the persisted group layout so tool cards stay consistent across group members.
    if (!isLiveSameGroup && existingLayout !== null) {
      const savedPortableById = new Map<string, RightPanelSurface>(
        reconciled.layout.toolSurfaces.map((surface) => [surface.id, surface]),
      );
      const savedMinimizedSet = new Set<string>(reconciled.layout.minimizedToolSurfaceIds);

      for (const [surfaceId, toolSurface] of savedPortableById) {
        const existing = currentSurfacesById.get(surfaceId);
        if (!existing || JSON.stringify(existing) !== JSON.stringify(toolSurface)) {
          addSurfaces.push(toolSurface);
        }
        if (savedMinimizedSet.has(surfaceId)) {
          if (!currentMinimizedSet.has(surfaceId)) minimizeSurfaceIds.push(surfaceId);
        } else if (currentMinimizedSet.has(surfaceId)) {
          restoreSurfaceIds.push(surfaceId);
        }
      }

      for (const surface of liveToolSurfaces) {
        if (isPortableGroupToolSurface(surface) && !savedPortableById.has(surface.id)) {
          removeSurfaceIds.push(surface.id);
        }
      }
    }

    const needsOpen =
      !input.rightPanelState.isOpen &&
      (desiredPeerSurfaces.size > 0 ||
        (!isLiveSameGroup &&
          existingLayout !== null &&
          reconciled.layout.toolSurfaces.some(
            (surface) => !reconciled.layout.minimizedToolSurfaceIds.includes(surface.id),
          )));

    if (
      addSurfaces.length > 0 ||
      removeSurfaceIds.length > 0 ||
      restoreSurfaceIds.length > 0 ||
      minimizeSurfaceIds.length > 0 ||
      needsOpen
    ) {
      useRightPanelStore.getState().syncGroupWorkspaceSurfaces(ref, {
        addSurfaces,
        removeSurfaceIds,
        restoreSurfaceIds,
        minimizeSurfaceIds,
        openIfVisibleSurfaces: true,
      });
    }

    lastGroupSyncRef.current = {
      threadKey,
      groupId,
      hydratedEntryKey: entryKey,
      memberKeys: new Set(groupMemberThreadKeys),
    };
  });

  // Group actions & context (subscribes to projects/environments only when groupMode is active).
  const projects = useAtomValue(groupMode ? environmentProjects.projectsAtom : EMPTY_PROJECTS_ATOM);
  const connectedEnvironmentIds = useAtomValue(
    groupMode ? environmentSummaries.connectedEnvironmentIdsAtom : EMPTY_ENV_IDS_ATOM,
  );
  const environmentIdentities = useAtomValue(
    groupMode ? environmentSummaries.identitiesAtom : EMPTY_IDENTITIES_ATOM,
  );
  const uniqueGroupEnvironments = groupMode
    ? [...new Set(groupMembers.map((member) => member.environmentId))].map((environmentId) => ({
        environmentId,
      }))
    : [];
  const operableEnvironments = useEnvironmentsWithScope(
    uniqueGroupEnvironments,
    AuthOrchestrationOperateScope,
  );
  const snoozeClockMs = useSnoozeWakeClock(groupMembers);
  const snoozeNow = new Date(snoozeClockMs).toISOString();

  const {
    settleThread,
    unsettleThread,
    pinThread,
    confirmAndUnpinThread,
    requestThreadGroupUnpinConfirmation,
    snoozeThread,
    unsnoozeThread,
  } = useThreadActions();
  const setThreadGroups = useSetThreadGroups();
  const handleNewThread = useNewThreadHandler();

  const readCurrentGroupLayout = (): MultiColumnGroupLayoutRecord | null => {
    if (!groupMode || groupId === null || input.threadRef === null) return null;
    const existing = getMultiColumnGroupLayoutSnapshot(groupId);
    if (existing) return existing;
    const liveToolCardIds = deck.visibleCards
      .filter((card) => card.category !== "group-thread")
      .map((card) => card.id);
    const reconciled = reconcileMultiColumnGroupLayout({
      existingLayout: null,
      activeThreadRef: input.threadRef,
      members: groupMembers,
      liveToolCardIds,
      sidebarExpanded,
      isLiveSameGroup: false,
      isLiveEntryFromUngrouped: false,
      mirrorLiveTools: false,
    });
    return reconciled.layout;
  };

  const hideColumn = (columnId: string) => {
    if (!groupMode || groupId === null || input.threadRef === null) return;
    const currentLayout = readCurrentGroupLayout();
    if (!currentLayout) return;
    const canonicalKey = localColumnIdToCanonicalKey(
      columnId,
      input.threadRef,
      groupThreadRefByCardId,
    );
    const nextLayout = planHideColumnFromGroupLayout(currentLayout, canonicalKey);
    if (!nextLayout) return;
    clearMaximize();
    setMultiColumnGroupLayout(groupId, nextLayout);
    if (columnId !== MULTI_COLUMN_CHAT_COLUMN_ID) {
      useRightPanelStore.getState().syncGroupWorkspaceSurfaces(input.threadRef, {
        removeSurfaceIds: [columnId],
      });
    }
  };

  const reorderColumns = (sourceColumnId: string, targetColumnId: string) => {
    if (input.threadRef === null) return;
    if (!groupMode || groupId === null) {
      const orderedIds = reorderMultiColumnSurfaces(
        surfaces,
        deck.visibleCards,
        sourceColumnId,
        targetColumnId,
      );
      if (orderedIds) {
        useRightPanelStore.getState().reorderSurfaces(input.threadRef, orderedIds);
      }
      return;
    }

    const currentLayout = readCurrentGroupLayout();
    if (!currentLayout) return;
    const sourceCanonical = localColumnIdToCanonicalKey(
      sourceColumnId,
      input.threadRef,
      groupThreadRefByCardId,
    );
    const targetCanonical = localColumnIdToCanonicalKey(
      targetColumnId,
      input.threadRef,
      groupThreadRefByCardId,
    );
    const nextLayout = planReorderGroupLayoutColumns(
      currentLayout,
      sourceCanonical,
      targetCanonical,
    );
    if (!nextLayout) return;
    setMultiColumnGroupLayout(groupId, nextLayout);

    // Keep rightPanelStore's non-chat surface order aligned with the updated column order.
    const nextLocalOrder = reorderMultiColumnColumnIds(
      resolvedColumns.orderedColumnIds,
      sourceColumnId,
      targetColumnId,
    );
    if (nextLocalOrder) {
      const cardById = new Map<string, MultiColumnCard>(
        deck.visibleCards.map((card) => [card.id, card]),
      );
      const orderedSurfaceIds = nextLocalOrder
        .filter((id) => id !== MULTI_COLUMN_CHAT_COLUMN_ID)
        .flatMap((id) => cardById.get(id)?.surfaceIds ?? []);
      if (orderedSurfaceIds.length > 1) {
        const seen = new Set(orderedSurfaceIds);
        const remainingIds = surfaces
          .filter((surface) => !seen.has(surface.id))
          .map((surface) => surface.id);
        useRightPanelStore
          .getState()
          .reorderSurfaces(input.threadRef, [...orderedSurfaceIds, ...remainingIds]);
      }
    }
  };

  const openGroupThreadByRef = (targetRef: ScopedThreadRef) => {
    if (!groupMode || groupId === null || input.threadRef === null) return;
    clearMaximize();
    const currentLayout = readCurrentGroupLayout();
    if (!currentLayout) return;
    const planned = planOpenGroupThreadInLayout(currentLayout, targetRef);
    if (!planned.alreadyVisible) {
      setMultiColumnGroupLayout(groupId, planned.layout);
    }
    const isMainThread =
      targetRef.environmentId === input.threadRef.environmentId &&
      targetRef.threadId === input.threadRef.threadId;
    if (!isMainThread) {
      const peerSurface = groupPeerThreadSurface(targetRef, input.threadRef.environmentId);
      useRightPanelStore.getState().syncGroupWorkspaceSurfaces(input.threadRef, {
        addSurfaces: [peerSurface],
        restoreSurfaceIds: [peerSurface.id],
        activateSurfaceId: peerSurface.id,
        openIfVisibleSurfaces: true,
      });
    }
  };

  const settleCardThread = (targetRef: ScopedThreadRef) => {
    if (input.threadRef === null) return;
    const hostRef = input.threadRef;
    const currentLayout = readCurrentGroupLayout();
    if (!groupMode || groupId === null || !currentLayout) {
      if (!settleAndAdvance(targetRef)) {
        void settleThread(targetRef);
      }
      return;
    }

    const planned = planSettleGroupThreadInLayout({
      layout: currentLayout,
      settledThreadRef: targetRef,
      members: groupMembers,
      activeThreadRef: hostRef,
    });
    clearMaximize();
    setMultiColumnGroupLayout(groupId, planned.nextLayout);

    const isMainTarget =
      targetRef.environmentId === hostRef.environmentId && targetRef.threadId === hostRef.threadId;
    const removeSurfaceIds = isMainTarget
      ? []
      : [groupPeerThreadSurface(targetRef, hostRef.environmentId).id];
    const addSurfaces: RightPanelSurface[] = [];
    if (
      planned.revealedFallbackRef &&
      !(
        planned.revealedFallbackRef.environmentId === hostRef.environmentId &&
        planned.revealedFallbackRef.threadId === hostRef.threadId
      )
    ) {
      addSurfaces.push(groupPeerThreadSurface(planned.revealedFallbackRef, hostRef.environmentId));
    }
    if (removeSurfaceIds.length > 0 || addSurfaces.length > 0) {
      useRightPanelStore.getState().syncGroupWorkspaceSurfaces(hostRef, {
        addSurfaces,
        removeSurfaceIds,
        openIfVisibleSurfaces: true,
      });
    }

    // When settling the last active thread in the group, delegate to settleAndAdvance on the route
    // thread (or planAdvanceToNextThread when settling the last active peer card) so the whole-group
    // settled flow advances naturally.
    if (planned.isLastActiveThread && isMainTarget) {
      if (settleAndAdvance(targetRef)) return;
    }

    const advanceAfterWholeGroupSettle =
      planned.isLastActiveThread && !isMainTarget ? planAdvanceToNextThread(hostRef) : null;

    void settleThread(targetRef).then((result) => {
      if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
        // Restore prior layout on failure so the thread is not silently hidden.
        setMultiColumnGroupLayout(groupId, currentLayout);
        toastManager.add(
          stackedThreadToast({
            type: "error",
            title: gt`Failed to settle thread`,
            description:
              thrownErrorMessage(squashAtomCommandFailure(result), messages) ??
              gt`An error occurred.`,
          }),
        );
      } else if (result._tag === "Success") {
        advanceAfterWholeGroupSettle?.();
      }
    });
  };

  const reopenCardThread = (targetRef: ScopedThreadRef) => {
    void unsettleThread(targetRef).then((result) => {
      if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
        toastManager.add(
          stackedThreadToast({
            type: "error",
            title: gt`Failed to un-settle thread`,
            description:
              thrownErrorMessage(squashAtomCommandFailure(result), messages) ??
              gt`An error occurred.`,
          }),
        );
      }
    });
  };

  const removeCardThreadFromGroup = (targetRef: ScopedThreadRef) => {
    const member =
      groupMembers.find(
        (candidate) =>
          candidate.environmentId === targetRef.environmentId &&
          candidate.id === targetRef.threadId,
      ) ??
      (activeThreadShell &&
      activeThreadShell.environmentId === targetRef.environmentId &&
      activeThreadShell.id === targetRef.threadId
        ? activeThreadShell
        : null);
    if (!member) return;
    void setThreadGroups(ungrouped([member]));
  };

  // Build Track 2-compatible groupContext when groupMode is active.
  let groupContext: MultiColumnGroupWorkspaceContext | null = null;
  if (groupMode && activeGroup !== null && input.threadRef !== null) {
    const hostRef = input.threadRef;
    const projectByKey = new Map<string, EnvironmentProject>(
      projects.map((project) => [`${project.environmentId}:${project.id}`, project]),
    );
    const environmentLabelById = new Map<EnvironmentId, string>(
      environmentIdentities.map((identity) => [identity.environmentId, identity.label]),
    );

    const canEdit =
      groupMembers.length > 0 &&
      groupMembers.every((member) => operableEnvironments.has(member.environmentId));
    const canSettle =
      groupMembers.length > 0 &&
      groupMembers.every((member) => threadTriagePermitted(member.environmentId));
    const canPin =
      canEdit &&
      groupMembers.every((member) => readEnvironmentServerConfigLoaded(member.environmentId));

    const isSettled =
      groupMembers.length > 0 &&
      groupMembers.every((member) => member.settledOverride === "settled");
    const hasActiveMember = groupMembers.some(
      (member) =>
        member.settledOverride !== "settled" && !effectiveSnoozed(member, { now: snoozeNow }),
    );
    const isSnoozed =
      !isSettled &&
      !hasActiveMember &&
      groupMembers.some(
        (member) =>
          member.settledOverride !== "settled" && effectiveSnoozed(member, { now: snoozeNow }),
      );
    const isPinned = !isSettled && groupMembers.some((member) => member.pinnedAt != null);
    const groupSection = isSettled
      ? ("settled" as const)
      : isPinned
        ? ("pinned" as const)
        : isSnoozed
          ? ("snoozed" as const)
          : ("active" as const);
    const groupActionTargets = resolveMultiColumnGroupActionTargets(
      { section: groupSection, members: groupMembers },
      snoozeNow,
    );

    const checkoutTargets = buildMultiColumnGroupCheckoutTargets({
      members: groupMembers,
      activeThreadRef: hostRef,
      projectByKey,
      terminalHidden: isHidden("terminal"),
      canOperateTerminal: (envId) => readEnvironmentScope(envId, AuthTerminalOperateScope),
      isCheckoutGitRepo: recallCheckoutIsRepo,
    });

    const defaultAddFilesForThread = (targetRef: ScopedThreadRef) => {
      clearMaximize();
      useRightPanelStore.getState().open(hostRef, "files", targetRef);
    };
    const defaultAddDiffForThread = (targetRef: ScopedThreadRef) => {
      clearMaximize();
      useRightPanelStore.getState().open(hostRef, "diff", targetRef);
    };
    const defaultAddTerminalForThread = (targetRef: ScopedThreadRef) => {
      clearMaximize();
      input.onAddTerminalForThread?.(targetRef);
    };

    groupContext = {
      group: activeGroup,
      members: groupMembers,
      visibleThreadKeys: resolvedColumns.visibleThreadKeys,
      activeThreadRef: hostRef,
      canEdit,
      canPin,
      canSettle,
      isPinned,
      isSettled,
      isSnoozed,
      timestampFormat,
      snoozeNow,
      checkoutTargets,
      newThreadDestinations: () =>
        threadGroupDestinations({
          members: groupMembers,
          projectLabel: (projectRef) => {
            const key = `${projectRef.environmentId}:${projectRef.projectId}`;
            const project = projectByKey.get(key);
            return project &&
              project.archivedAt == null &&
              connectedEnvironmentIds.includes(projectRef.environmentId) &&
              readEnvironmentThreadGroupsEnabled(projectRef.environmentId) &&
              readEnvironmentScope(projectRef.environmentId, AuthOrchestrationOperateScope)
              ? project.title
              : null;
          },
          environmentLabel: (envId) => environmentLabelById.get(envId) ?? null,
        }),
      onNewThread: (projectRef: ScopedProjectRef) => {
        void handleNewThread(projectRef, { group: activeGroup });
      },
      onPinGroup: () => {
        if (!canPin) return;
        if (isPinned) {
          const confirmation = requestThreadGroupUnpinConfirmation(activeGroup.name);
          for (const member of groupActionTargets.unpin) {
            void confirmAndUnpinThread(
              scopeThreadRef(member.environmentId, member.id),
              confirmation,
            );
          }
        } else {
          for (const member of [...groupActionTargets.pin].toReversed()) {
            void pinThread(scopeThreadRef(member.environmentId, member.id));
          }
        }
      },
      onSettleGroup: () => {
        if (!canSettle) return;
        if (isSettled) {
          for (const member of groupActionTargets.reopen) {
            reopenCardThread(scopeThreadRef(member.environmentId, member.id));
          }
        } else {
          for (const member of groupActionTargets.settle) {
            const ref = scopeThreadRef(member.environmentId, member.id);
            if (ref.environmentId === hostRef.environmentId && ref.threadId === hostRef.threadId) {
              if (!settleAndAdvance(ref)) void settleThread(ref);
            } else {
              void settleThread(ref);
            }
          }
        }
      },
      onSnoozeGroup: (choice: SnoozeChoice) => {
        if (!canSettle) return;
        for (const member of groupActionTargets.snooze) {
          void snoozeThread(
            scopeThreadRef(member.environmentId, member.id),
            choice.snoozedUntil,
            choice.snoozeNote,
          );
        }
      },
      onWakeGroup: () => {
        if (!canSettle) return;
        for (const member of groupActionTargets.wake) {
          void unsnoozeThread(scopeThreadRef(member.environmentId, member.id));
        }
      },
      onEditGroup: (action: "rename" | "dissolve") => {
        if (!canEdit) return;
        openThreadGroupDialog({
          kind: action,
          group: activeGroup,
          threads: groupMembers,
        });
      },
      onOpenGroupThread: (thread: EnvironmentThreadShell) => {
        openGroupThreadByRef(scopeThreadRef(thread.environmentId, thread.id));
      },
      onSettleGroupThread: (thread: EnvironmentThreadShell) => {
        settleCardThread(scopeThreadRef(thread.environmentId, thread.id));
      },
      onReopenGroupThread: (thread: EnvironmentThreadShell) => {
        reopenCardThread(scopeThreadRef(thread.environmentId, thread.id));
      },
      onAddFilesForThread: (targetRef: ScopedThreadRef) => {
        clearMaximize();
        if (input.onAddFilesForThread) {
          input.onAddFilesForThread(targetRef);
        } else {
          defaultAddFilesForThread(targetRef);
        }
      },
      onAddDiffForThread: (targetRef: ScopedThreadRef) => {
        clearMaximize();
        if (input.onAddDiffForThread) {
          input.onAddDiffForThread(targetRef);
        } else {
          defaultAddDiffForThread(targetRef);
        }
      },
      onAddTerminalForThread: (targetRef: ScopedThreadRef) => {
        clearMaximize();
        defaultAddTerminalForThread(targetRef);
      },
    };
  }

  return {
    selected,
    cardsActive,
    compactSheet: selected && input.compactSheet,
    shelfActive: cardsActive && deck.shelfActive,
    groupMode,
    groupId,
    groupLayout: storedGroupLayout,
    groupContext,
    threadRef: input.threadRef,
    surfaces,
    previewSessions: mergedPreviewSessions,
    deck,
    orderedColumnIds: resolvedColumns.orderedColumnIds,
    renderedColumnIds: resolvedColumns.renderedColumnIds,
    mainChatVisible: resolvedColumns.mainChatVisible,
    mainChatHidden:
      cardsActive &&
      (!resolvedColumns.mainChatVisible ||
        (resolvedColumns.effectiveMaximizedColumnId !== null &&
          resolvedColumns.effectiveMaximizedColumnId !== MULTI_COLUMN_CHAT_COLUMN_ID)),
    maximizedColumnId: resolvedColumns.effectiveMaximizedColumnId,
    mainThreadSettled: activeThreadShell?.settledOverride === "settled",
    groupThreadRefByCardId,
    toggleMaximizeColumn,
    clearMaximize,
    hideColumn,
    reorderColumns,
    settleCardThread,
    reopenCardThread,
    removeCardThreadFromGroup,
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
        previewSessions={props.workspace.previewSessions}
        keybindings={props.keybindings}
        getShortcutContext={props.getShortcutContext}
        groupContext={props.workspace.groupContext ?? undefined}
        onRestoreCard={(card) =>
          restoreMultiColumnCard(threadRef, deck, card, true, props.workspace.clearMaximize)
        }
        onFocusCard={(card) => focusMultiColumnCard(threadRef, card, props.workspace.clearMaximize)}
      />
    </div>
  );
}

function MultiColumnWorkspaceShelfSlot(props: {
  readonly threadRef: ScopedThreadRef;
  readonly mainThreadTitle: string;
  readonly groupContext?: MultiColumnGroupWorkspaceContext | undefined;
  readonly surfaces: ReadonlyArray<RightPanelSurface>;
  readonly deck: MultiColumnDeck;
  readonly previewSessions: Readonly<Record<string, PreviewSessionSnapshot>>;
  readonly desktopByTabId: Readonly<Record<string, DesktopPreviewOverlay>>;
  readonly terminalLabelsById: ReadonlyMap<string, string>;
  readonly onClearMaximize: () => void;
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
      groupContext={props.groupContext}
      previewSessions={props.previewSessions}
      desktopByTabId={props.desktopByTabId}
      terminalLabelsById={props.terminalLabelsById}
      artifactThumbnailByArtifactId={artifactThumbnailByArtifactId}
      onRestoreCard={(card) =>
        restoreMultiColumnCard(props.threadRef, props.deck, card, true, props.onClearMaximize)
      }
      onCloseCard={handleCloseCard}
      className={props.className}
    />
  );
}

function MultiColumnWorkspaceDeckSlot(props: {
  readonly workspace: MultiColumnWorkspaceState;
  readonly threadRef: ScopedThreadRef;
  readonly surfaces: ReadonlyArray<RightPanelSurface>;
  readonly activeSurfaceId: string | null;
  readonly focusedColumnId: string;
  readonly onFocusColumn: (columnId: string) => void;
  readonly deck: MultiColumnDeck;
  readonly compactSheet: boolean;
  readonly sheetOpen: boolean;
  readonly externalDndContext: boolean;
  readonly visualOrderById: ReadonlyMap<string, number>;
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
  readonly warmAppEntries?: ReadonlyArray<WarmPanelAppEntry> | undefined;
  readonly renderCardSurface: (input: {
    readonly surface: RightPanelSurface;
    readonly active: boolean;
    readonly hidden: boolean;
    readonly parked?: boolean | undefined;
    readonly threadRef?: ScopedThreadRef | undefined;
    readonly layoutVersion: string;
  }) => ReactNode;
}) {
  const mountedIds = new Set(props.deck.mountedCards.map((entry) => entry.card.id));
  const parkedAppCards = (props.warmAppEntries ?? [])
    .filter((entry) => !entry.active && !mountedIds.has(entry.surface.id))
    .map((entry) => ({
      card: {
        id: entry.surface.id,
        category: "app" as const,
        surface: entry.surface,
        surfaces: [entry.surface],
        surfaceIds: [entry.surface.id],
        container: false,
      },
      hidden: true,
      parked: true,
      threadRef: entry.threadRef,
    }));
  const effectiveMountedCards =
    parkedAppCards.length > 0
      ? [...props.deck.mountedCards, ...parkedAppCards]
      : props.deck.mountedCards;

  if (effectiveMountedCards.length === 0 && !(props.compactSheet && props.sheetOpen)) return null;

  const activeCardId =
    props.deck.visibleCards.find(
      (card) => props.activeSurfaceId !== null && card.surfaceIds.includes(props.activeSurfaceId),
    )?.id ??
    props.deck.visibleCards.at(-1)?.id ??
    null;

  const handleCloseCard = (card: MultiColumnCard) => {
    if (props.workspace.groupMode && props.workspace.orderedColumnIds.length <= 1) return;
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
        groupContext: props.workspace.groupContext ?? undefined,
        enforceQuotas: false,
        onRestoreCard: (card) => restoreMultiColumnCard(props.threadRef, props.deck, card, false),
        onFocusCard: (card) => focusMultiColumnCard(props.threadRef, card),
      }
    : undefined;

  const peerRefOfCard = (card: MultiColumnCard): ScopedThreadRef | null => {
    if (card.surface.kind !== "thread") return null;
    return (
      props.workspace.groupThreadRefByCardId.get(card.id) ??
      scopedRefForThreadSurface(card.surface, props.threadRef.environmentId)
    );
  };

  return (
    <MultiColumnCardDeck
      threadRef={props.threadRef}
      surfaces={props.surfaces}
      allCards={props.deck.allCards}
      visibleCards={props.deck.visibleCards}
      mountedCards={effectiveMountedCards}
      activeCardId={activeCardId}
      focusedColumnId={props.focusedColumnId}
      shelfActive={props.deck.shelfActive}
      compactSheet={props.compactSheet}
      sheetOpen={props.sheetOpen}
      externalDndContext={props.externalDndContext}
      visualOrderById={props.visualOrderById}
      totalVisibleColumns={props.workspace.orderedColumnIds.length}
      groupMode={props.workspace.groupMode}
      maximizedColumnId={props.workspace.maximizedColumnId}
      canSettleGroupThread={props.workspace.groupContext?.canSettle ?? true}
      canEditGroupThread={props.workspace.groupContext?.canEdit ?? true}
      layoutRevision={props.layoutRevision}
      previewServerEpoch={props.previewServerEpoch ?? null}
      previewSessions={props.previewSessions}
      desktopByTabId={props.desktopByTabId}
      terminalLabelsById={props.terminalLabelsById}
      addMenuProps={sheetAddMenuProps}
      onCloseSheet={props.onCloseSheet}
      onFocusCard={(card) => {
        props.onFocusColumn(card.id);
        focusMultiColumnCard(props.threadRef, card);
      }}
      onSelectContainerSurface={(_card, surface) => {
        useRightPanelStore.getState().activateSurface(props.threadRef, surface.id);
        if (surface.kind === "preview" && surface.resourceId) {
          setActivePreviewTab(surface.targetThreadRef ?? props.threadRef, surface.resourceId);
        }
      }}
      onCloseSingleSurface={props.onCloseSurface}
      onMinimizeCard={(card) => {
        if (props.workspace.groupMode && props.workspace.orderedColumnIds.length <= 1) return;
        useRightPanelStore.getState().minimizeSurfaces(props.threadRef, card.surfaceIds);
      }}
      onCloseCard={handleCloseCard}
      onToggleMaximizeCard={props.workspace.toggleMaximizeColumn}
      onHideGroupThreadCard={(card) => props.workspace.hideColumn(card.id)}
      onSettleGroupThreadCard={(card) => {
        const peerRef = peerRefOfCard(card);
        if (peerRef) props.workspace.settleCardThread(peerRef);
      }}
      onReopenGroupThreadCard={(card) => {
        const peerRef = peerRefOfCard(card);
        if (peerRef) props.workspace.reopenCardThread(peerRef);
      }}
      onRemoveGroupThreadFromGroup={(card) => {
        const peerRef = peerRefOfCard(card);
        if (peerRef) props.workspace.removeCardThreadFromGroup(peerRef);
      }}
      onReorderSurfaces={props.onReorderSurfaces}
      renderSurface={({ card, active, hidden, parked, threadRef: cardThreadRef, layoutVersion }) =>
        props.renderCardSurface({
          surface: card.surface,
          active,
          hidden,
          parked,
          threadRef: cardThreadRef,
          layoutVersion,
        })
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
  desktopByTabId,
  terminalLabelsById,
  keybindings,
  getShortcutContext,
  addActions,
  onCloseSheet,
  onCloseSurface,
  onCloseSelectedSurfaces,
  onReorderSurfaces,
  warmAppEntries,
  renderCardSurface,
  children,
}: MultiColumnWorkspaceShellProps) {
  const threadRef = workspace.threadRef;
  const threadKey = threadRef ? scopedThreadKey(threadRef) : null;
  const [layoutRevision, setLayoutRevision] = useState(0);
  const [focusedColumnId, setFocusedColumnId] = useState<string>(MULTI_COLUMN_CHAT_COLUMN_ID);
  const perThreadWeightsById = useSyncExternalStore(
    subscribeMultiColumnWeights,
    () => getMultiColumnWeightsSnapshot(threadKey),
    () => getMultiColumnWeightsSnapshot(null),
  );
  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 6 },
    }),
  );

  const renderedColumnIds = workspace.renderedColumnIds;
  const orderedColumnIds = workspace.orderedColumnIds;
  const isMaximized = workspace.maximizedColumnId !== null;
  const effectiveFocusedColumnId =
    renderedColumnIds.length <= 1
      ? (renderedColumnIds[0] ?? MULTI_COLUMN_CHAT_COLUMN_ID)
      : renderedColumnIds.includes(focusedColumnId)
        ? focusedColumnId
        : renderedColumnIds.includes(MULTI_COLUMN_CHAT_COLUMN_ID)
          ? MULTI_COLUMN_CHAT_COLUMN_ID
          : (renderedColumnIds[0] ?? MULTI_COLUMN_CHAT_COLUMN_ID);

  // Map persisted group canonical weights into current local column IDs during group mode,
  // or fall back to per-thread weights in standard multi-column mode.
  const weightsById: Readonly<Record<string, number>> =
    workspace.groupMode && workspace.groupLayout !== null && threadRef !== null
      ? remapMultiColumnWeights(workspace.groupLayout.weightsByColumnKey, (canonicalKey) =>
          canonicalKeyToLocalColumnId(canonicalKey, threadRef),
        )
      : perThreadWeightsById;

  const retainColumnIds = [
    MULTI_COLUMN_CHAT_COLUMN_ID,
    ...workspace.deck.allCards.map((card) => card.id),
  ];
  const fractions = isMaximized ? [1] : resolveMultiColumnFractions(renderedColumnIds, weightsById);
  const minimizedCardIds = workspace.deck.minimizedCards.map((card) => card.id);
  const hasVisiblePreviewCard = workspace.deck.visibleCards.some(
    (card) => card.surface.kind === "preview" && card.surface.resourceId !== undefined,
  );

  const visualOrderById = new Map<string, number>(
    renderedColumnIds.map((id, index) => [id, index]),
  );
  const mainChatVisualOrder = visualOrderById.get(MULTI_COLUMN_CHAT_COLUMN_ID);
  const mainChatGridColumn =
    mainChatVisualOrder !== undefined ? multiColumnCardGridColumn(mainChatVisualOrder) : undefined;
  const mainChatHiddenByMaximize =
    isMaximized && workspace.maximizedColumnId !== MULTI_COLUMN_CHAT_COLUMN_ID;
  const mainChatEffectivelyHidden =
    workspace.cardsActive && (!workspace.mainChatVisible || mainChatHiddenByMaximize);

  const { shellRef, ghostHostRef } = useMultiColumnTransition({
    threadKey,
    cardsActive: workspace.selected && workspace.cardsActive,
    shelfActive: workspace.selected && workspace.shelfActive,
    columnIds: renderedColumnIds,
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
    mainChatGridColumn,
  );
  const handleReorderSurfaces =
    onReorderSurfaces ??
    ((orderedIds: readonly string[]) => {
      if (threadRef) useRightPanelStore.getState().reorderSurfaces(threadRef, orderedIds);
    });

  const handleUnifiedDragEnd = (event: DragEndEvent) => {
    const overId = event.over?.id;
    if (typeof overId !== "string" || typeof event.active.id !== "string") return;
    if (workspace.groupMode) {
      workspace.reorderColumns(event.active.id, overId);
      return;
    }
    const orderedIds = reorderMultiColumnSurfaces(
      workspace.surfaces,
      workspace.deck.visibleCards,
      event.active.id,
      overId,
    );
    if (orderedIds) handleReorderSurfaces(orderedIds);
  };

  const commitColumnWeights = (nextWeights: Readonly<Record<string, number>>) => {
    if (workspace.groupMode && workspace.groupId !== null && threadRef !== null) {
      const canonicalWeights = remapMultiColumnWeights(nextWeights, (localId) =>
        localColumnIdToCanonicalKey(localId, threadRef, workspace.groupThreadRefByCardId),
      );
      updateMultiColumnGroupWeights(workspace.groupId, canonicalWeights);
      return;
    }
    if (threadKey !== null) {
      setMultiColumnWeights(threadKey, nextWeights, retainColumnIds);
    }
  };

  const resetColumnWeights = () => {
    if (workspace.groupMode && workspace.groupId !== null && threadRef !== null) {
      const canonicalKeys = renderedColumnIds.map((localId) =>
        localColumnIdToCanonicalKey(localId, threadRef, workspace.groupThreadRefByCardId),
      );
      resetMultiColumnGroupWeights(workspace.groupId, canonicalKeys);
      return;
    }
    if (threadKey !== null) {
      resetMultiColumnWeights(threadKey, renderedColumnIds);
    }
  };

  const chatColumnContextValue: MultiColumnChatColumnContextValue = {
    cardsActive: workspace.cardsActive,
    shelfActive: workspace.shelfActive,
    groupMode: workspace.groupMode,
    draggable: workspace.groupMode && !isMaximized,
    visible: workspace.mainChatVisible,
    hiddenByMaximize: mainChatHiddenByMaximize,
    isMaximized: workspace.maximizedColumnId === MULTI_COLUMN_CHAT_COLUMN_ID,
    isFocused: effectiveFocusedColumnId === MULTI_COLUMN_CHAT_COLUMN_ID,
    visualOrder: mainChatVisualOrder,
    gridColumn: mainChatGridColumn,
    totalVisibleColumns: orderedColumnIds.length,
    mainThreadTitle,
    isSettled: workspace.mainThreadSettled,
    canSettle: workspace.groupContext?.canSettle ?? true,
    canEditGroup: workspace.groupContext?.canEdit ?? true,
    onFocus: () => setFocusedColumnId(MULTI_COLUMN_CHAT_COLUMN_ID),
    onToggleMaximize: () => workspace.toggleMaximizeColumn(MULTI_COLUMN_CHAT_COLUMN_ID),
    onHide: () => workspace.hideColumn(MULTI_COLUMN_CHAT_COLUMN_ID),
    onSettle: () => {
      if (threadRef) workspace.settleCardThread(threadRef);
    },
    onReopen: () => {
      if (threadRef) workspace.reopenCardThread(threadRef);
    },
    onRemoveFromGroup: () => {
      if (threadRef) workspace.removeCardThreadFromGroup(threadRef);
    },
  };

  const sortableItems = !workspace.cardsActive
    ? []
    : workspace.groupMode
      ? [...renderedColumnIds]
      : workspace.deck.visibleCards.map((card) => card.id);

  const stageContent = (
    <>
      <MultiColumnChatColumnContext value={chatColumnContextValue}>
        {children}
      </MultiColumnChatColumnContext>

      {threadRef ? (
        <MultiColumnWorkspaceDeckSlot
          workspace={workspace}
          threadRef={threadRef}
          surfaces={workspace.surfaces}
          activeSurfaceId={activeSurfaceId}
          focusedColumnId={effectiveFocusedColumnId}
          onFocusColumn={setFocusedColumnId}
          deck={workspace.deck}
          compactSheet={workspace.compactSheet}
          sheetOpen={rightPanelOpen}
          externalDndContext={true}
          visualOrderById={visualOrderById}
          layoutRevision={layoutRevision}
          previewServerEpoch={previewServerEpoch}
          previewSessions={workspace.previewSessions}
          desktopByTabId={desktopByTabId}
          terminalLabelsById={terminalLabelsById}
          keybindings={keybindings}
          getShortcutContext={getShortcutContext}
          addActions={addActions}
          onCloseSheet={onCloseSheet}
          onCloseSurface={onCloseSurface}
          onCloseSelectedSurfaces={onCloseSelectedSurfaces}
          onReorderSurfaces={handleReorderSurfaces}
          warmAppEntries={warmAppEntries}
          renderCardSurface={renderCardSurface}
        />
      ) : null}
    </>
  );

  return (
    <div
      ref={attachShellRef}
      data-multi-column-canvas={workspace.cardsActive ? "true" : undefined}
      data-multi-column-group={workspace.groupMode ? (workspace.groupId ?? "true") : undefined}
      data-multi-column-chat-hidden={mainChatEffectivelyHidden ? "true" : undefined}
      data-multi-column-maximized={workspace.maximizedColumnId ?? undefined}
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
          groupContext={workspace.groupContext ?? undefined}
          surfaces={workspace.surfaces}
          deck={workspace.deck}
          previewSessions={workspace.previewSessions}
          desktopByTabId={desktopByTabId}
          terminalLabelsById={terminalLabelsById}
          onClearMaximize={workspace.clearMaximize}
          onCloseSurface={onCloseSurface}
          onCloseSelectedSurfaces={onCloseSelectedSurfaces}
          className="col-span-full row-start-1 -mr-1 [[data-sidebar-state=collapsed]:not([data-sidebar-drag-state=expanded])_&]:-ml-1 [[data-sidebar-drag-state=collapsed]_&]:-ml-1"
        />
      ) : null}

      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        modifiers={DRAG_MODIFIERS}
        onDragEnd={handleUnifiedDragEnd}
      >
        <SortableContext items={sortableItems} strategy={horizontalListSortingStrategy}>
          {stageContent}
        </SortableContext>
      </DndContext>

      {workspace.shelfActive &&
      (threadKey !== null || workspace.groupId !== null) &&
      !isMaximized &&
      renderedColumnIds.length > 1
        ? renderedColumnIds
            .slice(0, -1)
            .map((leftId, gapIndex) => (
              <MultiColumnResizeHandle
                key={`resize-${leftId}-${renderedColumnIds[gapIndex + 1]}`}
                gapIndex={gapIndex}
                columnIds={renderedColumnIds}
                fractions={fractions}
                onCommitWeights={commitColumnWeights}
                onResetWeights={resetColumnWeights}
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
