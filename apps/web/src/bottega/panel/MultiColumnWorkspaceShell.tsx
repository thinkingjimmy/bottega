/**
 * [INPUT]: Thread panel state, group columns, shelf motion, sidebar drops, saved tool positions, responsive layout, preview metadata, launcher actions and conversation children.
 * [OUTPUT]: Multi-column layout with live drop positions, focus, shelf and maximize actions for conversations and tools.
 * [POS]: Single Bottega workspace shell entry point called by inherited ChatView.tsx when Labs Workspace layout is set to Multi-column.
 * [PROTOCOL]: Update this header when making changes.
 */

import { DndContext, useDraggable, type DraggableAttributes } from "@dnd-kit/core";
import { useCombinedRefs } from "@dnd-kit/utilities";
import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ResolvedKeybindingsConfig } from "@t3tools/contracts/keybindings";
import type { PreviewSessionSnapshot } from "@t3tools/contracts/preview";
import { resolveDesktopWorkspaceLayout } from "@t3tools/contracts/settings";
import * as Atom from "effect/reactivity/Atom";
import * as Schema from "effect/Schema";
import { T, useGT } from "gt-react";
import { GripVerticalIcon, PanelRightOpenIcon } from "lucide-react";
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
import { dockFloatingPreviewInPanel } from "~/components/preview/agentOpenedPreviews";
import { Button } from "~/components/ui/button";
import { useLocalStorage } from "~/hooks/useLocalStorage";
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
import { type WarmPanelAppEntry } from "../apps/appPanelKeepAlive.logic";
import { MultiColumnThreadActions } from "./MultiColumnThreadHeader";
import { useColumnDrag } from "./ThreadGroupDrag";
import type { useGroupWorkspaceActions } from "./useGroupWorkspaceActions";
import { type ColumnSlot, ReservedColumn, useColumnDropLayout } from "./ThreadGroupDragPreview";
import { MultiColumnCardDeck } from "./MultiColumnCardDeck";
import { SHELF_FLIGHT_CLASS } from "./multiColumnShelfMotion";
import { useMultiColumnContainerSelection } from "./multiColumnContainerSelection";
import {
  canRevealMultiColumnCard,
  deriveMultiColumnDeck,
  EMPTY_MULTI_COLUMN_DECK,
  reorderMultiColumnColumnIds,
  surfaceIdsInColumnOrder,
  type MultiColumnCard,
  type MultiColumnDeck,
} from "./multiColumnDeck.logic";

import { GroupMemberContext, type GroupMember } from "./GroupMemberContext";
import {
  groupToolColumnKey,
  focusedGroupColumn,
  type MultiColumnGroupWorkspaceContext,
} from "./multiColumnGroupWorkspace.logic";
import { MULTI_COLUMN_TOP_SHELF_HEIGHT } from "./multiColumnMotion.logic";
import { MultiColumnResizeHandle } from "./MultiColumnResizeHandle";
import {
  buildMultiColumnGridTemplateColumns,
  getMultiColumnWeightsSnapshot,
  MULTI_COLUMN_CHAT_COLUMN_ID,
  multiColumnCardGridColumn,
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
  /** True whenever Labs Multi-column is selected on a desktop/web conversation (both wide cards and narrow sheet). */
  readonly selected: boolean;
  /** True only when the equal-width card layout is actively rendered (wide viewport, not narrow sheet). */
  readonly cardsActive: boolean;
  /** True when the viewport is at or below the narrow sheet breakpoint while Multi-column is selected. */
  readonly compactSheet: boolean;
  /** True when the full-width Multi-column top shelf is shown above the card grid. */
  readonly shelfActive: boolean;
  /** True when Multi-column cards are active on a thread belonging to a group while threadGroupsEnabled is on. */
  readonly groupMode: boolean;
  readonly member: GroupMember | null;
  readonly ownsControls: boolean;
  readonly columnId: string;
  /** Group context for TopShelf group pill/status chips and + Add group menus. */
  readonly groupContext: MultiColumnGroupWorkspaceContext | null;
  readonly threadRef: ScopedThreadRef | null;
  readonly surfaces: ReadonlyArray<RightPanelSurface>;
  readonly previewSessions: Readonly<Record<string, PreviewSessionSnapshot>>;
  readonly deck: MultiColumnDeck;
  /** Logical ordered visible column IDs, shared by every member of a group. */
  readonly orderedColumnIds: readonly string[];
  readonly saveChatPosition: (order: readonly string[]) => void;
  /** Currently rendered column IDs (1 item when a card is maximized, otherwise `orderedColumnIds`). */
  readonly renderedColumnIds: readonly string[];
  readonly chatVisible: boolean;
  /** True when the conversation column is hidden (group-hidden or obscured by another maximized card). */
  readonly chatHidden: boolean;
  readonly maximizedColumnId: string | null;

  readonly toggleMaximizeColumn: (columnId: string) => void;
  readonly clearMaximize: () => void;
}

export interface MultiColumnWorkspaceShellProps {
  readonly workspace: MultiColumnWorkspaceState;
  readonly containerRef?: ((node: HTMLDivElement | null) => void) | undefined;
  readonly threadTitle: string;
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
 * Frames ChatView's conversation column as a first-class workspace card on the sidebar canvas
 * whenever Labs Multi-column cards are active (both idle single-column and multi-column) so adding,
 * reordering, hiding, or maximizing cards smoothly updates the same mounted card element without re-wrapping.
 */
export const MULTI_COLUMN_CHAT_COLUMN_CLASS =
  "[[data-multi-column-canvas=true]>&]:row-start-2 [[data-multi-column-canvas=true]>&]:[grid-column:var(--multi-column-chat-col,2)] [[data-multi-column-chat-hidden=true]>&]:hidden [[data-multi-column-canvas=true]>&]:overflow-hidden [[data-multi-column-canvas=true]>&]:rounded-xl [[data-multi-column-canvas=true]>&]:border [[data-multi-column-canvas=true]>&]:border-border/80 [[data-multi-column-canvas=true]>&[data-multi-column-focused=true]]:border-border [[data-multi-column-canvas=true]>&[data-multi-column-focused=true]]:shadow-sm/10 [[data-multi-column-canvas=true]>&]:bg-background [[data-multi-column-canvas=true]>&]:surface-grain [[data-multi-column-canvas=true]>&]:shadow-sm/5 [[data-multi-column-canvas=true]>&]:transition-[border-color,box-shadow] [[data-multi-column-canvas=true]>&]:duration-150 [[data-multi-column-canvas=true]>&[data-multi-column-focused=false]_[data-chat-header]_h2]:text-muted-foreground [[data-multi-column-canvas=true]>&[data-multi-column-focused=false]_[data-chat-header]_h2]:font-normal [[data-multi-column-canvas=true]>&_[data-chat-header]_h2]:transition-colors [[data-multi-column-canvas=true]>&_[data-chat-header]_h2]:duration-150";

/**
 * Switches ChatView's header into a compact card header while the Multi-column top shelf owns the
 * window titlebar, keeping the thread details toggle and card window actions aligned inside the card header.
 */
export const MULTI_COLUMN_CHAT_HEADER_CLASS =
  "[[data-multi-column-workspace=active]_&]:h-10! [[data-multi-column-workspace=active]_&]:min-h-10! [[data-multi-column-workspace=active]_&]:gap-1.5 [[data-multi-column-workspace=active]_&]:pl-2.5! [[data-multi-column-workspace=active]_&]:pr-2.5! [[data-multi-column-workspace=active]_&]:[-webkit-app-region:no-drag]";

const BeforeChatSchema = Schema.Array(Schema.String);

const EMPTY_SIDE_CHATS: ReadonlyArray<EnvironmentThreadShell> = [];
const EMPTY_SIDE_CHATS_ATOM = Atom.make(EMPTY_SIDE_CHATS);
const EMPTY_SURFACES: ReadonlyArray<RightPanelSurface> = [];

interface MultiColumnChatColumnContextValue {
  readonly containerRef?: ((node: HTMLDivElement | null) => void) | undefined;
  readonly columnId: string;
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
  readonly threadTitle: string;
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

type DragListeners = ReturnType<typeof useDraggable>["listeners"];

interface ChatDragHandleBinding {
  readonly attributes: DraggableAttributes;
  readonly listeners: DragListeners;
}

const MultiColumnChatDragHandleContext = createContext<ChatDragHandleBinding | null>(null);

const ignoreColumnRef = () => {};

function MultiColumnDraggableChatColumn({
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
  const { attributes, listeners, setNodeRef } = useDraggable({
    id: chatColumn.columnId,
    disabled:
      !chatColumn.cardsActive ||
      !chatColumn.draggable ||
      effectivelyHidden ||
      chatColumn.isMaximized,
  });

  const columnRef = useCombinedRefs<HTMLDivElement | null>(
    setNodeRef,
    chatColumn.containerRef ?? ignoreColumnRef,
  );
  const mergedStyle: CSSProperties | undefined =
    chatColumn.cardsActive && !effectivelyHidden
      ? {
          ...style,
          order: chatColumn.visualOrder,
          gridRow: 2,
          gridColumn: chatColumn.gridColumn,
        }
      : style;

  return (
    <MultiColumnChatDragHandleContext value={{ attributes, listeners }}>
      <div
        {...rest}
        ref={columnRef}
        data-testid={chatColumn.groupMode ? chatColumn.columnId : undefined}
        data-multi-column-card={
          chatColumn.groupMode && !effectivelyHidden ? chatColumn.columnId : undefined
        }
        data-multi-column-card-category={chatColumn.groupMode ? "group-thread" : undefined}
        data-shelf-column={chatColumn.groupMode ? chatColumn.columnId : undefined}
        inert={effectivelyHidden || rest.inert}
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
            ? chatColumn.columnId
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
          chatColumn.groupMode && SHELF_FLIGHT_CLASS,
          effectivelyHidden && "hidden",
        )}
        style={mergedStyle}
      >
        {children}
      </div>
    </MultiColumnChatDragHandleContext>
  );
}

/**
 * Drop-in wrapper for ChatView's `[data-chat-column]` element that makes the conversation
 * a draggable, hideable, maximizable card when Labs Multi-column is selected while keeping
 * one stable tree across wide cards and narrow sheet breakpoints.
 */
export function MultiColumnChatColumn(props: ComponentPropsWithoutRef<"div">) {
  const chatColumn = use(MultiColumnChatColumnContext);
  if (!chatColumn) {
    return <div {...props} />;
  }
  return <MultiColumnDraggableChatColumn {...props} chatColumn={chatColumn} />;
}

/**
 * Renders the conversation card's drag handle inside `<header data-chat-header>` during group
 * multi-column mode so the conversation column can be reordered alongside tools.
 */
export function MultiColumnChatHeaderLeading() {
  const gt = useGT();
  const chatColumn = use(MultiColumnChatColumnContext);
  const dragBinding = use(MultiColumnChatDragHandleContext);
  if (!chatColumn?.cardsActive || !chatColumn.groupMode || !chatColumn.draggable) return null;
  return (
    <button
      type="button"
      {...dragBinding?.attributes}
      {...dragBinding?.listeners}
      disabled={chatColumn.isMaximized}
      data-multi-column-drag-handle={chatColumn.columnId}
      aria-label={gt`Drag to reorder ${{ title: chatColumn.threadTitle }}`}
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

export function MultiColumnChatHeaderTrailing(props: { readonly children?: ReactNode }) {
  const column = use(MultiColumnChatColumnContext);
  if (!column?.cardsActive || !column.shelfActive) return <>{props.children}</>;

  return (
    <MultiColumnThreadActions
      columnId={column.columnId}
      title={column.threadTitle}
      totalVisibleColumns={column.totalVisibleColumns}
      isFocused={column.isFocused}
      isMaximized={column.isMaximized}
      onToggleMaximize={column.onToggleMaximize}
      group={column.groupMode ? column : null}
    >
      {props.children}
    </MultiColumnThreadActions>
  );
}

/**
 * Drop-in wrapper for ChatView's `<header data-chat-header>` that lets double-clicking the header
 * background toggle single-card Maximize/Restore while Multi-column cards have >= 2 visible columns.
 */
export function MultiColumnChatHeader({
  onDoubleClick,
  ...props
}: ComponentPropsWithRef<"header">) {
  const handleMaximizeDoubleClick = useMultiColumnChatHeaderDoubleClick();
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

function useMultiColumnChatHeaderDoubleClick():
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
      gridTemplateColumns: buildMultiColumnGridTemplateColumns(shelfActive ? fractions : [1]),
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
  const threadRef = input.threadRef;
  if (!input.enabled || threadRef === null) {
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
    columnIdForCard: input.groupMode ? (id) => groupToolColumnKey(threadRef, id) : undefined,
    previewSessions: input.previewSessions,
    sideChatThreadIds: input.sideChatThreadIds,
  });
}

export function visibleToolSurfaces(
  ref: ScopedThreadRef,
  surfaces: readonly RightPanelSurface[],
  memberKeys?: ReadonlySet<string>,
) {
  return surfaces.filter(
    (surface) =>
      isVisiblePanel(surface.kind) &&
      !(
        surface.kind === "thread" &&
        memberKeys?.has(
          scopedThreadKey(
            scopeThreadRef(surface.environmentId ?? ref.environmentId, surface.threadId),
          ),
        )
      ),
  );
}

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
  const environmentId = input.threadRef?.environmentId ?? null;
  const threadId = input.threadRef?.threadId ?? null;
  const threadKey = input.threadRef ? scopedThreadKey(input.threadRef) : null;

  const sideChats = useAtomValue(
    selected && input.threadRef !== null
      ? environmentThreadShells.sideChatsAtom(input.threadRef)
      : EMPTY_SIDE_CHATS_ATOM,
  );
  const sideChatThreadIds = new Set(sideChats.map((thread) => thread.id));

  const context = use(GroupMemberContext);
  const member = cardsActive ? context : null;
  const groupMode = member !== null;
  const surfaces =
    selected && input.threadRef
      ? visibleToolSurfaces(input.threadRef, input.rightPanelState.surfaces, member?.memberKeys)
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
    threadRef: input.threadRef,
    rightPanelOpen: input.rightPanelState.isOpen,
    surfaces,
    minimizedSurfaceIds: input.rightPanelState.minimizedSurfaceIds ?? [],
    activeSurfaceId: input.rightPanelState.activeSurfaceId,
    previewSessions: mergedPreviewSessions,
    sideChatThreadIds,
  });

  // Tool order lives in the panel store. Only their position relative to chat is local to this layout.
  const [beforeChat, setBeforeChat] = useLocalStorage(
    `bottega.multiColumnBeforeChat.${threadKey}`,
    [],
    BeforeChatSchema,
  );
  const tools = deck.visibleCards.map((card) => card.id);
  const orderedColumnIds = member?.orderedColumnIds ?? [
    ...tools.filter((id) => beforeChat.includes(id)),
    MULTI_COLUMN_CHAT_COLUMN_ID,
    ...tools.filter((id) => !beforeChat.includes(id)),
  ];
  const columnId = member?.columnId ?? MULTI_COLUMN_CHAT_COLUMN_ID;
  const { maximizedColumnId, renderedColumnIds, toggleMaximizeColumn, clearMaximize } =
    useColumnMaximize(threadKey, orderedColumnIds, member);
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

  return {
    selected,
    cardsActive,
    compactSheet: selected && input.compactSheet,
    shelfActive: cardsActive && deck.shelfActive,
    groupMode,
    member,
    ownsControls: member?.ownsControls ?? true,
    columnId,
    groupContext: member?.groupContext ?? null,
    threadRef: input.threadRef,
    surfaces,
    previewSessions: mergedPreviewSessions,
    deck,
    orderedColumnIds,
    saveChatPosition(order) {
      const left = order.slice(0, order.indexOf(MULTI_COLUMN_CHAT_COLUMN_ID));
      const hidden = deck.minimizedCards.filter(({ id }) => beforeChat.includes(id));
      setBeforeChat([...left, ...hidden.map(({ id }) => id)]);
    },
    renderedColumnIds,
    maximizedColumnId,
    chatVisible: orderedColumnIds.includes(columnId),
    chatHidden: cardsActive && !renderedColumnIds.includes(columnId),
    toggleMaximizeColumn,
    clearMaximize,
  };
}

export function useColumnMaximize(
  scope: string | null,
  ids: readonly string[],
  member?: GroupMember | null,
) {
  const [maximized, setMaximized] = useState<{
    scope: string | null;
    id: string;
    ids: readonly string[];
  } | null>(null);
  const keep =
    maximized &&
    scope === maximized.scope &&
    ids.length > 1 &&
    ids.includes(maximized.id) &&
    ids.every((id) => maximized.ids.includes(id));
  if (maximized && !keep) setMaximized(null);
  const maximizedColumnId = keep ? maximized.id : null;
  const toggleMaximizeColumn = (id: string) =>
    setMaximized(maximizedColumnId === id || ids.length < 2 ? null : { scope, id, ids });
  return (
    member ?? {
      maximizedColumnId,
      renderedColumnIds: maximizedColumnId ? [maximizedColumnId] : ids,
      toggleMaximizeColumn,
      clearMaximize: () => setMaximized(null),
    }
  );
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
  readonly dock?: HTMLDivElement | null | undefined;
  readonly threadRef: ScopedThreadRef;
  readonly threadTitle: string;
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
      dock={props.dock}
      threadRef={props.threadRef}
      deck={props.deck}
      threadTitle={props.threadTitle}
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

  if (
    effectiveMountedCards.length === 0 &&
    props.deck.minimizedCards.length === 0 &&
    !(props.compactSheet && props.sheetOpen)
  )
    return null;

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

  return (
    <MultiColumnCardDeck
      threadRef={props.threadRef}
      allCards={props.deck.allCards}
      visibleCards={props.deck.visibleCards}
      minimizedCards={props.deck.minimizedCards}
      mountedCards={effectiveMountedCards}
      activeCardId={activeCardId}
      focusedColumnId={props.focusedColumnId}
      shelfActive={props.deck.shelfActive}
      compactSheet={props.compactSheet}
      sheetOpen={props.sheetOpen}
      visualOrderById={props.visualOrderById}
      totalVisibleColumns={props.workspace.orderedColumnIds.length}
      groupMode={props.workspace.groupMode}
      maximizedColumnId={props.workspace.maximizedColumnId}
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

function chatColumnContext(input: {
  readonly member: GroupMember | null;
  readonly threadTitle: string;
  readonly cardsActive: boolean;
  readonly shelfActive: boolean;
  readonly focusedId: string;
  readonly maximizedId: string | null;
  readonly toggleMaximize: (id: string) => void;
  readonly orderedIds: readonly string[];
  readonly renderedIds: readonly string[];
  readonly focus: (id: string) => void;
}): MultiColumnChatColumnContextValue {
  const { member, orderedIds, renderedIds, maximizedId } = input;
  const columnId = member?.columnId ?? MULTI_COLUMN_CHAT_COLUMN_ID;
  const ref = member && scopeThreadRef(member.thread.environmentId, member.thread.id);
  const order = renderedIds.indexOf(columnId);
  return {
    columnId,
    cardsActive: input.cardsActive,
    shelfActive: input.shelfActive,
    groupMode: member !== null,
    draggable: member !== null && maximizedId === null,
    visible: orderedIds.includes(columnId),
    hiddenByMaximize: maximizedId !== null && maximizedId !== columnId,
    isMaximized: maximizedId === columnId,
    isFocused: input.focusedId === columnId,
    visualOrder: order < 0 ? undefined : order,
    gridColumn: order < 0 ? undefined : multiColumnCardGridColumn(order),
    totalVisibleColumns: orderedIds.length,
    threadTitle: input.threadTitle,
    isSettled: member?.thread.settledOverride === "settled",
    canSettle: member?.groupContext.canSettle ?? true,
    canEditGroup: member?.groupContext.canEdit ?? true,
    onFocus: () => input.focus(columnId),
    onToggleMaximize: () => input.toggleMaximize(columnId),
    onHide: () => member?.hideColumn(columnId),
    onSettle: () => {
      if (ref) member?.settleCardThread(ref);
    },
    onReopen: () => {
      if (ref) member?.reopenCardThread(ref);
    },
    onRemoveFromGroup: () => {
      if (ref) member?.removeCardThreadFromGroup(ref);
    },
  };
}

export function GroupWindowColumn({
  member,
  children,
}: {
  member: GroupMember;
  children: ReactNode;
}) {
  const value = chatColumnContext({
    member,
    threadTitle: member.thread.title,
    cardsActive: true,
    shelfActive: true,
    focusedId: member.focusedColumnId,
    maximizedId: member.maximizedColumnId,
    toggleMaximize: member.toggleMaximizeColumn,
    orderedIds: member.orderedColumnIds,
    renderedIds: member.renderedColumnIds,
    focus: member.focus,
  });
  return (
    <MultiColumnChatColumnContext value={value}>
      <MultiColumnChatColumn
        className={cn("flex min-w-0 min-h-0 flex-col", MULTI_COLUMN_CHAT_COLUMN_CLASS)}
      >
        <MultiColumnChatHeader
          data-chat-header=""
          className={cn("flex items-center gap-2 px-2", MULTI_COLUMN_CHAT_HEADER_CLASS)}
        >
          <MultiColumnChatHeaderLeading />
          <span className="min-w-0 flex-1 truncate text-sm">{value.threadTitle}</span>
          <MultiColumnChatHeaderTrailing />
        </MultiColumnChatHeader>
        {children}
      </MultiColumnChatColumn>
    </MultiColumnChatColumnContext>
  );
}

export function MultiColumnWorkspaceShell({
  workspace,
  containerRef,
  threadTitle,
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
  const member = workspace.member;
  const focus = member?.focus ?? setFocusedColumnId;
  const columnId = workspace.columnId;
  const { renderedColumnIds, orderedColumnIds } = workspace;
  const { reserved, columnIds } = useColumnDropLayout(
    member ? null : threadKey,
    undefined,
    renderedColumnIds,
  );

  const effectiveFocusedColumnId =
    member?.focusedColumnId ?? focusedGroupColumn(renderedColumnIds, focusedColumnId) ?? columnId;
  const retainColumnIds = [columnId, ...workspace.deck.allCards.map((card) => card.id)];
  const visualOrderById = new Map<string, number>(columnIds.map((id, index) => [id, index]));
  const handleReorderSurfaces =
    onReorderSurfaces ??
    ((orderedIds: readonly string[]) => {
      if (threadRef) useRightPanelStore.getState().reorderSurfaces(threadRef, orderedIds);
    });

  const reorder = (from: string, to: string) => {
    const next = reorderMultiColumnColumnIds(orderedColumnIds, from, to);
    if (!next) return;
    workspace.saveChatPosition(next);
    handleReorderSurfaces(
      surfaceIdsInColumnOrder(workspace.surfaces, workspace.deck.visibleCards, next),
    );
  };

  const chatColumnContextValue = chatColumnContext({
    member,
    threadTitle,
    cardsActive: workspace.cardsActive,
    shelfActive: workspace.shelfActive,
    focusedId: effectiveFocusedColumnId,
    maximizedId: workspace.maximizedColumnId,
    toggleMaximize: workspace.toggleMaximizeColumn,
    orderedIds: orderedColumnIds,
    renderedIds: columnIds,
    focus,
  });

  const stageContent = (
    <>
      <MultiColumnChatColumnContext
        value={member ? { ...chatColumnContextValue, containerRef } : chatColumnContextValue}
      >
        {children}
      </MultiColumnChatColumnContext>

      {threadRef ? (
        <MultiColumnWorkspaceDeckSlot
          workspace={workspace}
          threadRef={threadRef}
          surfaces={workspace.surfaces}
          activeSurfaceId={activeSurfaceId}
          focusedColumnId={effectiveFocusedColumnId}
          onFocusColumn={focus}
          deck={workspace.deck}
          compactSheet={workspace.compactSheet}
          sheetOpen={rightPanelOpen}
          visualOrderById={visualOrderById}
          layoutRevision={member?.layoutRevision ?? layoutRevision}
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
          warmAppEntries={warmAppEntries}
          renderCardSurface={renderCardSurface}
        />
      ) : null}
    </>
  );

  const shelf =
    workspace.cardsActive && threadRef ? (
      <MultiColumnWorkspaceShelfSlot
        dock={member?.dock}
        threadRef={threadRef}
        threadTitle={threadTitle}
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
    ) : null;
  if (member)
    return (
      <>
        {shelf}
        {stageContent}
      </>
    );
  if (!workspace.selected)
    return (
      <div
        ref={containerRef}
        className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden bg-background"
      >
        {children}
      </div>
    );
  return (
    <MultiColumnCanvas
      scope={threadKey}
      cardsActive={workspace.cardsActive}
      shelfActive={workspace.shelfActive}
      columnIds={columnIds}
      orderedColumnIds={orderedColumnIds}
      reserved={reserved}
      chatGridColumn={chatColumnContextValue.gridColumn}
      chatHidden={workspace.chatHidden}
      maximizedColumnId={workspace.maximizedColumnId}
      weightsById={perThreadWeightsById}
      minimizedCardIds={workspace.deck.minimizedCards.map((card) => card.id)}
      onReorder={reorder}
      onCommitWeights={(weights) => {
        if (threadKey) setMultiColumnWeights(threadKey, weights, retainColumnIds);
      }}
      onResetWeights={() => {
        if (threadKey) resetMultiColumnWeights(threadKey, renderedColumnIds);
      }}
      onTransitionSettled={() => {
        if (workspace.deck.visibleCards.some((card) => card.surface.kind === "preview"))
          setLayoutRevision((v) => v + 1);
      }}
      containerRef={containerRef}
      shelf={shelf}
    >
      {stageContent}
      {workspace.compactSheet && rightPanelOpen ? (
        <div
          data-multi-column-sheet-backdrop=""
          aria-hidden
          onClick={onCloseSheet}
          className="fixed inset-0 z-[45] bg-background/60 backdrop-blur-xs"
        />
      ) : null}
    </MultiColumnCanvas>
  );
}

export function MultiColumnCanvas(props: {
  groupId?: string;
  scope: string | null;
  cardsActive: boolean;
  shelfActive: boolean;
  columnIds: readonly string[];
  orderedColumnIds?: readonly string[];
  reserved: ColumnSlot | null;
  chatGridColumn?: number | undefined;
  chatHidden?: boolean;
  maximizedColumnId: string | null;
  weightsById: Readonly<Record<string, number>>;
  minimizedCardIds: readonly string[];
  groupActions?: ReturnType<typeof useGroupWorkspaceActions>;
  removingColumn?: boolean;
  onReorder: (from: string, to: string) => void;
  onCommitWeights: (weights: Readonly<Record<string, number>>) => void;
  onResetWeights: () => void;
  onTransitionSettled: () => void;
  containerRef?: ((node: HTMLDivElement | null) => void) | undefined;
  shelf: ReactNode;
  children: ReactNode;
}) {
  const {
    scope: threadKey,
    columnIds: renderedColumnIds,
    weightsById,
    containerRef,
    onCommitWeights: commitColumnWeights,
    onResetWeights: resetColumnWeights,
    minimizedCardIds,
  } = props;
  const isMaximized = props.maximizedColumnId !== null;
  const { toolSlot, ...drag } = useColumnDrag(props.onReorder, props.groupActions);
  const reserved = props.reserved ?? toolSlot;
  const reordering = reserved?.action === "reorder";
  const shelfActive = props.shelfActive || reserved !== null;
  const fractions =
    isMaximized && !reserved ? [1] : resolveMultiColumnFractions(renderedColumnIds, weightsById);
  const slotBounds = useRef<DOMRect | null>(null);
  const { shellRef, ghostHostRef } = useMultiColumnTransition({
    threadKey,
    cardsActive: props.cardsActive,
    shelfActive,
    columnIds: renderedColumnIds,
    fractions,
    minimizedCardIds,
    onMeasureGrid(canvas) {
      slotBounds.current =
        reserved && !reordering
          ? (canvas.querySelector(":scope > [data-thread-group-slot]")?.getBoundingClientRect() ??
            null)
          : null;
    },
    onTransitionSettled: props.onTransitionSettled,
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a new pickup can reuse the same slot while the previous card returns to the sidebar
  useLayoutEffect(() => {
    if (!reserved?.place || !slotBounds.current) return;
    // Maximizing hides the other tracks, but a new group still needs their order.
    reserved.place(
      slotBounds.current,
      props.orderedColumnIds ? { ids: props.orderedColumnIds, weights: weightsById } : undefined,
    );
  }, [reserved, props.orderedColumnIds, weightsById, slotBounds]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- mirrors the pinned + Add trigger width into a CSS variable so the top shelf reserves its exact footprint without overlapping minimized chips
  useLayoutEffect(() => {
    const shell = shellRef.current;
    if (!shell || !props.cardsActive || threadKey === null) {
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
  }, [shellRef, threadKey, props.cardsActive]);

  const attachShellRef = (node: HTMLDivElement | null) => {
    shellRef.current = node;
    containerRef?.(node);
  };

  const container = multiColumnWorkspaceContainerProps(
    props.cardsActive,
    shelfActive,
    fractions,
    props.chatGridColumn,
  );
  return (
    <div
      ref={attachShellRef}
      data-multi-column-group={props.groupId}
      data-multi-column-canvas={props.cardsActive ? "true" : undefined}
      data-multi-column-chat-hidden={props.chatHidden ? "true" : undefined}
      data-multi-column-maximized={props.maximizedColumnId ?? undefined}
      data-multi-column-workspace={props.cardsActive ? (shelfActive ? "active" : "idle") : "sheet"}
      className={cn(
        container.className,
        (props.removingColumn || reordering) &&
          "cursor-grabbing [&_iframe]:pointer-events-none [&_webview]:pointer-events-none [&_[data-multi-column-card]]:transition-none!",
      )}
      style={container.style}
    >
      {props.shelf}
      {reserved && <ReservedColumn preview={reserved} ids={renderedColumnIds} />}
      <DndContext {...drag}>{props.children}</DndContext>

      {!reserved &&
      props.shelfActive &&
      threadKey !== null &&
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

      {props.cardsActive ? (
        <span
          ref={ghostHostRef}
          aria-hidden="true"
          data-multi-column-ghost-layer=""
          className="pointer-events-none absolute inset-0 -z-1 overflow-hidden"
        />
      ) : null}
    </div>
  );
}
