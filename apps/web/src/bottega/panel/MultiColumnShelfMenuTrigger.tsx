/**
 * [INPUT]: The closed card count or the column IDs of off-canvas running threads.
 * [OUTPUT]: A compact, tabular count badge and a popover trigger for the shelf.
 * [POS]: Shared by the Running and Closed menus in the multi-column header.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useGT } from "gt-react";
import { ArchiveIcon } from "lucide-react";

import { PopoverTrigger } from "~/components/ui/popover";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { Spinner } from "~/components/ui/spinner";
import { cn } from "~/lib/utils";

import { setRunningShelfColumns } from "./multiColumnShelfMotion";

export function MultiColumnShelfMenuTrigger(
  props: { readonly runningColumnIds: readonly string[] } | { readonly closedCount: number },
) {
  const gt = useGT();
  const running = "runningColumnIds" in props;
  const count = running ? props.runningColumnIds.length : props.closedCount;
  const label = running ? gt({ context: "status of background work" })`Running` : gt`Closed`;
  return (
    <SharedTooltipTrigger
      label={label}
      side="bottom"
      disabled={count === 0}
      render={
        <PopoverTrigger
          disabled={count === 0}
          render={
            <button
              type="button"
              ref={
                running
                  ? (node) => {
                      if (node) setRunningShelfColumns(node, props.runningColumnIds);
                    }
                  : undefined
              }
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
