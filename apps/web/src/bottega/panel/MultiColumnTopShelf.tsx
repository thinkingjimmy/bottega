/**
 * [INPUT]: Active thread title, minimized MultiColumnCards, artifact thumbnails, thread details control, and the + Add menu props.
 * [OUTPUT]: Full-width top shelf shown when multi-column mode has at least one visible or minimized card.
 * [POS]: Sits above the rounded multi-column card stage so minimized chips and + Add have generous horizontal space.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { PreviewSessionSnapshot, ScopedThreadRef } from "@t3tools/contracts";
import { MessageSquareIcon } from "lucide-react";
import type { ReactNode } from "react";

import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { isElectron } from "~/env";
import { cn } from "~/lib/utils";
import type { DesktopPreviewOverlay } from "~/previewStateStore";
import { textDirection } from "~/textDirection";
import { COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS } from "~/workspaceTitlebar";

import { MultiColumnAddMenu, type MultiColumnAddMenuProps } from "./MultiColumnAddMenu";
import type { MultiColumnCard, MultiColumnDeck } from "./multiColumnDeck.logic";
import { MultiColumnMinimizedChip } from "./MultiColumnMinimizedChip";

export function MultiColumnTopShelf(props: {
  readonly threadRef: ScopedThreadRef;
  readonly deck: MultiColumnDeck;
  readonly mainThreadTitle: string;
  readonly previewSessions: Readonly<Record<string, PreviewSessionSnapshot>>;
  readonly desktopByTabId: Readonly<Record<string, DesktopPreviewOverlay>>;
  readonly terminalLabelsById: ReadonlyMap<string, string>;
  readonly artifactThumbnailByArtifactId: ReadonlyMap<string, string>;
  readonly threadDetailsControl?: ReactNode;
  readonly addMenuProps: MultiColumnAddMenuProps;
  readonly onRestoreCard: (card: MultiColumnCard) => void;
  readonly onCloseCard: (card: MultiColumnCard) => void;
  readonly className?: string | undefined;
}) {
  return (
    <div
      data-multi-column-top-shelf=""
      className={cn(
        "flex h-11 min-h-11 shrink-0 items-center gap-2 border-b border-border/60 bg-muted/50 px-3 dark:bg-sidebar/75",
        isElectron && "drag-region wco:pr-(--workspace-native-controls-inset)",
        COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS,
        props.className,
      )}
    >
      <SharedTooltipTrigger
        label={props.mainThreadTitle}
        side="bottom"
        render={
          <div className="flex h-7 max-w-60 shrink-0 items-center gap-1.5 rounded-full border border-border/75 bg-background/85 px-3 text-xs font-medium text-foreground shadow-xs/5 [-webkit-app-region:no-drag]">
            <MessageSquareIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="min-w-0 truncate" dir={textDirection(props.mainThreadTitle)}>
              {props.mainThreadTitle}
            </span>
          </div>
        }
      />

      <div
        className="flex min-w-0 flex-1 items-center justify-end gap-2.5 overflow-x-auto px-1.5 py-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        data-multi-column-minimized-dock=""
      >
        {props.deck.minimizedCards.map((card) => (
          <MultiColumnMinimizedChip
            key={card.id}
            threadRef={props.threadRef}
            deck={props.deck}
            card={card}
            previewSessions={props.previewSessions}
            desktopByTabId={props.desktopByTabId}
            terminalLabelsById={props.terminalLabelsById}
            artifactThumbnailByArtifactId={props.artifactThumbnailByArtifactId}
            onRestore={props.onRestoreCard}
            onClose={props.onCloseCard}
          />
        ))}
      </div>

      {props.deck.minimizedCards.length > 0 ? (
        <span aria-hidden className="h-5 w-px shrink-0 bg-border/80" />
      ) : null}

      <div className="flex shrink-0 items-center gap-1.5 [-webkit-app-region:no-drag]">
        {props.threadDetailsControl}
        <MultiColumnAddMenu {...props.addMenuProps} />
      </div>
    </div>
  );
}
