/**
 * [INPUT]: Active thread panel state, preview metadata, launcher actions, and surface renderer.
 * [OUTPUT]: Shared Multi-column deck hook, container selection persistence, header controls, top shelf, card deck wrapper, and grid container helpers.
 * [POS]: Entry boundary called from ChatView when Labs Workspace layout is set to Multi-column.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import type {
  PreviewSessionSnapshot,
  ResolvedKeybindingsConfig,
  ScopedThreadRef,
} from "@t3tools/contracts";
import { Atom } from "effect/reactivity";
import { T, useGT } from "gt-react";
import { PanelRightOpenIcon } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";

import { openArtifactList } from "~/bottega/apps/appRpc";
import { dockFloatingPreviewInPanel } from "~/components/preview/agentOpenedPreviews";
import { Button } from "~/components/ui/button";
import type { ShortcutMatchContext } from "~/keybindings";
import { cn } from "~/lib/utils";
import { setActivePreviewTab, type DesktopPreviewOverlay } from "~/previewStateStore";
import { type RightPanelSurface, useRightPanelStore } from "~/rightPanelStore";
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
import { MultiColumnTopShelf } from "./MultiColumnTopShelf";

export type MultiColumnAddActionProps = Omit<
  MultiColumnAddMenuProps,
  | "threadRef"
  | "deck"
  | "previewSessions"
  | "keybindings"
  | "getShortcutContext"
  | "onRestoreCard"
  | "onFocusCard"
>;

export interface MultiColumnWorkspaceShellProps {
  readonly threadRef: ScopedThreadRef;
  readonly mainThreadTitle: string;
  readonly surfaces: ReadonlyArray<RightPanelSurface>;
  readonly activeSurfaceId: string | null;
  readonly deck: MultiColumnDeck;
  readonly previewServerEpoch?: string | null | undefined;
  readonly previewSessions: Readonly<Record<string, PreviewSessionSnapshot>>;
  readonly desktopByTabId: Readonly<Record<string, DesktopPreviewOverlay>>;
  readonly terminalLabelsById: ReadonlyMap<string, string>;
  readonly keybindings?: ResolvedKeybindingsConfig | undefined;
  readonly getShortcutContext?: (() => ShortcutMatchContext) | undefined;
  readonly addActions: MultiColumnAddActionProps;
  readonly threadDetailsControl?: ReactNode;
  readonly onCloseSurface: (surface: RightPanelSurface) => void;
  readonly onCloseSelectedSurfaces: (surfaces: ReadonlyArray<RightPanelSurface>) => void;
  readonly onReorderSurfaces: (orderedSurfaceIds: readonly string[]) => void;
  readonly renderCardSurface: (input: {
    readonly surface: RightPanelSurface;
    readonly active: boolean;
    readonly hidden: boolean;
    readonly layoutVersion: string;
  }) => ReactNode;
  readonly mainColumn: ReactNode;
}

const EMPTY_SIDE_CHATS: ReadonlyArray<EnvironmentThreadShell> = [];
const EMPTY_SIDE_CHATS_ATOM = Atom.make(EMPTY_SIDE_CHATS);

/**
 * Shared restore action enforcing the same category quota as + Add.
 */
function restoreMultiColumnCard(
  threadRef: ScopedThreadRef,
  deck: MultiColumnDeck,
  card: MultiColumnCard,
): boolean {
  if (!canRevealMultiColumnCard(deck, card.category).allowed) return false;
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

export function multiColumnWorkspaceContainerProps(
  shelfActive: boolean,
  visibleCardCount: number,
): { readonly className: string; readonly style: CSSProperties | undefined } {
  if (!shelfActive) {
    return {
      className: "relative flex min-h-0 min-w-0 flex-1 overflow-hidden bg-background",
      style: undefined,
    };
  }
  return {
    className:
      "relative grid min-h-0 min-w-0 flex-1 gap-x-2 gap-y-1.5 overflow-hidden bg-muted/45 px-2 pb-2 dark:bg-sidebar/70",
    style: {
      gridTemplateRows: "auto minmax(0, 1fr)",
      gridTemplateColumns: `repeat(${1 + visibleCardCount}, minmax(0, 1fr))`,
    },
  };
}

export function useMultiColumnDeck(input: {
  readonly enabled: boolean;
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
    previewSessions: input.previewSessions,
    sideChatThreadIds,
  });
}

export function MultiColumnHeaderAddTrigger(props: {
  readonly threadRef: ScopedThreadRef;
  readonly deck: MultiColumnDeck;
  readonly previewSessions: Readonly<Record<string, PreviewSessionSnapshot>>;
  readonly keybindings?: ResolvedKeybindingsConfig | undefined;
  readonly getShortcutContext?: (() => ShortcutMatchContext) | undefined;
  readonly addActions: MultiColumnAddActionProps;
}) {
  const gt = useGT();
  return (
    <div className="flex shrink-0 items-center gap-1.5 [-webkit-app-region:no-drag]">
      {props.deck.collapsedWithRetained ? (
        <Button
          variant="outline"
          size="sm-pill"
          data-multi-column-restore-workspace=""
          aria-label={gt`Restore cards (${{ count: props.deck.retainedCount }})`}
          onClick={() => useRightPanelStore.getState().show(props.threadRef)}
        >
          <PanelRightOpenIcon className="size-3.5" />
          <span>
            <T>Restore</T> ({props.deck.retainedCount})
          </span>
        </Button>
      ) : null}
      <MultiColumnAddMenu
        {...props.addActions}
        threadRef={props.threadRef}
        deck={props.deck}
        previewSessions={props.previewSessions}
        keybindings={props.keybindings}
        getShortcutContext={props.getShortcutContext}
        onRestoreCard={(card) => restoreMultiColumnCard(props.threadRef, props.deck, card)}
        onFocusCard={(card) => focusMultiColumnCard(props.threadRef, card)}
      />
    </div>
  );
}

export function MultiColumnWorkspaceShelfSlot(props: {
  readonly threadRef: ScopedThreadRef;
  readonly mainThreadTitle: string;
  readonly surfaces: ReadonlyArray<RightPanelSurface>;
  readonly deck: MultiColumnDeck;
  readonly previewSessions: Readonly<Record<string, PreviewSessionSnapshot>>;
  readonly desktopByTabId: Readonly<Record<string, DesktopPreviewOverlay>>;
  readonly terminalLabelsById: ReadonlyMap<string, string>;
  readonly keybindings?: ResolvedKeybindingsConfig | undefined;
  readonly getShortcutContext?: (() => ShortcutMatchContext) | undefined;
  readonly addActions: MultiColumnAddActionProps;
  readonly threadDetailsControl?: ReactNode;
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

  const addMenuProps: MultiColumnAddMenuProps = {
    ...props.addActions,
    threadRef: props.threadRef,
    deck: props.deck,
    previewSessions: props.previewSessions,
    keybindings: props.keybindings,
    getShortcutContext: props.getShortcutContext,
    onRestoreCard: (card) => restoreMultiColumnCard(props.threadRef, props.deck, card),
    onFocusCard: (card) => focusMultiColumnCard(props.threadRef, card),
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
      threadDetailsControl={props.threadDetailsControl}
      addMenuProps={addMenuProps}
      onRestoreCard={(card) => restoreMultiColumnCard(props.threadRef, props.deck, card)}
      onCloseCard={handleCloseCard}
      className={props.className}
    />
  );
}

export function MultiColumnWorkspaceDeckSlot(props: {
  readonly threadRef: ScopedThreadRef;
  readonly surfaces: ReadonlyArray<RightPanelSurface>;
  readonly activeSurfaceId: string | null;
  readonly deck: MultiColumnDeck;
  readonly previewServerEpoch?: string | null | undefined;
  readonly previewSessions: Readonly<Record<string, PreviewSessionSnapshot>>;
  readonly desktopByTabId: Readonly<Record<string, DesktopPreviewOverlay>>;
  readonly terminalLabelsById: ReadonlyMap<string, string>;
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
  if (props.deck.mountedCards.length === 0) return null;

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

  return (
    <MultiColumnCardDeck
      threadRef={props.threadRef}
      surfaces={props.surfaces}
      visibleCards={props.deck.visibleCards}
      mountedCards={props.deck.mountedCards}
      activeCardId={activeCardId}
      shelfActive={props.deck.shelfActive}
      previewServerEpoch={props.previewServerEpoch ?? null}
      previewSessions={props.previewSessions}
      desktopByTabId={props.desktopByTabId}
      terminalLabelsById={props.terminalLabelsById}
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

export function MultiColumnWorkspaceShell(props: MultiColumnWorkspaceShellProps) {
  const container = multiColumnWorkspaceContainerProps(
    props.deck.shelfActive,
    props.deck.visibleCards.length,
  );
  return (
    <div
      data-multi-column-workspace={props.deck.shelfActive ? "active" : "idle"}
      className={container.className}
      style={container.style}
    >
      <MultiColumnWorkspaceShelfSlot
        threadRef={props.threadRef}
        mainThreadTitle={props.mainThreadTitle}
        surfaces={props.surfaces}
        deck={props.deck}
        previewSessions={props.previewSessions}
        desktopByTabId={props.desktopByTabId}
        terminalLabelsById={props.terminalLabelsById}
        keybindings={props.keybindings}
        getShortcutContext={props.getShortcutContext}
        addActions={props.addActions}
        threadDetailsControl={props.threadDetailsControl}
        onCloseSurface={props.onCloseSurface}
        onCloseSelectedSurfaces={props.onCloseSelectedSurfaces}
        className="col-span-full -mx-2"
      />
      <div
        data-multi-column-main-card={props.deck.shelfActive ? "framed" : "plain"}
        className={cn(
          "flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background",
          props.deck.shelfActive && "rounded-xl border border-border/80 shadow-xs/5",
        )}
      >
        {props.mainColumn}
      </div>
      <MultiColumnWorkspaceDeckSlot
        threadRef={props.threadRef}
        surfaces={props.surfaces}
        activeSurfaceId={props.activeSurfaceId}
        deck={props.deck}
        previewServerEpoch={props.previewServerEpoch}
        previewSessions={props.previewSessions}
        desktopByTabId={props.desktopByTabId}
        terminalLabelsById={props.terminalLabelsById}
        onCloseSurface={props.onCloseSurface}
        onCloseSelectedSurfaces={props.onCloseSelectedSurfaces}
        onReorderSurfaces={props.onReorderSurfaces}
        renderCardSurface={props.renderCardSurface}
      />
    </div>
  );
}
