/**
 * [INPUT]: Collapsible lineage subgroup label, counts, failure status, and expansion toggle handler.
 * [OUTPUT]: Group header, failure count shared with collapsed side chats, and nested row styles.
 * [POS]: Bottega presentation for ThreadLineageGroup in ThreadRelationshipsControl.
 * [PROTOCOL]: Update this header when making changes.
 */
import { T, Var } from "gt-react";
import { BotIcon, MessagesSquareIcon } from "~/bottega/icons";

import { ThreadDetailsControl } from "~/components/chat/ThreadDetailsControl";
import { THREAD_DETAILS_PANEL_LABEL_CLASS } from "~/components/chat/threadDetailsPanelStyles";
import { SectionHeaderStatus } from "~/components/ui/collapsible-section-header";
import { cn } from "~/lib/utils";
import { ThreadDetailsDisclosureChevron } from "./ThreadDetailsCollapsibleSection";

/**
 * Aligns level-3 row icons with level-2's label start (16px icon slot + 10px gap = 26px / ps-6.5)
 * with no vertical guide line and regular weight.
 */
export const THREAD_DETAILS_LINEAGE_NESTED_LIST_CLASS =
  "ps-6.5 [&_[data-lineage-row-title]]:font-normal";

export const THREAD_DETAILS_LINEAGE_NESTED_MORE_CLASS = "ms-6.5 w-[calc(100%-1.625rem)]";

export function ThreadDetailsFailureCount({ failedCount }: { readonly failedCount: number }) {
  return (
    <SectionHeaderStatus>
      <T>
        <Var>{failedCount}</Var> failed
      </T>
    </SectionHeaderStatus>
  );
}

export function ThreadDetailsLineageGroupHeader({
  label,
  sideChats,
  count,
  failedCount,
  expanded,
  onToggle,
}: {
  readonly label: string;
  readonly sideChats?: boolean | undefined;
  readonly count: number;
  readonly failedCount: number;
  readonly expanded: boolean;
  readonly onToggle: () => void;
}) {
  const Icon = sideChats ? MessagesSquareIcon : BotIcon;
  return (
    <ThreadDetailsControl
      aria-expanded={expanded}
      onClick={onToggle}
      tone="muted"
      className="h-7 active:scale-100"
    >
      <span
        aria-hidden
        className="inline-flex size-4 shrink-0 items-center justify-center text-muted-foreground/80"
      >
        <Icon className="size-3.5" />
      </span>
      <span className={cn(THREAD_DETAILS_PANEL_LABEL_CLASS, "min-w-0 flex-1 truncate text-xs")}>
        {label}
      </span>
      {failedCount > 0 ? <ThreadDetailsFailureCount failedCount={failedCount} /> : null}
      <span className="shrink-0 text-xs font-normal tabular-nums text-muted-foreground/85">
        {count}
      </span>
      <ThreadDetailsDisclosureChevron expanded={expanded} />
    </ThreadDetailsControl>
  );
}
