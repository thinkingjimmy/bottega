/**
 * [INPUT]: Collapsible lineage subgroup label, counts, failure status, and expansion toggle handler.
 * [OUTPUT]: Subdued level-2 group row aligned to the shared panel rail plus nested level-3 list classes.
 * [POS]: Bottega presentation for ThreadLineageGroup in ThreadRelationshipsControl.
 * [PROTOCOL]: Update this header when making changes.
 */
import { T, Var } from "gt-react";
import { BotIcon } from "~/bottega/icons";

import { ThreadDetailsControl } from "~/components/chat/ThreadDetailsControl";
import { THREAD_DETAILS_PANEL_LABEL_CLASS } from "~/components/chat/threadDetailsPanelStyles";
import { SectionHeaderStatus } from "~/components/ui/collapsible-section-header";
import { cn } from "~/lib/utils";
import { ThreadDetailsDisclosureChevron } from "./ThreadDetailsCollapsibleSection";

/**
 * Aligns level-3 row icons with level-2's label start (16px icon slot + 10px gap = 26px / ps-6.5)
 * with no vertical guide line and slightly trimmer row height and regular weight.
 */
export const THREAD_DETAILS_LINEAGE_NESTED_LIST_CLASS =
  "ps-6.5 [&>[data-lineage-row]]:h-7 [&>[data-lineage-row]>button]:h-7 [&_[data-lineage-row-title]]:font-normal";

export const THREAD_DETAILS_LINEAGE_NESTED_MORE_CLASS = "ms-6.5 w-[calc(100%-1.625rem)]";

export function ThreadDetailsLineageGroupHeader({
  label,
  count,
  failedCount,
  expanded,
  onToggle,
}: {
  readonly label: string;
  readonly count: number;
  readonly failedCount: number;
  readonly expanded: boolean;
  readonly onToggle: () => void;
}) {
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
        <BotIcon className="size-3.5" />
      </span>
      <span className={cn(THREAD_DETAILS_PANEL_LABEL_CLASS, "min-w-0 flex-1 truncate text-xs")}>
        {label}
      </span>
      {failedCount > 0 ? (
        <SectionHeaderStatus>
          <T>
            <Var>{failedCount}</Var> failed
          </T>
        </SectionHeaderStatus>
      ) : null}
      <span className="shrink-0 text-xs font-normal tabular-nums text-muted-foreground/85">
        {count}
      </span>
      <ThreadDetailsDisclosureChevron expanded={expanded} />
    </ThreadDetailsControl>
  );
}
