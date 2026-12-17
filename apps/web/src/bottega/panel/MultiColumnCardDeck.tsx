/**
 * [INPUT]: Mounted MultiColumnCards (visible + hidden retained Apps), responsive sheet state, active card ID, preview metadata, and card lifecycle callbacks.
 * [OUTPUT]: MultiColumnCardDeck rendering equal-width draggable rounded cards on desktop widths and a single-panel overlay sheet on narrow widths under one stable DOM host so App iframes never reload across breakpoints.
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
import type { PreviewSessionSnapshot, ScopedThreadRef } from "@t3tools/contracts";
import { T, useGT, useMessages } from "gt-react";
import { GripVerticalIcon, MinusIcon, XIcon } from "lucide-react";
import { useEffect, useEffectEvent, useState, type ReactNode } from "react";

import { AppPanelTabExtras, AppPanelTabMenu } from "~/bottega/apps/appNavigation";
import { AppPanelTabProblem } from "~/bottega/apps/AppProblem";
import { PreviewMenuTarget } from "~/bottega/panel/PreviewControlMenu";
import { previewRuntimeTabId } from "~/browser/previewRuntimeTabId";
import { Button } from "~/components/ui/button";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { useOwnerWindow } from "~/lib/ownerWindow";
import { cn } from "~/lib/utils";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import type { DesktopPreviewOverlay } from "~/previewStateStore";
import type { RightPanelSurface } from "~/rightPanelStore";
import { textDirection } from "~/textDirection";

import { MultiColumnAddMenu, type MultiColumnAddMenuProps } from "./MultiColumnAddMenu";
import {
  reorderMultiColumnSurfaces,
  type MultiColumnCard,
  type MultiColumnMountedCard,
} from "./multiColumnDeck.logic";
import {
  resolveCardDisplay,
  resolveContainerChildLabel,
  useCardArtifactInfo,
  useCardThreadShell,
} from "./multiColumnSurfaceMeta";

const DRAG_MODIFIERS = [restrictToHorizontalAxis];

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
  readonly compactSheet: boolean;
  readonly visualOrder: number | undefined;
  readonly active: boolean;
  readonly layoutVersion: string;
  readonly previewSessions: Readonly<Record<string, PreviewSessionSnapshot>>;
  readonly desktopByTabId: Readonly<Record<string, DesktopPreviewOverlay>>;
  readonly terminalLabelsById: ReadonlyMap<string, string>;
  readonly onFocus: (card: MultiColumnCard) => void;
  readonly onSelectContainerSurface: (card: MultiColumnCard, surface: RightPanelSurface) => void;
  readonly onCloseSingleSurface: (surface: RightPanelSurface) => void;
  readonly onMinimize: (card: MultiColumnCard) => void;
  readonly onClose: (card: MultiColumnCard) => void;
  readonly renderSurface: (input: {
    readonly card: MultiColumnCard;
    readonly active: boolean;
    readonly hidden: boolean;
    readonly layoutVersion: string;
  }) => ReactNode;
}) {
  const gt = useGT();
  const messages = useMessages();
  const [previewMenuTarget, setPreviewMenuTarget] = useState<HTMLDivElement | null>(null);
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

  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: props.card.id,
    disabled: props.hidden || props.compactSheet,
  });

  const fullTitle = `${display.typeLabel} / ${display.title}`;
  const activePanelArea =
    props.active && !props.hidden ? workspaceAreaProps("panel", 4, fullTitle) : null;
  const showContainerChildren =
    !props.hidden && props.card.container && props.card.surfaces.length > 1;

  return (
    <section
      ref={setNodeRef}
      hidden={props.hidden}
      data-multi-column-card={props.hidden ? undefined : props.card.id}
      data-multi-column-retained-app={props.hidden ? props.card.id : undefined}
      data-multi-column-card-category={props.card.category}
      data-multi-column-card-active={!props.hidden && props.active ? "true" : "false"}
      data-preview-panel-mode={props.hidden ? undefined : props.compactSheet ? "sheet" : "inline"}
      data-workspace-focus-key={
        props.hidden ? undefined : `panel:${props.threadRef.environmentId}:${props.card.id}`
      }
      {...(activePanelArea ?? { "aria-label": fullTitle })}
      style={
        props.hidden || props.compactSheet
          ? undefined
          : {
              order: props.visualOrder,
              transform: CSS.Translate.toString(transform),
              transition,
            }
      }
      onPointerDownCapture={() => {
        if (!props.hidden && !props.active) props.onFocus(props.card);
      }}
      onFocusCapture={() => {
        if (!props.hidden && !props.active) props.onFocus(props.card);
      }}
      className={
        props.hidden
          ? "hidden"
          : props.compactSheet
            ? "flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background"
            : cn(
                "flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-xl border bg-background shadow-xs/5",
                props.active ? "border-border" : "border-border/75",
                isDragging && "z-20 opacity-90 shadow-md",
              )
      }
    >
      {!props.hidden && !props.compactSheet ? (
        <div
          data-multi-column-card-header={props.card.id}
          className="flex h-10 min-h-10 shrink-0 items-center gap-1.5 border-b border-border/60 px-2.5"
        >
          <button
            type="button"
            {...attributes}
            {...listeners}
            data-multi-column-drag-handle={props.card.id}
            aria-label={gt`Drag to reorder ${{ title: fullTitle }}`}
            className="inline-flex size-6 shrink-0 cursor-grab items-center justify-center rounded-md text-muted-foreground/70 transition-colors hover:bg-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:outline-none active:cursor-grabbing"
          >
            <GripVerticalIcon className="size-3.5" />
          </button>

          <div className="flex min-w-0 flex-1 items-center gap-1.5 truncate text-sm">
            <span className="shrink-0 font-medium text-foreground">{display.typeLabel}</span>
            <span aria-hidden className="shrink-0 text-muted-foreground/50">
              /
            </span>
            <span
              className="min-w-0 truncate text-muted-foreground"
              dir={textDirection(display.title)}
            >
              {display.title}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-0.5">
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
            <div ref={setPreviewMenuTarget} className="flex shrink-0 empty:hidden" />
            <SharedTooltipTrigger
              label={gt`Minimize`}
              side="bottom"
              render={
                <Button
                  variant="ghost-muted"
                  size="icon-xs"
                  aria-label={gt`Minimize ${{ title: fullTitle }}`}
                  onClick={() => props.onMinimize(props.card)}
                >
                  <MinusIcon />
                </Button>
              }
            />
            <SharedTooltipTrigger
              label={gt`Close`}
              side="bottom"
              render={
                <Button
                  variant="ghost-muted"
                  size="icon-xs"
                  aria-label={gt`Close ${{ title: fullTitle }}`}
                  onClick={() => props.onClose(props.card)}
                >
                  <XIcon />
                </Button>
              }
            />
          </div>
        </div>
      ) : null}

      {!props.hidden && props.compactSheet && props.card.surface.kind === "app" ? (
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
      {!props.hidden && props.compactSheet && props.card.surface.kind !== "app" ? (
        <div
          ref={setPreviewMenuTarget}
          className="flex shrink-0 items-center justify-end border-b border-border/50 px-2 py-1 empty:hidden"
        />
      ) : null}

      {showContainerChildren ? (
        <div
          data-multi-column-container-tabs={props.card.id}
          className="flex h-8 min-h-8 shrink-0 items-center gap-1 overflow-x-auto border-b border-border/50 bg-muted/25 px-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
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
        className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
      >
        <PreviewMenuTarget.Provider value={previewMenuTarget}>
          {props.renderSurface({
            card: props.card,
            active: props.active && !props.hidden,
            hidden: props.hidden,
            layoutVersion: props.layoutVersion,
          })}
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
  readonly shelfActive: boolean;
  readonly compactSheet: boolean;
  readonly sheetOpen: boolean;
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
  readonly onReorderSurfaces: (orderedSurfaceIds: readonly string[]) => void;
  readonly renderSurface: (input: {
    readonly card: MultiColumnCard;
    readonly active: boolean;
    readonly hidden: boolean;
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
  const visibleOrderById = new Map<string, number>(
    props.visibleCards.map((card, index) => [card.id, index + 1]),
  );
  // Keep mounted card DOM order fixed by card ID and apply visual order with CSS so
  // reordering, minimizing, or crossing the narrow-sheet breakpoint never moves an App iframe in the DOM.
  const stableMountedCards = [...props.mountedCards].toSorted((left, right) =>
    left.card.id < right.card.id ? -1 : left.card.id > right.card.id ? 1 : 0,
  );
  const layoutVersion = `${props.compactSheet ? "sheet" : props.shelfActive ? "shelf" : "plain"}:${visibleCardIds.join(",")}`;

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

      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        modifiers={DRAG_MODIFIERS}
        onDragEnd={handleDragEnd}
      >
        <SortableContext items={visibleCardIds} strategy={horizontalListSortingStrategy}>
          <div
            data-multi-column-deck=""
            className={
              props.compactSheet
                ? "flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
                : "contents"
            }
          >
            {stableMountedCards.map(({ card, hidden }) => (
              <MultiColumnCardFrame
                key={card.id}
                threadRef={props.threadRef}
                card={card}
                hidden={hidden}
                compactSheet={props.compactSheet}
                visualOrder={
                  hidden || props.compactSheet ? undefined : visibleOrderById.get(card.id)
                }
                active={!hidden && card.id === props.activeCardId}
                layoutVersion={layoutVersion}
                previewSessions={props.previewSessions}
                desktopByTabId={props.desktopByTabId}
                terminalLabelsById={props.terminalLabelsById}
                onFocus={props.onFocusCard}
                onSelectContainerSurface={props.onSelectContainerSurface}
                onCloseSingleSurface={props.onCloseSingleSurface}
                onMinimize={props.onMinimizeCard}
                onClose={props.onCloseCard}
                renderSurface={props.renderSurface}
              />
            ))}
          </div>
        </SortableContext>
      </DndContext>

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
