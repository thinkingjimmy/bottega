/**
 * [INPUT]: The focused thread and the counts of retained, closed and running cards.
 * [OUTPUT]: A Restore button and counted popover triggers for the shelf.
 * [POS]: Pinned controls in the multi-column header.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { T, useGT } from "gt-react";
import { ArchiveIcon, PanelRightOpenIcon } from "lucide-react";
import type { Ref } from "react";

import { Button } from "~/components/ui/button";
import { PopoverTrigger } from "~/components/ui/popover";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { Spinner } from "~/components/ui/spinner";
import { cn } from "~/lib/utils";
import { useRightPanelStore } from "~/rightPanelStore";

export function MultiColumnRestoreCardsButton({
  threadRef,
  count,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly count: number;
}) {
  const gt = useGT();
  return (
    <Button
      variant="outline"
      size="compact"
      data-multi-column-restore-workspace=""
      aria-label={gt`Restore cards (${{ count }})`}
      onClick={() => useRightPanelStore.getState().show(threadRef)}
    >
      <PanelRightOpenIcon className="size-3.5" />
      <span>
        <T>Restore</T> ({count})
      </span>
    </Button>
  );
}

export function MultiColumnShelfMenuTrigger(
  props:
    | { readonly runningCount: number; readonly triggerRef: Ref<HTMLButtonElement> }
    | { readonly closedCount: number },
) {
  const gt = useGT();
  const running = "runningCount" in props;
  const count = running ? props.runningCount : props.closedCount;
  const label = running ? gt({ context: "status of background work" })`Running` : gt`Closed`;
  return (
    <SharedTooltipTrigger
      label={label}
      side="bottom"
      render={
        <PopoverTrigger
          disabled={count === 0}
          render={
            <button
              type="button"
              ref={running ? props.triggerRef : undefined}
              aria-label={running ? undefined : gt`Closed cards (${{ count }})`}
              data-multi-column-running-trigger={running ? "" : undefined}
              data-multi-column-closed-trigger={running ? undefined : ""}
              className={cn(
                "inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-md border border-transparent px-2 text-xs font-medium text-muted-foreground transition-colors [-webkit-app-region:no-drag] enabled:hover:bg-foreground/[0.06] enabled:hover:text-foreground disabled:cursor-default disabled:opacity-50 data-popup-open:border-border/80 data-popup-open:bg-background data-popup-open:text-foreground data-popup-open:shadow-2xs focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:outline-hidden",
                running && "mb-2.5",
              )}
            />
          }
        >
          {running ? (
            <span className="inline-flex shrink-0 text-info-foreground">
              <Spinner size="xs" aria-hidden role={undefined} />
            </span>
          ) : (
            <ArchiveIcon aria-hidden className="size-3.5 shrink-0" />
          )}
          <span className="sr-only sm:not-sr-only">{label}</span>
          <span
            data-multi-column-closed-count={running ? undefined : ""}
            className="min-w-5 rounded-full bg-foreground/[0.08] px-1.5 text-center text-3xs leading-4 font-medium tabular-nums text-muted-foreground"
          >
            {count}
          </span>
        </PopoverTrigger>
      }
    />
  );
}
