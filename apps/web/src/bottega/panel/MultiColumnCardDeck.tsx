/**
 * [INPUT]: Mounted MultiColumnCards (visible + hidden retained Apps), active card ID, preview metadata, and card lifecycle callbacks.
 * [OUTPUT]: MultiColumnCardDeck rendering equal-width draggable rounded cards with Type / Title headers, container child selectors, App controls, workspace focus boundaries, and desktop webview focus routing.
 * [POS]: Hosts all multi-column cards beside the main conversation when Labs Multi-column workspace layout is active.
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
import { useGT, useMessages } from "gt-react";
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

function MultiColumnCardFrame(props: {
  readonly threadRef: ScopedThreadRef;
  readonly card: MultiColumnCard;
  readonly hidden: boolean;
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
    disabled: props.hidden,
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
      data-preview-panel-mode={props.hidden ? undefined : "inline"}
      data-workspace-focus-key={
        props.hidden ? undefined : `panel:${props.threadRef.environmentId}:${props.card.id}`
      }
      {...(activePanelArea ?? { "aria-label": fullTitle })}
      style={
        props.hidden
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
          : cn(
              "flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-xl border bg-background shadow-xs/5",
              props.active ? "border-border" : "border-border/75",
              isDragging && "z-20 opacity-90 shadow-md",
            )
      }
    >
      {!props.hidden ? (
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
  readonly visibleCards: ReadonlyArray<MultiColumnCard>;
  readonly mountedCards: ReadonlyArray<MultiColumnMountedCard>;
  readonly activeCardId: string | null;
  readonly shelfActive: boolean;
  readonly previewServerEpoch: string | null;
  readonly previewSessions: Readonly<Record<string, PreviewSessionSnapshot>>;
  readonly desktopByTabId: Readonly<Record<string, DesktopPreviewOverlay>>;
  readonly terminalLabelsById: ReadonlyMap<string, string>;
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

  if (props.mountedCards.length === 0) return null;

  const visibleCardIds = props.visibleCards.map((card) => card.id);
  const visibleOrderById = new Map<string, number>(
    props.visibleCards.map((card, index) => [card.id, index + 1]),
  );
  // Keep mounted card DOM order fixed by card ID and apply visual order with CSS so
  // reordering or minimizing never moves an App iframe in the DOM and reloads its draft.
  const stableMountedCards = [...props.mountedCards].toSorted((left, right) =>
    left.card.id < right.card.id ? -1 : left.card.id > right.card.id ? 1 : 0,
  );
  const layoutVersion = `${props.shelfActive ? "shelf" : "plain"}:${visibleCardIds.join(",")}`;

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
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      modifiers={DRAG_MODIFIERS}
      onDragEnd={handleDragEnd}
    >
      <SortableContext items={visibleCardIds} strategy={horizontalListSortingStrategy}>
        <div data-multi-column-deck="" className="contents">
          {stableMountedCards.map(({ card, hidden }) => (
            <MultiColumnCardFrame
              key={card.id}
              threadRef={props.threadRef}
              card={card}
              hidden={hidden}
              visualOrder={hidden ? undefined : visibleOrderById.get(card.id)}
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
  );
}
