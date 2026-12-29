/**
 * [INPUT]: Mounted and minimizing cards, responsive sheet state, focused card IDs, column drag handles, preview metadata and card lifecycle callbacks.
 * [OUTPUT]: Resizable cards with persistent controls, live shelved content, merged Base and Open Artifact headers and a narrow-screen sheet.
 * [POS]: Hosts tool cards and the responsive narrow-screen sheet beside a conversation when Labs Multi-column workspace layout is selected.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useDraggable } from "@dnd-kit/core";
import { useCombinedRefs } from "@dnd-kit/utilities";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { AuthPreviewOperateScope } from "@t3tools/contracts/auth";
import {
  BOTTEGA_BASE_APP_ID,
  baseTableFromRoute,
  type BaseHeaderInsets,
} from "@t3tools/contracts/bottega";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { PreviewSessionSnapshot } from "@t3tools/contracts/preview";
import { T, useGT, useMessages } from "gt-react";
import { GripVerticalIcon, MinusIcon, XIcon } from "lucide-react";
import {
  use,
  useEffect,
  useEffectEvent,
  useState,
  type ComponentProps,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";

import { AppPanelTabExtras, AppPanelTabMenu } from "~/bottega/apps/appNavigation";
import { AppPanelTabProblem } from "~/bottega/apps/AppProblem";
import {
  MultiColumnBaseCardCloseContext,
  MultiColumnBaseCardContext,
  MultiColumnBaseCardHeaderHoverContext,
} from "~/bottega/apps/baseCardContext";
import { appPanelRouteKey, useAppPanelRoutes } from "~/bottega/apps/routes/appPanelRoutes";
import {
  MultiColumnArtifactCardContext,
  type MultiColumnArtifactCardContextValue,
  type MultiColumnArtifactHeaderInsets,
} from "~/bottega/artifacts/artifactCardContext";
import {
  MULTI_COLUMN_HEADER_DIM_ATTR,
  MultiColumnCardActions,
  useMultiColumnHeaderStage,
} from "./MultiColumnCardActions";
import {
  CardTitleActionTarget,
  PreviewMenuTarget,
  PreviewReleaseOverflowContext,
} from "~/bottega/panel/PreviewControlMenu";
import { usePreviewAvailable, useRendersServerTabNatively } from "~/browser/previewRuntime";
import { previewRuntimeTabId } from "~/browser/previewRuntimeTabId";
import { HiddenThreadContext } from "~/components/chat/backgroundThread";
import { Button } from "~/components/ui/button";
import { Menu, MenuItem, MenuPopup } from "~/components/ui/menu";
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
import { SHELF_FLIGHT_CLASS, SHELF_FLIGHT_ID } from "./multiColumnShelfMotion";
import { type MultiColumnCard, type MultiColumnMountedCard } from "./multiColumnDeck.logic";
import { multiColumnCardGridColumn } from "./multiColumnResize.logic";
import {
  resolveCardDisplay,
  resolveContainerChildLabel,
  useCardArtifactInfo,
  useCardThreadShell,
} from "./multiColumnSurfaceMeta";

const MERGED_BASE_HEADER_INSETS: BaseHeaderInsets = { left: 36, right: 94, height: 38 };
const MERGED_ARTIFACT_HEADER_INSETS: MultiColumnArtifactHeaderInsets = {
  insetLeft: 30,
  insetRight: 88,
  toolbarHeight: 38,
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

// Keep a visited card's live editor and scroll position. Do not mount a new surface just for the shelf.
function MultiColumnCardSlot({
  minimized,
  ...props
}: Omit<ComponentProps<typeof MultiColumnCardFrame>, "onLanded"> & { minimized: boolean }) {
  const visibility = props.hidden || props.hiddenByMaximize ? "hidden" : "visible";
  const [phase, setPhase] = useState<"hidden" | "visible" | "minimized">(visibility);
  const leaving = minimized && phase === "visible" && !props.hiddenByMaximize;
  const landed = minimized && phase === "minimized";
  if (!leaving && !landed && phase !== visibility) setPhase(visibility);
  const retain = props.card.category === "app" || landed;
  if (minimized && !leaving && !retain) return null;
  return <MultiColumnCardFrame {...props} onLanded={leaving ? setPhase : undefined} />;
}

function MultiColumnCardFrame(props: {
  readonly onLanded?: ((phase: "minimized") => void) | undefined;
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
  readonly onFocus: (card: MultiColumnCard) => void;
  readonly onSelectContainerSurface: (card: MultiColumnCard, surface: RightPanelSurface) => void;
  readonly onCloseSingleSurface: (surface: RightPanelSurface) => void;
  readonly onMinimize: (card: MultiColumnCard) => void;
  readonly onClose: (card: MultiColumnCard) => void;
  readonly onToggleMaximize?: ((cardId: string) => void) | undefined;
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
  const [mergedHeaderEl, setMergedHeaderEl] = useState<HTMLDivElement | null>(null);
  const [mergedLeftEl, setMergedLeftEl] = useState<HTMLDivElement | null>(null);
  const [mergedRightEl, setMergedRightEl] = useState<HTMLDivElement | null>(null);
  const [measuredHeader, setMeasuredHeader] = useState<{
    readonly left: number;
    readonly right: number;
    readonly height: number;
  } | null>(null);
  const [serverControlledTabId, setServerControlledTabId] = useState<string | null>(null);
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

  const [titleActionTarget, setTitleActionTarget] = useState<HTMLDivElement | null>(null);
  const [headerEl, setHeaderEl] = useState<HTMLDivElement | null>(null);
  const [cardSectionEl, setCardSectionEl] = useState<HTMLElement | null>(null);
  const [contextMenuOpen, setContextMenuOpen] = useState(false);
  const [hostOverlayHovered, setHostOverlayHovered] = useState(false);
  const [guestHeaderHovered, setGuestHeaderHovered] = useState(false);
  const [narrowReleaseControl, setNarrowReleaseControl] = useState<{
    readonly onRelease: (() => void) | null;
  }>({ onRelease: null });
  const ownerWindow = useOwnerWindow();
  const fullTitle = `${display.typeLabel} / ${display.title}`;
  const CardIcon = display.icon;
  const parentHiddenThread = use(HiddenThreadContext);
  const leaving = !!props.onLanded;
  const effectivelyHidden = (props.hidden && !leaving) || props.hiddenByMaximize;
  const showDragHandle =
    !props.compactSheet && !props.isMaximized && props.totalVisibleColumns >= 2;
  const canToggleMaximize =
    !props.compactSheet &&
    props.onToggleMaximize !== undefined &&
    (props.isMaximized || props.totalVisibleColumns >= 2);
  const headerStage = useMultiColumnHeaderStage(cardSectionEl, {
    disabled: effectivelyHidden || props.compactSheet,
    isMaximized: props.isMaximized,
  });
  const isNarrowHeader = headerStage === "narrow";

  const { attributes, listeners, setNodeRef, node } = useDraggable({
    id: props.card.id,
    disabled: leaving || effectivelyHidden || !showDragHandle,
  });
  const sectionRef = useCombinedRefs<HTMLElement | null>(setNodeRef, setCardSectionEl);

  // The parent canvas starts the animation in its layout effect.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- deactivate the surface when its Web Animation ends or is cancelled
  useEffect(() => {
    const finish = props.onLanded;
    if (!finish) return;
    const flight = node.current
      ?.getAnimations()
      .find((animation) => animation.id === SHELF_FLIGHT_ID);
    let active = true;
    const release = () => {
      if (active) finish("minimized");
    };
    void Promise.resolve(flight?.finished).then(release, release);
    return () => {
      active = false;
    };
  }, [node, props.onLanded]);

  const activePanelArea =
    props.active && !effectivelyHidden ? workspaceAreaProps("panel", 4, fullTitle) : null;
  const showContainerChildren =
    !effectivelyHidden && props.card.container && props.card.surfaces.length > 1;
  const appSurface = props.card.surface.kind === "app" ? props.card.surface : null;
  const isBaseCard = appSurface?.appId === BOTTEGA_BASE_APP_ID;
  const baseRouteKey =
    isBaseCard && appSurface
      ? appPanelRouteKey(scopedThreadKey(props.threadRef), appSurface.id)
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
      // The absolute header positions both controls. Shelf transforms must not shrink the insets.
      const { offsetWidth: width, offsetHeight: height } = mergedHeaderEl;
      if (!height || !width) return;
      const left =
        mergedLeftEl.offsetWidth > 0 ? mergedLeftEl.offsetLeft + mergedLeftEl.offsetWidth : 0;
      const right = width - mergedRightEl.offsetLeft;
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

  const isCardFocused = props.focused || props.totalVisibleColumns <= 1;
  const isStreamedServerArtifact =
    isMergedArtifactCard && artifactSnapshot?.runtime === "server" && !nativeServerArtifact;
  const canSyncMergedHover = usesMergedHeader && !effectivelyHidden && !isCardFocused;
  const effectiveHostOverlayHovered = canSyncMergedHover && hostOverlayHovered;
  const effectiveGuestHeaderHovered = canSyncMergedHover && guestHeaderHovered;
  const mergedHeaderHovered = effectiveHostOverlayHovered || effectiveGuestHeaderHovered;

  const handleWindowBlur = useEffectEvent(() => {
    const activeEl = ownerWindow.document.activeElement;
    if (ownerWindow.document.hasFocus() && activeEl && cardSectionEl?.contains(activeEl)) {
      return;
    }
    setHostOverlayHovered(false);
    setGuestHeaderHovered(false);
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Clears cross-frame merged-header hover when the window loses focus (ignoring focus transfer into the guest iframe) so overlay controls never stay stuck active.
  useEffect(() => {
    if (!mergedHeaderHovered) return;
    ownerWindow.addEventListener("blur", handleWindowBlur);
    return () => {
      ownerWindow.removeEventListener("blur", handleWindowBlur);
    };
  }, [mergedHeaderHovered, ownerWindow]);

  const mergedBaseInsets: BaseHeaderInsets | null = isMergedBaseCard
    ? {
        ...(measuredHeader
          ? {
              left: measuredHeader.left > 0 ? measuredHeader.left + 4 : 0,
              right: measuredHeader.right + 4,
              height: measuredHeader.height,
            }
          : MERGED_BASE_HEADER_INSETS),
        focused: isCardFocused,
        headerHovered: effectiveHostOverlayHovered,
      }
    : null;
  const mergedArtifactInsets: MultiColumnArtifactHeaderInsets = measuredHeader
    ? {
        insetLeft: measuredHeader.left > 0 ? Math.max(0, measuredHeader.left - 4) : 0,
        insetRight: Math.max(0, measuredHeader.right - 4),
        toolbarHeight: measuredHeader.height,
      }
    : MERGED_ARTIFACT_HEADER_INSETS;
  const artifactCardContextValue: MultiColumnArtifactCardContextValue | null =
    isArtifactMergeCandidate
      ? {
          insets: mergedArtifactInsets,
          headerStage,
          focused: isCardFocused,
          headerHovered: isStreamedServerArtifact
            ? mergedHeaderHovered
            : effectiveHostOverlayHovered,
          hostHoverOnly: isStreamedServerArtifact,
          onServerControlChange: handleServerControlChange,
          onGuestHeaderHoverChange: setGuestHeaderHovered,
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

  const dragHandle = showDragHandle ? (
    <button
      type="button"
      {...attributes}
      {...listeners}
      data-multi-column-drag-handle={props.card.id}
      aria-label={gt`Drag to reorder ${{ title: fullTitle }}`}
      className="inline-flex size-6 shrink-0 cursor-grab items-center justify-center rounded-md text-muted-foreground/35 transition-colors group-hover/card-header:text-muted-foreground/70 hover:bg-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:outline-none active:cursor-grabbing"
    >
      <GripVerticalIcon className="size-3.5" />
    </button>
  ) : null;

  const releaseOverflowItem =
    isNarrowHeader && narrowReleaseControl.onRelease ? (
      <MenuItem onClick={narrowReleaseControl.onRelease}>
        <T>Release control</T>
      </MenuItem>
    ) : null;

  const renderCardWindowActions = (extraItems?: ReactNode) => (
    <MultiColumnCardActions
      columnId={props.card.id}
      title={fullTitle}
      columnCount={props.totalVisibleColumns}
      isMaximized={props.isMaximized}
      narrow={isNarrowHeader}
      overflowMenuItems={extraItems ?? releaseOverflowItem}
      onToggleMaximize={
        canToggleMaximize ? () => props.onToggleMaximize?.(props.card.id) : undefined
      }
      onHide={() => props.onMinimize(props.card)}
      onClose={() => props.onClose(props.card)}
    />
  );

  const cardWindowActions = renderCardWindowActions();

  return (
    <section
      ref={sectionRef}
      hidden={effectivelyHidden || leaving}
      inert={effectivelyHidden || leaving}
      aria-hidden={leaving || undefined}
      data-shelf-column={props.card.id}
      data-multi-column-card={effectivelyHidden || leaving ? undefined : props.card.id}
      data-multi-column-header-stage={
        effectivelyHidden || props.compactSheet ? undefined : headerStage
      }
      data-multi-column-card-maximized={
        !effectivelyHidden && props.isMaximized ? "true" : undefined
      }
      data-multi-column-retained-app={
        props.hidden && !props.parked && props.card.category === "app" ? props.card.id : undefined
      }
      data-multi-column-parked-app={props.parked ? props.card.id : undefined}
      data-multi-column-maximized-hidden={
        props.hiddenByMaximize && !props.hidden ? props.card.id : undefined
      }
      data-multi-column-card-category={props.card.category}
      data-multi-column-card-active={!effectivelyHidden && props.active ? "true" : "false"}
      data-multi-column-focused={
        !effectivelyHidden && !props.compactSheet ? (isCardFocused ? "true" : "false") : undefined
      }
      data-preview-panel-mode={
        effectivelyHidden ? undefined : props.compactSheet ? "sheet" : "inline"
      }
      data-workspace-panel-owner={props.groupMode ? scopedThreadKey(props.threadRef) : undefined}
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
            }
      }
      onPointerDownCapture={() => {
        if (!effectivelyHidden && (!props.active || !props.focused)) {
          setHostOverlayHovered(false);
          setGuestHeaderHovered(false);
          props.onFocus(props.card);
        }
      }}
      onFocusCapture={() => {
        if (!effectivelyHidden && (!props.active || !props.focused)) {
          setHostOverlayHovered(false);
          setGuestHeaderHovered(false);
          props.onFocus(props.card);
        }
      }}
      className={
        effectivelyHidden
          ? "hidden"
          : props.compactSheet
            ? "flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background"
            : cn(
                "flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-xl border bg-background surface-grain transition-[border-color,box-shadow] duration-150",
                MULTI_COLUMN_CARD_SUBHEADER_CLASS,
                SHELF_FLIGHT_CLASS,
                isCardFocused ? "border-border shadow-sm/10" : "border-border/80 shadow-sm/5",
                "data-column-drag:pointer-events-none data-column-drag:z-[100] data-column-drag:self-start data-column-drag:shadow-xl! data-column-drag:transition-none!",
              )
      }
    >
      {!effectivelyHidden && !props.compactSheet && !usesMergedHeader ? (
        <div
          ref={setHeaderEl}
          data-multi-column-card-header={props.card.id}
          data-multi-column-header-hovered={contextMenuOpen ? "true" : undefined}
          onDoubleClick={handleHeaderDoubleClick}
          onContextMenu={(event) => {
            event.preventDefault();
            setContextMenuOpen(true);
          }}
          className="group/card-header flex h-9.5 min-h-9.5 shrink-0 items-center gap-1 px-2.5 [-webkit-app-region:no-drag]"
        >
          {dragHandle}

          <div
            {...MULTI_COLUMN_HEADER_DIM_ATTR}
            className="flex min-w-0 flex-1 items-center gap-1 text-sm"
          >
            <div
              data-multi-column-card-title={props.card.id}
              className="inline-flex h-7 min-w-0 max-w-full items-center gap-1.5 px-1 text-sm font-medium text-foreground"
            >
              <CardIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="min-w-0 truncate" dir={textDirection(display.title)}>
                {display.title}
              </span>
            </div>
            <div
              ref={setTitleActionTarget}
              className="flex shrink-0 items-center gap-0.5 empty:hidden"
            />
          </div>

          <Menu open={contextMenuOpen} onOpenChange={setContextMenuOpen}>
            <MenuPopup
              anchor={headerEl}
              align="start"
              side="bottom"
              sideOffset={4}
              className="min-w-40"
            >
              <MenuItem onClick={() => props.onMinimize(props.card)}>
                <MinusIcon />
                <span>
                  <T>Minimize to top bar</T>
                </span>
              </MenuItem>
              <MenuItem onClick={() => props.onClose(props.card)}>
                <XIcon />
                <span>
                  <T>Close</T>
                </span>
              </MenuItem>
            </MenuPopup>
          </Menu>

          <div {...MULTI_COLUMN_HEADER_DIM_ATTR} className="flex shrink-0 items-center gap-0.5">
            {appSurface ? (
              <AppPanelTabExtras>
                <AppPanelTabMenu
                  app={appSurface}
                  surfaceId={appSurface.id}
                  threadRef={props.threadRef}
                  renderHost={({ menuButton, menuItems }) => (
                    <>
                      <div className="peer flex shrink-0 items-center gap-0.5 empty:hidden">
                        <AppPanelTabProblem
                          app={appSurface}
                          surfaceId={appSurface.id}
                          threadRef={props.threadRef}
                        />
                        {!isNarrowHeader ? menuButton : null}
                      </div>
                      <span
                        aria-hidden
                        className="mx-0.5 hidden h-3.5 w-px shrink-0 bg-border/80 peer-has-[button,a,[role='button']]:block"
                      />
                      {renderCardWindowActions(isNarrowHeader ? menuItems : undefined)}
                    </>
                  )}
                />
              </AppPanelTabExtras>
            ) : (
              <>
                <div className="peer flex shrink-0 items-center gap-0.5 empty:hidden">
                  <div
                    ref={setPreviewMenuTarget}
                    className="flex shrink-0 items-center gap-0.5 empty:hidden"
                  />
                </div>
                <span
                  aria-hidden
                  className="mx-0.5 hidden h-3.5 w-px shrink-0 bg-border/80 peer-has-[button,a,[role='button']]:block"
                />
                {cardWindowActions}
              </>
            )}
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
        onPointerMove={(event) => {
          if (
            !isMergedArtifactCard ||
            artifactSnapshot?.runtime !== "server" ||
            nativeServerArtifact
          ) {
            return;
          }
          if (!canSyncMergedHover) {
            if (guestHeaderHovered) setGuestHeaderHovered(false);
            return;
          }
          const rect = event.currentTarget.getBoundingClientRect();
          const inTopBand =
            event.clientY >= rect.top &&
            event.clientY <= rect.top + mergedArtifactInsets.toolbarHeight;
          setGuestHeaderHovered((current) => (current === inTopBand ? current : inTopBand));
        }}
        onPointerLeave={() => {
          if (
            isMergedArtifactCard &&
            artifactSnapshot?.runtime === "server" &&
            !nativeServerArtifact
          ) {
            setGuestHeaderHovered(false);
          }
        }}
        className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
      >
        {!effectivelyHidden && isMergedBaseCard && appSurface ? (
          <div
            ref={setMergedHeaderEl}
            data-multi-column-card-header={props.card.id}
            data-multi-column-merged-header="base"
            data-multi-column-header-hovered={mergedHeaderHovered ? "true" : undefined}
            className="group/card-header pointer-events-none absolute inset-x-0 top-0 z-20 flex h-9.5 items-center justify-between px-2.5"
          >
            <div
              ref={setMergedLeftEl}
              onPointerEnter={() => {
                if (canSyncMergedHover) setHostOverlayHovered(true);
              }}
              onPointerLeave={() => setHostOverlayHovered(false)}
              className="pointer-events-auto flex shrink-0 items-center"
            >
              {dragHandle}
            </div>
            <div
              ref={setMergedRightEl}
              {...MULTI_COLUMN_HEADER_DIM_ATTR}
              onPointerEnter={() => {
                if (canSyncMergedHover) setHostOverlayHovered(true);
              }}
              onPointerLeave={() => setHostOverlayHovered(false)}
              className="pointer-events-auto flex shrink-0 items-center gap-0.5"
            >
              <AppPanelTabExtras>
                <AppPanelTabMenu
                  app={appSurface}
                  surfaceId={appSurface.id}
                  threadRef={props.threadRef}
                  onClose={isNarrowHeader ? undefined : () => props.onClose(props.card)}
                  renderHost={({ menuButton, menuItems }) => (
                    <>
                      <div className="peer flex shrink-0 items-center gap-0.5 empty:hidden">
                        <AppPanelTabProblem
                          app={appSurface}
                          surfaceId={appSurface.id}
                          threadRef={props.threadRef}
                        />
                        {!baseHasTable && !isNarrowHeader ? menuButton : null}
                      </div>
                      <span
                        aria-hidden
                        className="mx-0.5 hidden h-3.5 w-px shrink-0 bg-border/80 peer-has-[button,a,[role='button']]:block"
                      />
                      {renderCardWindowActions(
                        !baseHasTable && isNarrowHeader ? menuItems : undefined,
                      )}
                    </>
                  )}
                />
              </AppPanelTabExtras>
            </div>
          </div>
        ) : null}
        {!effectivelyHidden && isMergedArtifactCard ? (
          <div
            ref={setMergedHeaderEl}
            data-multi-column-card-header={props.card.id}
            data-multi-column-merged-header="artifact"
            data-multi-column-header-hovered={mergedHeaderHovered ? "true" : undefined}
            className="group/card-header pointer-events-none absolute inset-x-0 top-0 z-[35] flex h-9.5 items-center justify-between px-2.5"
          >
            <div
              ref={setMergedLeftEl}
              onPointerEnter={() => {
                if (canSyncMergedHover) setHostOverlayHovered(true);
              }}
              onPointerLeave={() => setHostOverlayHovered(false)}
              className="pointer-events-auto flex shrink-0 items-center"
            >
              {dragHandle}
            </div>
            <div
              ref={setMergedRightEl}
              {...MULTI_COLUMN_HEADER_DIM_ATTR}
              onPointerEnter={() => {
                if (canSyncMergedHover) setHostOverlayHovered(true);
              }}
              onPointerLeave={() => setHostOverlayHovered(false)}
              className="pointer-events-auto flex shrink-0 items-center gap-0.5"
            >
              <div
                ref={setPreviewMenuTarget}
                className="flex shrink-0 items-center gap-0.5 empty:hidden"
              />
              {!isNarrowHeader ? (
                <span aria-hidden className="mx-0.5 h-3.5 w-px shrink-0 bg-border/80" />
              ) : null}
              {cardWindowActions}
            </div>
          </div>
        ) : null}
        <PreviewReleaseOverflowContext.Provider
          value={isNarrowHeader ? setNarrowReleaseControl : null}
        >
          <PreviewMenuTarget.Provider value={isNarrowHeader ? null : previewMenuTarget}>
            <CardTitleActionTarget.Provider
              value={props.compactSheet ? previewMenuTarget : titleActionTarget}
            >
              <MultiColumnBaseCardContext.Provider value={mergedBaseInsets}>
                <MultiColumnBaseCardCloseContext.Provider
                  value={isBaseCard ? () => props.onClose(props.card) : null}
                >
                  <MultiColumnBaseCardHeaderHoverContext.Provider
                    value={isBaseCard ? setGuestHeaderHovered : null}
                  >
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
                  </MultiColumnBaseCardHeaderHoverContext.Provider>
                </MultiColumnBaseCardCloseContext.Provider>
              </MultiColumnBaseCardContext.Provider>
            </CardTitleActionTarget.Provider>
          </PreviewMenuTarget.Provider>
        </PreviewReleaseOverflowContext.Provider>
      </div>
    </section>
  );
}

export function MultiColumnCardDeck(props: {
  readonly threadRef: ScopedThreadRef;
  readonly allCards: ReadonlyArray<MultiColumnCard>;
  readonly visibleCards: ReadonlyArray<MultiColumnCard>;
  readonly minimizedCards: ReadonlyArray<MultiColumnCard>;
  readonly mountedCards: ReadonlyArray<MultiColumnMountedCard>;
  readonly activeCardId: string | null;
  readonly focusedColumnId?: string | null | undefined;
  readonly shelfActive: boolean;
  readonly compactSheet: boolean;
  readonly sheetOpen: boolean;
  readonly visualOrderById?: ReadonlyMap<string, number> | undefined;
  readonly totalVisibleColumns?: number | undefined;
  readonly groupMode?: boolean | undefined;
  readonly maximizedColumnId?: string | null | undefined;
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
    // Each group member can have an active preview, but only one owns window commands.
    if (
      owningCard &&
      (owningCard.id !== props.activeCardId ||
        (props.groupMode && owningCard.id !== props.focusedColumnId))
    ) {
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

  if (
    props.mountedCards.length === 0 &&
    props.minimizedCards.length === 0 &&
    !(props.compactSheet && props.sheetOpen)
  )
    return null;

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
  const minimizedIds = new Set(props.minimizedCards.map((card) => card.id));
  const stableMountedCards: MultiColumnMountedCard[] = [...props.mountedCards];
  for (const card of props.minimizedCards) {
    if (card.category !== "app") stableMountedCards.push({ card, hidden: true });
  }
  stableMountedCards.sort((left, right) =>
    left.card.id < right.card.id ? -1 : left.card.id > right.card.id ? 1 : 0,
  );
  const layoutVersion = `${props.compactSheet ? "sheet" : props.shelfActive ? "shelf" : "plain"}:${maximizedColumnId ?? ""}:${visibleCardIds.join(",")}:${props.layoutRevision ?? 0}`;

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
          <MultiColumnCardSlot
            key={card.id}
            minimized={minimizedIds.has(card.id)}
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
            onFocus={props.onFocusCard}
            onSelectContainerSurface={props.onSelectContainerSurface}
            onCloseSingleSurface={props.onCloseSingleSurface}
            onMinimize={props.onMinimizeCard}
            onClose={props.onCloseCard}
            onToggleMaximize={props.onToggleMaximizeCard}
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

      {deckCards}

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
