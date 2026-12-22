/**
 * [INPUT]: Mounted MultiColumnCards (visible + hidden retained Apps + maximized-hidden cards), responsive sheet state, active and focused card IDs, group-mode callbacks, preview metadata, and card lifecycle callbacks.
 * [OUTPUT]: MultiColumnCardDeck rendering resizable draggable rounded cards (with merged single-row header chrome for Base/Open Artifact, silent multi-column focus title/action reveal, and unified [⋯][×] card header controls for group threads and tool/artifact cards) on desktop widths and a single-panel overlay sheet on narrow widths under one stable DOM host so App iframes never reload across breakpoints.
 * [POS]: Hosts all multi-column cards and responsive narrow-screen sheet beside the main conversation when Labs Multi-column workspace layout is selected.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  closestCenter,
  DndContext,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { restrictToHorizontalAxis } from "@dnd-kit/modifiers";
import { horizontalListSortingStrategy, SortableContext, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import {
  AuthPreviewOperateScope,
  BOTTEGA_BASE_APP_ID,
  baseTableFromRoute,
  type BaseHeaderInsets,
  type PreviewSessionSnapshot,
  type ScopedThreadRef,
} from "@t3tools/contracts";
import { T, useGT, useMessages } from "gt-react";
import {
  CircleCheckIcon,
  EllipsisIcon,
  GripVerticalIcon,
  Maximize2Icon,
  Minimize2Icon,
  MinusIcon,
  Undo2Icon,
  UngroupIcon,
  XIcon,
} from "lucide-react";
import {
  use,
  useEffect,
  useEffectEvent,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";

import { AppPanelTabExtras, AppPanelTabMenu } from "~/bottega/apps/appNavigation";
import { AppPanelTabProblem } from "~/bottega/apps/AppProblem";
import { MultiColumnBaseCardContext } from "~/bottega/apps/baseCardContext";
import { appPanelRouteKey, useAppPanelRoutes } from "~/bottega/apps/routes/appPanelRoutes";
import {
  MultiColumnArtifactCardContext,
  type MultiColumnArtifactCardContextValue,
  type MultiColumnArtifactHeaderInsets,
} from "~/bottega/artifacts/artifactCardContext";
import { CardTitleActionTarget, PreviewMenuTarget } from "~/bottega/panel/PreviewControlMenu";
import { usePreviewAvailable, useRendersServerTabNatively } from "~/browser/previewRuntime";
import { previewRuntimeTabId } from "~/browser/previewRuntimeTabId";
import { HiddenThreadContext } from "~/components/chat/backgroundThread";
import { Button } from "~/components/ui/button";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "~/components/ui/menu";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { observeResize } from "~/lib/observeResize";
import { useOwnerWindow } from "~/lib/ownerWindow";
import { cn } from "~/lib/utils";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import type { DesktopPreviewOverlay } from "~/previewStateStore";
import type { RightPanelSurface } from "~/rightPanelStore";
import { useEnvironmentScope } from "~/state/session";
import { textDirection } from "~/textDirection";

import { MultiColumnAddMenu, type MultiColumnAddMenuProps } from "./MultiColumnAddMenu";
import { MULTI_COLUMN_CARD_SUBHEADER_CLASS } from "./insetPanelFrame";
import {
  reorderMultiColumnSurfaces,
  type MultiColumnCard,
  type MultiColumnMountedCard,
} from "./multiColumnDeck.logic";
import { multiColumnCardGridColumn } from "./multiColumnResize.logic";
import {
  resolveCardDisplay,
  resolveContainerChildLabel,
  useCardArtifactInfo,
  useCardThreadShell,
} from "./multiColumnSurfaceMeta";

const DRAG_MODIFIERS = [restrictToHorizontalAxis];
const MERGED_BASE_HEADER_INSETS: BaseHeaderInsets = { left: 36, right: 68, height: 40 };
const MERGED_ARTIFACT_HEADER_INSETS: MultiColumnArtifactHeaderInsets = {
  insetLeft: 30,
  insetRight: 60,
  toolbarHeight: 40,
};

function MultiColumnCompactSheetTab(props: {
  readonly threadRef: ScopedThreadRef;
  readonly card: MultiColumnCard;
  readonly active: boolean;
  readonly previewSessions: Readonly<Record<string, PreviewSessionSnapshot>>;
  readonly desktopByTabId: Readonly<Record<string, DesktopPreviewOverlay>>;
  readonly terminalLabelsById: ReadonlyMap<string, string>;
  readonly onActivate: (card: MultiColumnCard) => void;
  readonly onClose: (card: MultiColumnCard) => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const threadShell = useCardThreadShell(props.threadRef.environmentId, props.card);
  const artifactInfo = useCardArtifactInfo(
    props.threadRef,
    props.card,
    props.previewSessions,
    messages,
  );
  const display = resolveCardDisplay({
    card: props.card,
    previewSessions: props.previewSessions,
    desktopByTabId: props.desktopByTabId,
    terminalLabelsById: props.terminalLabelsById,
    artifactInfo,
    threadShell,
    resolve: messages,
  });
  const label = display.title || display.typeLabel;

  return (
    <div
      data-multi-column-sheet-tab={props.card.id}
      data-active={props.active ? "true" : "false"}
      className={cn(
        "group/tab flex h-7 max-w-44 shrink-0 items-center gap-1 rounded-md pr-1 pl-2 text-xs transition-colors",
        props.active
          ? "bg-accent font-medium text-foreground"
          : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
      )}
    >
      <button
        type="button"
        onClick={() => props.onActivate(props.card)}
        className="min-w-0 flex-1 cursor-pointer truncate text-left focus-visible:outline-none"
        dir={textDirection(label)}
      >
        {label}
      </button>
      <button
        type="button"
        aria-label={gt`Close ${{ title: `${display.typeLabel} / ${display.title}` }}`}
        onClick={(event) => {
          event.stopPropagation();
          props.onClose(props.card);
        }}
        className="inline-flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-sm text-muted-foreground opacity-60 transition-opacity hover:bg-background/70 hover:text-foreground group-hover/tab:opacity-100 focus-visible:opacity-100 focus-visible:outline-none"
      >
        <XIcon className="size-2.5" />
      </button>
    </div>
  );
}

function MultiColumnCardFrame(props: {
  readonly threadRef: ScopedThreadRef;
  readonly card: MultiColumnCard;
  readonly hidden: boolean;
  readonly parked?: boolean | undefined;
  readonly hiddenByMaximize: boolean;
  readonly isMaximized: boolean;
  readonly groupMode: boolean;
  readonly totalVisibleColumns: number;
  readonly compactSheet: boolean;
  readonly visualOrder: number | undefined;
  readonly active: boolean;
  readonly focused: boolean;
  readonly layoutVersion: string;
  readonly previewSessions: Readonly<Record<string, PreviewSessionSnapshot>>;
  readonly desktopByTabId: Readonly<Record<string, DesktopPreviewOverlay>>;
  readonly terminalLabelsById: ReadonlyMap<string, string>;
  readonly canSettleGroupThread: boolean;
  readonly canEditGroupThread: boolean;
  readonly onFocus: (card: MultiColumnCard) => void;
  readonly onSelectContainerSurface: (card: MultiColumnCard, surface: RightPanelSurface) => void;
  readonly onCloseSingleSurface: (surface: RightPanelSurface) => void;
  readonly onMinimize: (card: MultiColumnCard) => void;
  readonly onClose: (card: MultiColumnCard) => void;
  readonly onToggleMaximize?: ((cardId: string) => void) | undefined;
  readonly onHideGroupThread?: ((card: MultiColumnCard) => void) | undefined;
  readonly onSettleGroupThread?: ((card: MultiColumnCard) => void) | undefined;
  readonly onReopenGroupThread?: ((card: MultiColumnCard) => void) | undefined;
  readonly onRemoveGroupThreadFromGroup?: ((card: MultiColumnCard) => void) | undefined;
  readonly renderSurface: (input: {
    readonly card: MultiColumnCard;
    readonly active: boolean;
    readonly hidden: boolean;
    readonly parked?: boolean | undefined;
    readonly threadRef?: ScopedThreadRef | undefined;
    readonly layoutVersion: string;
  }) => ReactNode;
}) {
  const gt = useGT();
  const messages = useMessages();
  const [previewMenuTarget, setPreviewMenuTarget] = useState<HTMLDivElement | null>(null);
  const [titleActionTarget, setTitleActionTarget] = useState<HTMLDivElement | null>(null);
  const [mergedHeaderEl, setMergedHeaderEl] = useState<HTMLDivElement | null>(null);
  const [mergedLeftEl, setMergedLeftEl] = useState<HTMLDivElement | null>(null);
  const [mergedRightEl, setMergedRightEl] = useState<HTMLDivElement | null>(null);
  const [measuredHeader, setMeasuredHeader] = useState<{
    readonly left: number;
    readonly right: number;
    readonly height: number;
  } | null>(null);
  const [serverControlledTabId, setServerControlledTabId] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const handleServerControlChange = (tabId: string, controlled: boolean) => {
    setServerControlledTabId((current) =>
      controlled ? tabId : current === tabId ? null : current,
    );
  };
  const previewAvailable = usePreviewAvailable(props.threadRef.environmentId);
  const canOperatePreview = useEnvironmentScope(
    props.threadRef.environmentId,
    AuthPreviewOperateScope,
  );
  const threadShell = useCardThreadShell(props.threadRef.environmentId, props.card);
  const artifactInfo = useCardArtifactInfo(
    props.threadRef,
    props.card,
    props.previewSessions,
    messages,
  );
  const display = resolveCardDisplay({
    card: props.card,
    previewSessions: props.previewSessions,
    desktopByTabId: props.desktopByTabId,
    terminalLabelsById: props.terminalLabelsById,
    artifactInfo,
    threadShell,
    resolve: messages,
  });

  const parentHiddenThread = use(HiddenThreadContext);
  const effectivelyHidden = props.hidden || props.hiddenByMaximize;
  const isGroupThreadCard = props.groupMode && props.card.category === "group-thread";
  const isGroupThreadSettled = threadShell?.settledOverride === "settled";
  const canDismissCard = !props.groupMode || props.totalVisibleColumns > 1;
  const canToggleMaximize =
    !props.compactSheet &&
    props.onToggleMaximize !== undefined &&
    (props.isMaximized || props.totalVisibleColumns >= 2);

  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: props.card.id,
    disabled: effectivelyHidden || props.compactSheet || props.isMaximized,
  });

  const fullTitle = isGroupThreadCard ? display.title : `${display.typeLabel} / ${display.title}`;
  const activePanelArea =
    props.active && !effectivelyHidden ? workspaceAreaProps("panel", 4, fullTitle) : null;
  const showContainerChildren =
    !effectivelyHidden && props.card.container && props.card.surfaces.length > 1;
  const isBaseCard =
    props.card.surface.kind === "app" && props.card.surface.appId === BOTTEGA_BASE_APP_ID;
  const baseRouteKey =
    isBaseCard && props.card.surface.kind === "app"
      ? appPanelRouteKey(scopedThreadKey(props.threadRef), props.card.surface.id)
      : null;
  const reportedBaseRoute = useAppPanelRoutes((state) =>
    baseRouteKey ? state.routes[baseRouteKey] : undefined,
  );
  // Only hide the host App menu once the mounted Base iframe has confirmed a live table route.
  const baseHasTable =
    reportedBaseRoute !== undefined && baseTableFromRoute(reportedBaseRoute) !== undefined;
  const isMergedBaseCard = isBaseCard && !props.compactSheet && !showContainerChildren;

  const artifactTabId =
    props.card.category === "artifact" && props.card.surface.kind === "preview"
      ? props.card.surface.resourceId
      : null;
  const artifactSnapshot = artifactTabId ? props.previewSessions[artifactTabId] : undefined;
  const nativeServerArtifact = useRendersServerTabNatively(
    props.threadRef.environmentId,
    artifactSnapshot,
  );
  const nativeDesktopOwnsArtifact =
    nativeServerArtifact &&
    (artifactTabId ? (props.desktopByTabId[artifactTabId]?.controller ?? "none") : "none") ===
      "none";
  const isArtifactFillViewport =
    !artifactSnapshot?.viewport || artifactSnapshot.viewport._tag === "fill";
  const isArtifactMergeCandidate =
    artifactTabId !== null &&
    !props.compactSheet &&
    !showContainerChildren &&
    isArtifactFillViewport &&
    previewAvailable &&
    canOperatePreview;
  const isMergedArtifactCard =
    isArtifactMergeCandidate &&
    (artifactSnapshot?.runtime === "desktop" ||
      nativeDesktopOwnsArtifact ||
      (artifactSnapshot?.runtime === "server" && serverControlledTabId === artifactTabId));
  const usesMergedHeader = isMergedBaseCard || isMergedArtifactCard;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Measures merged overlay chrome via ResizeObserver so Base/Artifact insets track root font scaling and optional status/menu icons.
  useEffect(() => {
    if (!usesMergedHeader || !mergedHeaderEl || !mergedLeftEl || !mergedRightEl) {
      return;
    }
    const measure = () => {
      const headerRect = mergedHeaderEl.getBoundingClientRect();
      const leftRect = mergedLeftEl.getBoundingClientRect();
      const rightRect = mergedRightEl.getBoundingClientRect();
      if (headerRect.height <= 0 || headerRect.width <= 0) return;
      const height = Math.round(headerRect.height);
      const left = Math.max(0, Math.ceil(leftRect.right - headerRect.left));
      const right = Math.max(0, Math.ceil(headerRect.right - rightRect.left));
      setMeasuredHeader((previous) =>
        previous && previous.left === left && previous.right === right && previous.height === height
          ? previous
          : { left, right, height },
      );
    };
    measure();
    const stopHeader = observeResize(mergedHeaderEl, measure);
    const stopLeft = observeResize(mergedLeftEl, measure);
    const stopRight = observeResize(mergedRightEl, measure);
    return () => {
      stopHeader();
      stopLeft();
      stopRight();
    };
  }, [usesMergedHeader, mergedHeaderEl, mergedLeftEl, mergedRightEl]);

  const mergedBaseInsets: BaseHeaderInsets | null = isMergedBaseCard
    ? measuredHeader
      ? {
          left: measuredHeader.left + 4,
          right: measuredHeader.right + 4,
          height: measuredHeader.height,
        }
      : MERGED_BASE_HEADER_INSETS
    : null;
  const mergedArtifactInsets: MultiColumnArtifactHeaderInsets = measuredHeader
    ? {
        insetLeft: Math.max(0, measuredHeader.left - 4),
        insetRight: Math.max(0, measuredHeader.right - 4),
        toolbarHeight: measuredHeader.height,
      }
    : MERGED_ARTIFACT_HEADER_INSETS;
  const artifactCardContextValue: MultiColumnArtifactCardContextValue | null =
    isArtifactMergeCandidate
      ? {
          insets: mergedArtifactInsets,
          onServerControlChange: handleServerControlChange,
        }
      : null;

  const handleHeaderDoubleClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (!canToggleMaximize) return;
    if (
      (event.target as HTMLElement).closest(
        "button, a, input, [role='button'], [role='menuitem']",
      ) !== null
    ) {
      return;
    }
    props.onToggleMaximize?.(props.card.id);
  };

  const dragHandle = (
    <button
      type="button"
      {...attributes}
      {...listeners}
      disabled={props.isMaximized}
      data-multi-column-drag-handle={props.card.id}
      aria-label={gt`Drag to reorder ${{ title: fullTitle }}`}
      className={cn(
        "inline-flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground/70 transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:outline-none",
        props.isMaximized
          ? "cursor-default opacity-40"
          : "cursor-grab hover:bg-accent/60 hover:text-foreground active:cursor-grabbing",
      )}
    >
      <GripVerticalIcon className="size-3.5" />
    </button>
  );

  const quietUnfocused =
    !props.compactSheet && props.totalVisibleColumns >= 2 && !props.focused && !menuOpen;
  const actionsRevealClass = cn(
    "flex shrink-0 items-center gap-0.5 transition-opacity duration-150",
    quietUnfocused
      ? "opacity-0 group-hover/mc-card:opacity-100 focus-within:opacity-100"
      : "opacity-100",
  );

  const maximizeMenuItem = canToggleMaximize ? (
    <MenuItem
      data-multi-column-maximize-card={props.card.id}
      onClick={() => props.onToggleMaximize?.(props.card.id)}
    >
      {props.isMaximized ? <Minimize2Icon /> : <Maximize2Icon />}
      <span>{props.isMaximized ? gt`Restore` : gt`Maximize`}</span>
    </MenuItem>
  ) : null;

  const groupThreadActions = (
    <>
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
                  data-multi-column-card-more={props.card.id}
                  aria-label={gt`More actions for ${{ label: display.title }}`}
                />
              }
            />
          }
        >
          <EllipsisIcon />
        </SharedTooltipTrigger>
        <MenuPopup align="end" side="bottom" sideOffset={6}>
          {isGroupThreadSettled ? (
            <MenuItem
              disabled={!props.canSettleGroupThread}
              data-multi-column-reopen-card={props.card.id}
              onClick={() => props.onReopenGroupThread?.(props.card)}
            >
              <Undo2Icon />
              <span>{gt`Reopen`}</span>
            </MenuItem>
          ) : (
            <MenuItem
              disabled={!props.canSettleGroupThread}
              data-multi-column-settle-card={props.card.id}
              onClick={() => props.onSettleGroupThread?.(props.card)}
            >
              <CircleCheckIcon />
              <span>{gt`Settle`}</span>
            </MenuItem>
          )}
          {maximizeMenuItem}
          <MenuSeparator />
          <MenuItem
            disabled={!props.canEditGroupThread}
            onClick={() => props.onRemoveGroupThreadFromGroup?.(props.card)}
          >
            <UngroupIcon />
            <span>{gt`Remove from group`}</span>
          </MenuItem>
        </MenuPopup>
      </Menu>
      <SharedTooltipTrigger
        label={canDismissCard ? gt`Hide from canvas` : gt`At least one card must stay visible`}
        side="bottom"
        disabled={false}
        render={
          <Button
            variant="ghost-muted"
            size="icon-xs"
            disabled={!canDismissCard}
            data-multi-column-hide-card={props.card.id}
            aria-label={gt`Hide ${{ title: display.title }}`}
            onClick={() => {
              if (canDismissCard) props.onHideGroupThread?.(props.card);
            }}
          >
            <XIcon />
          </Button>
        }
      />
    </>
  );

  const toolCardWindowActions = (
    <>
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
                  data-multi-column-card-more={props.card.id}
                  aria-label={gt`More actions for ${{ label: fullTitle }}`}
                />
              }
            />
          }
        >
          <EllipsisIcon />
        </SharedTooltipTrigger>
        <MenuPopup align="end" side="bottom" sideOffset={6}>
          {maximizeMenuItem}
          <MenuItem disabled={!canDismissCard} onClick={() => props.onMinimize(props.card)}>
            <MinusIcon />
            <span>{gt`Minimize`}</span>
          </MenuItem>
        </MenuPopup>
      </Menu>
      <SharedTooltipTrigger
        label={canDismissCard ? gt`Close` : gt`At least one card must stay visible`}
        side="bottom"
        disabled={false}
        render={
          <Button
            variant="ghost-muted"
            size="icon-xs"
            disabled={!canDismissCard}
            aria-label={gt`Close ${{ title: fullTitle }}`}
            onClick={() => {
              if (canDismissCard) props.onClose(props.card);
            }}
          >
            <XIcon />
          </Button>
        }
      />
    </>
  );

  const cardWindowActions = isGroupThreadCard ? groupThreadActions : toolCardWindowActions;

  return (
    <section
      ref={setNodeRef}
      hidden={effectivelyHidden}
      data-multi-column-card={effectivelyHidden ? undefined : props.card.id}
      data-multi-column-card-maximized={
        !effectivelyHidden && props.isMaximized ? "true" : undefined
      }
      data-multi-column-retained-app={props.hidden && !props.parked ? props.card.id : undefined}
      data-multi-column-parked-app={props.parked ? props.card.id : undefined}
      data-multi-column-maximized-hidden={
        props.hiddenByMaximize && !props.hidden ? props.card.id : undefined
      }
      data-multi-column-card-category={props.card.category}
      data-multi-column-card-active={!effectivelyHidden && props.active ? "true" : "false"}
      data-multi-column-focused={
        !effectivelyHidden && !props.compactSheet ? (props.focused ? "true" : "false") : undefined
      }
      data-preview-panel-mode={
        effectivelyHidden ? undefined : props.compactSheet ? "sheet" : "inline"
      }
      data-workspace-focus-key={
        effectivelyHidden ? undefined : `panel:${props.threadRef.environmentId}:${props.card.id}`
      }
      {...(activePanelArea ?? { "aria-label": fullTitle })}
      style={
        effectivelyHidden || props.compactSheet
          ? undefined
          : {
              order: props.visualOrder,
              gridRow: 2,
              gridColumn:
                props.visualOrder !== undefined
                  ? multiColumnCardGridColumn(props.visualOrder)
                  : undefined,
              transform: CSS.Translate.toString(transform),
              transition,
            }
      }
      onPointerDownCapture={() => {
        if (!effectivelyHidden && (!props.active || !props.focused)) props.onFocus(props.card);
      }}
      onFocusCapture={() => {
        if (!effectivelyHidden && (!props.active || !props.focused)) props.onFocus(props.card);
      }}
      className={
        effectivelyHidden
          ? "hidden"
          : props.compactSheet
            ? "flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background"
            : cn(
                "group/mc-card flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-xl border bg-background surface-grain transition-[border-color,box-shadow] duration-150",
                MULTI_COLUMN_CARD_SUBHEADER_CLASS,
                props.focused ? "border-border shadow-sm/10" : "border-border/80 shadow-sm/5",
                isDragging && "z-40 opacity-90 shadow-md",
              )
      }
    >
      {!effectivelyHidden && !props.compactSheet && !usesMergedHeader ? (
        <div
          data-multi-column-card-header={props.card.id}
          onDoubleClick={handleHeaderDoubleClick}
          className="flex h-10 min-h-10 shrink-0 items-center gap-1.5 px-2.5"
        >
          {dragHandle}

          <div className="flex min-w-0 flex-1 items-center gap-1.5 text-sm">
            <div
              data-multi-column-card-title={props.card.id}
              className="flex min-w-0 items-center gap-1.5 truncate"
            >
              {isGroupThreadCard ? (
                <span
                  className={cn(
                    "min-w-0 truncate transition-colors duration-150",
                    props.focused || props.totalVisibleColumns <= 1
                      ? "font-medium text-foreground"
                      : "font-normal text-muted-foreground",
                  )}
                  dir={textDirection(display.title)}
                >
                  {display.title}
                </span>
              ) : (
                <>
                  <span
                    className={cn(
                      "shrink-0 transition-colors duration-150",
                      props.focused || props.totalVisibleColumns <= 1
                        ? "font-medium text-foreground"
                        : "font-normal text-muted-foreground",
                    )}
                  >
                    {display.typeLabel}
                  </span>
                  <span aria-hidden className="shrink-0 text-muted-foreground/50">
                    /
                  </span>
                  <span
                    className="min-w-0 truncate text-muted-foreground"
                    dir={textDirection(display.title)}
                  >
                    {display.title}
                  </span>
                </>
              )}
            </div>
            <div
              ref={setTitleActionTarget}
              className="flex shrink-0 items-center gap-0.5 empty:hidden"
            />
          </div>

          <div className={actionsRevealClass}>
            {props.card.surface.kind === "app" ? (
              <AppPanelTabExtras>
                <AppPanelTabProblem
                  app={props.card.surface}
                  surfaceId={props.card.surface.id}
                  threadRef={props.threadRef}
                />
                <span data-app-tab-menu className="ml-0.5 flex shrink-0">
                  <AppPanelTabMenu
                    app={props.card.surface}
                    surfaceId={props.card.surface.id}
                    threadRef={props.threadRef}
                  />
                </span>
              </AppPanelTabExtras>
            ) : null}
            <div
              ref={setPreviewMenuTarget}
              className="flex shrink-0 items-center gap-0.5 empty:hidden"
            />
            {cardWindowActions}
          </div>
        </div>
      ) : null}

      {!effectivelyHidden && props.compactSheet && props.card.surface.kind === "app" ? (
        <div className="flex shrink-0 items-center justify-end gap-0.5 border-b border-border/50 px-2 py-1">
          <AppPanelTabExtras>
            <AppPanelTabProblem
              app={props.card.surface}
              surfaceId={props.card.surface.id}
              threadRef={props.threadRef}
            />
            <span data-app-tab-menu className="ml-0.5 flex shrink-0">
              <AppPanelTabMenu
                app={props.card.surface}
                surfaceId={props.card.surface.id}
                threadRef={props.threadRef}
              />
            </span>
          </AppPanelTabExtras>
        </div>
      ) : null}
      {!effectivelyHidden && props.compactSheet && props.card.surface.kind !== "app" ? (
        <div
          ref={setPreviewMenuTarget}
          className="flex shrink-0 items-center justify-end border-b border-border/50 px-2 py-1 empty:hidden"
        />
      ) : null}

      {showContainerChildren ? (
        <div
          data-multi-column-container-tabs={props.card.id}
          className={cn(
            "flex h-8 min-h-8 shrink-0 items-center gap-1 overflow-x-auto border-b border-border/50 px-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
            props.compactSheet
              ? "bg-muted/25"
              : "[&:has(+[data-multi-column-card-body]_[data-surface-subheader])]:border-b-0",
          )}
        >
          {props.card.surfaces.map((child) => {
            const selected = child.id === props.card.surface.id;
            const childLabel = resolveContainerChildLabel(
              child,
              props.terminalLabelsById,
              messages,
            );
            return (
              <div
                key={child.id}
                data-multi-column-container-tab={child.id}
                data-active={selected ? "true" : "false"}
                className={cn(
                  "group/child flex h-6 max-w-36 shrink-0 items-center gap-0.5 rounded-md pr-1 pl-2 text-xs transition-colors",
                  selected
                    ? "bg-accent text-foreground"
                    : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
                )}
              >
                <button
                  type="button"
                  onClick={() => props.onSelectContainerSurface(props.card, child)}
                  className="min-w-0 flex-1 cursor-pointer truncate text-left focus-visible:outline-none"
                >
                  {childLabel}
                </button>
                <button
                  type="button"
                  aria-label={gt`Close ${{ title: childLabel }}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    props.onCloseSingleSurface(child);
                  }}
                  className="inline-flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-sm text-muted-foreground opacity-60 transition-opacity hover:bg-background/70 hover:text-foreground group-hover/child:opacity-100 focus-visible:opacity-100 focus-visible:outline-none"
                >
                  <XIcon className="size-2.5" />
                </button>
              </div>
            );
          })}
        </div>
      ) : null}

      <div
        data-multi-column-card-body={props.card.id}
        className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
      >
        {!effectivelyHidden && isMergedBaseCard && props.card.surface.kind === "app" ? (
          <div
            ref={setMergedHeaderEl}
            data-multi-column-card-header={props.card.id}
            data-multi-column-merged-header="base"
            className="pointer-events-none absolute inset-x-0 top-0 z-20 flex h-10 items-center justify-between px-2.5"
          >
            <div ref={setMergedLeftEl} className="pointer-events-auto flex shrink-0 items-center">
              {dragHandle}
            </div>
            <div
              ref={setMergedRightEl}
              className="pointer-events-auto flex shrink-0 items-center gap-0.5"
            >
              <AppPanelTabExtras>
                <AppPanelTabProblem
                  app={props.card.surface}
                  surfaceId={props.card.surface.id}
                  threadRef={props.threadRef}
                />
                {!baseHasTable ? (
                  <span data-app-tab-menu className="ml-0.5 flex shrink-0">
                    <AppPanelTabMenu
                      app={props.card.surface}
                      surfaceId={props.card.surface.id}
                      threadRef={props.threadRef}
                    />
                  </span>
                ) : null}
              </AppPanelTabExtras>
              <div className={actionsRevealClass}>{cardWindowActions}</div>
            </div>
          </div>
        ) : null}
        {!effectivelyHidden && isMergedArtifactCard ? (
          <div
            ref={setMergedHeaderEl}
            data-multi-column-card-header={props.card.id}
            data-multi-column-merged-header="artifact"
            className="pointer-events-none absolute inset-x-0 top-0 z-[35] flex h-10 items-center justify-between px-2.5"
          >
            <div ref={setMergedLeftEl} className="pointer-events-auto flex shrink-0 items-center">
              {dragHandle}
            </div>
            <div
              ref={setMergedRightEl}
              className="pointer-events-auto flex shrink-0 items-center gap-0.5"
            >
              <div
                ref={setPreviewMenuTarget}
                className="flex shrink-0 items-center gap-0.5 empty:hidden"
              />
              <div className={actionsRevealClass}>{cardWindowActions}</div>
            </div>
          </div>
        ) : null}
        <PreviewMenuTarget.Provider value={previewMenuTarget}>
          <CardTitleActionTarget.Provider
            value={props.compactSheet ? previewMenuTarget : titleActionTarget}
          >
            <MultiColumnBaseCardContext.Provider value={mergedBaseInsets}>
              <MultiColumnArtifactCardContext.Provider value={artifactCardContextValue}>
                <HiddenThreadContext value={parentHiddenThread || effectivelyHidden}>
                  {props.renderSurface({
                    card: props.card,
                    active: props.active && !effectivelyHidden,
                    hidden: effectivelyHidden,
                    parked: props.parked === true,
                    threadRef: props.threadRef,
                    layoutVersion: props.layoutVersion,
                  })}
                </HiddenThreadContext>
              </MultiColumnArtifactCardContext.Provider>
            </MultiColumnBaseCardContext.Provider>
          </CardTitleActionTarget.Provider>
        </PreviewMenuTarget.Provider>
      </div>
    </section>
  );
}

export function MultiColumnCardDeck(props: {
  readonly threadRef: ScopedThreadRef;
  readonly surfaces: ReadonlyArray<RightPanelSurface>;
  readonly allCards: ReadonlyArray<MultiColumnCard>;
  readonly visibleCards: ReadonlyArray<MultiColumnCard>;
  readonly mountedCards: ReadonlyArray<MultiColumnMountedCard>;
  readonly activeCardId: string | null;
  readonly focusedColumnId?: string | null | undefined;
  readonly shelfActive: boolean;
  readonly compactSheet: boolean;
  readonly sheetOpen: boolean;
  readonly externalDndContext?: boolean | undefined;
  readonly visualOrderById?: ReadonlyMap<string, number> | undefined;
  readonly totalVisibleColumns?: number | undefined;
  readonly groupMode?: boolean | undefined;
  readonly maximizedColumnId?: string | null | undefined;
  readonly canSettleGroupThread?: boolean | undefined;
  readonly canEditGroupThread?: boolean | undefined;
  readonly layoutRevision?: number | undefined;
  readonly previewServerEpoch: string | null;
  readonly previewSessions: Readonly<Record<string, PreviewSessionSnapshot>>;
  readonly desktopByTabId: Readonly<Record<string, DesktopPreviewOverlay>>;
  readonly terminalLabelsById: ReadonlyMap<string, string>;
  readonly addMenuProps?: MultiColumnAddMenuProps | undefined;
  readonly onCloseSheet?: (() => void) | undefined;
  readonly onFocusCard: (card: MultiColumnCard) => void;
  readonly onSelectContainerSurface: (card: MultiColumnCard, surface: RightPanelSurface) => void;
  readonly onCloseSingleSurface: (surface: RightPanelSurface) => void;
  readonly onMinimizeCard: (card: MultiColumnCard) => void;
  readonly onCloseCard: (card: MultiColumnCard) => void;
  readonly onToggleMaximizeCard?: ((cardId: string) => void) | undefined;
  readonly onHideGroupThreadCard?: ((card: MultiColumnCard) => void) | undefined;
  readonly onSettleGroupThreadCard?: ((card: MultiColumnCard) => void) | undefined;
  readonly onReopenGroupThreadCard?: ((card: MultiColumnCard) => void) | undefined;
  readonly onRemoveGroupThreadFromGroup?: ((card: MultiColumnCard) => void) | undefined;
  readonly onReorderSurfaces: (orderedSurfaceIds: readonly string[]) => void;
  readonly renderSurface: (input: {
    readonly card: MultiColumnCard;
    readonly active: boolean;
    readonly hidden: boolean;
    readonly parked?: boolean | undefined;
    readonly threadRef?: ScopedThreadRef | undefined;
    readonly layoutVersion: string;
  }) => ReactNode;
}) {
  const gt = useGT();
  const view = useOwnerWindow();
  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 6 },
    }),
  );

  // Route desktop Electron <webview> guest pointer/focus events (hosted outside the card DOM)
  // back to the owning preview card so forwarded find, zoom, and address-bar actions follow focus.
  const handleGuestInteraction = useEffectEvent((event: Event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const runtimeTabId = target.closest("[data-preview-tab]")?.getAttribute("data-preview-tab");
    if (!runtimeTabId) return;
    const owningCard = props.visibleCards.find(
      (card) =>
        card.surface.kind === "preview" &&
        card.surface.resourceId !== null &&
        previewRuntimeTabId(props.threadRef, props.previewServerEpoch, card.surface.resourceId) ===
          runtimeTabId,
    );
    if (owningCard && owningCard.id !== props.activeCardId) {
      props.onFocusCard(owningCard);
    }
  });

  const handleSheetEscape = useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== "Escape" || event.repeat || event.defaultPrevented) return;
    if (view.document.querySelector('[role="menu"], [data-base-ui-portal] [data-open]')) return;
    props.onCloseSheet?.();
  });

  const hasVisiblePreviewCard = props.visibleCards.some(
    (card) => card.surface.kind === "preview" && card.surface.resourceId !== undefined,
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes document capture events to route out-of-tree Electron webview clicks/focus to the owning card
  useEffect(() => {
    if (!hasVisiblePreviewCard) return;
    view.document.addEventListener("pointerdown", handleGuestInteraction, true);
    view.document.addEventListener("focusin", handleGuestInteraction, true);
    return () => {
      view.document.removeEventListener("pointerdown", handleGuestInteraction, true);
      view.document.removeEventListener("focusin", handleGuestInteraction, true);
    };
  }, [hasVisiblePreviewCard, view]);

  const sheetDismissActive =
    props.compactSheet && props.sheetOpen && props.onCloseSheet !== undefined;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes Escape key dismissal while the responsive narrow sheet is open
  useEffect(() => {
    if (!sheetDismissActive) return;
    view.addEventListener("keydown", handleSheetEscape);
    return () => {
      view.removeEventListener("keydown", handleSheetEscape);
    };
  }, [sheetDismissActive, view]);

  if (props.mountedCards.length === 0 && !(props.compactSheet && props.sheetOpen)) return null;

  const visibleCardIds = props.visibleCards.map((card) => card.id);
  const totalVisibleColumns = props.totalVisibleColumns ?? 1 + props.visibleCards.length;
  const fallbackOrderById = new Map<string, number>(
    props.visibleCards.map((card, index) => [card.id, index + 1]),
  );
  const visualOrderById = props.visualOrderById ?? fallbackOrderById;
  const maximizedColumnId = props.compactSheet ? null : (props.maximizedColumnId ?? null);
  const groupMode = props.groupMode === true && !props.compactSheet;
  // Keep mounted card DOM order fixed by card ID and apply visual order with CSS so
  // reordering, minimizing, maximizing, or crossing the narrow-sheet breakpoint never moves an App iframe in the DOM.
  const stableMountedCards = [...props.mountedCards].toSorted((left, right) =>
    left.card.id < right.card.id ? -1 : left.card.id > right.card.id ? 1 : 0,
  );
  const layoutVersion = `${props.compactSheet ? "sheet" : props.shelfActive ? "shelf" : "plain"}:${maximizedColumnId ?? ""}:${visibleCardIds.join(",")}:${props.layoutRevision ?? 0}`;

  const handleDragEnd = (event: DragEndEvent) => {
    const overId = event.over?.id;
    if (typeof overId !== "string" || typeof event.active.id !== "string") return;
    const orderedIds = reorderMultiColumnSurfaces(
      props.surfaces,
      props.visibleCards,
      event.active.id,
      overId,
    );
    if (orderedIds) props.onReorderSurfaces(orderedIds);
  };

  const deckCards = (
    <div
      data-multi-column-deck=""
      className={
        props.compactSheet ? "flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden" : "contents"
      }
    >
      {stableMountedCards.map(({ card, hidden, parked, threadRef: mountedThreadRef }) => {
        const isMaximized = maximizedColumnId === card.id;
        const hiddenByMaximize = maximizedColumnId !== null && !isMaximized;
        const visualOrder =
          hidden || hiddenByMaximize || props.compactSheet
            ? undefined
            : visualOrderById.get(card.id);
        return (
          <MultiColumnCardFrame
            key={card.id}
            threadRef={mountedThreadRef ?? props.threadRef}
            card={card}
            hidden={hidden}
            parked={parked === true}
            hiddenByMaximize={hiddenByMaximize}
            isMaximized={isMaximized}
            groupMode={groupMode}
            totalVisibleColumns={totalVisibleColumns}
            compactSheet={props.compactSheet}
            visualOrder={visualOrder}
            active={!hidden && !hiddenByMaximize && card.id === props.activeCardId}
            focused={
              !hidden &&
              !hiddenByMaximize &&
              (props.focusedColumnId !== undefined
                ? card.id === props.focusedColumnId
                : card.id === props.activeCardId)
            }
            layoutVersion={layoutVersion}
            previewSessions={props.previewSessions}
            desktopByTabId={props.desktopByTabId}
            terminalLabelsById={props.terminalLabelsById}
            canSettleGroupThread={props.canSettleGroupThread ?? true}
            canEditGroupThread={props.canEditGroupThread ?? true}
            onFocus={props.onFocusCard}
            onSelectContainerSurface={props.onSelectContainerSurface}
            onCloseSingleSurface={props.onCloseSingleSurface}
            onMinimize={props.onMinimizeCard}
            onClose={props.onCloseCard}
            onToggleMaximize={props.onToggleMaximizeCard}
            onHideGroupThread={props.onHideGroupThreadCard}
            onSettleGroupThread={props.onSettleGroupThreadCard}
            onReopenGroupThread={props.onReopenGroupThreadCard}
            onRemoveGroupThreadFromGroup={props.onRemoveGroupThreadFromGroup}
            renderSurface={props.renderSurface}
          />
        );
      })}
    </div>
  );

  return (
    <div
      data-multi-column-sheet-frame={
        props.compactSheet ? (props.sheetOpen ? "open" : "closed") : "cards"
      }
      role={props.compactSheet && props.sheetOpen ? "dialog" : undefined}
      aria-label={props.compactSheet && props.sheetOpen ? gt`Workspace panel` : undefined}
      hidden={props.compactSheet && !props.sheetOpen}
      className={
        props.compactSheet
          ? props.sheetOpen
            ? "fixed inset-y-0 right-0 z-(--z-sheet) flex w-[min(42vw,28rem)] min-w-80 max-w-[28rem] flex-col border-l border-border bg-background shadow-lg max-[760px]:w-[min(88vw,24rem)] max-[760px]:min-w-0 wco:mt-(--workspace-topbar-height) wco:h-[calc(100%-var(--workspace-topbar-height))] [-webkit-app-region:no-drag]"
            : "hidden"
          : "contents"
      }
    >
      {props.compactSheet && props.sheetOpen ? (
        <div
          data-multi-column-sheet-header=""
          className="flex h-10 min-h-10 shrink-0 items-center gap-1 border-b border-border/60 px-2"
        >
          <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {props.allCards.map((card) => (
              <MultiColumnCompactSheetTab
                key={card.id}
                threadRef={props.threadRef}
                card={card}
                active={card.id === props.activeCardId}
                previewSessions={props.previewSessions}
                desktopByTabId={props.desktopByTabId}
                terminalLabelsById={props.terminalLabelsById}
                onActivate={props.onFocusCard}
                onClose={props.onCloseCard}
              />
            ))}
          </div>
          <div className="flex shrink-0 items-center gap-0.5">
            {props.addMenuProps ? (
              <MultiColumnAddMenu
                {...props.addMenuProps}
                enforceQuotas={false}
                compactTrigger={props.allCards.length > 0}
              />
            ) : null}
            {props.onCloseSheet ? (
              <Button
                variant="ghost-muted"
                size="icon-xs"
                aria-label={gt`Close`}
                onClick={props.onCloseSheet}
              >
                <XIcon />
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}

      {props.externalDndContext ? (
        deckCards
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          modifiers={DRAG_MODIFIERS}
          onDragEnd={handleDragEnd}
        >
          <SortableContext items={visibleCardIds} strategy={horizontalListSortingStrategy}>
            {deckCards}
          </SortableContext>
        </DndContext>
      )}

      {props.compactSheet && props.sheetOpen && props.visibleCards.length === 0 ? (
        <div
          data-multi-column-sheet-empty=""
          className="grid flex-1 place-items-center p-6 text-center text-sm text-muted-foreground"
        >
          <T>Workspace panel</T>
        </div>
      ) : null}
    </div>
  );
}
