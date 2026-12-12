/**
 * [INPUT]: Advanced settings content and the active settings search target.
 * [OUTPUT]: Row and heading disclosures with search expansion and optional draft retention.
 * [POS]: Shared disclosure for grouped controls in the web and desktop settings pages.
 * [PROTOCOL]: Update this header when making changes.
 */

import { T } from "gt-react";
import { ChevronRightIcon } from "lucide-react";
import { createContext, type ReactNode, use, useState } from "react";

import { cn } from "../../lib/utils";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../ui/collapsible";
import { useSettingsSearchTargetId } from "./settingsLayout";

const AdvancedSettingsOpenContext = createContext(true);

/** False inside a collapsed fold that keeps its rows mounted, so a row can pause background work. */
export const useAdvancedSettingsOpen = () => use(AdvancedSettingsOpenContext);

/**
 * Folds power-user rows at the end of a section. `targetIds` names the search targets inside, so a
 * search jump opens the fold before its row mounts.
 */
export function AdvancedSettings({
  targetIds,
  variant = "rows",
  keepMounted = false,
  keepsState = false,
  children,
}: {
  readonly targetIds: ReadonlyArray<string>;
  readonly variant?: "rows" | "heading";
  // bottega: Provider environment fields can contain unsaved drafts.
  readonly keepMounted?: boolean;
  /** Keeps the rows mounted once opened, for a fold holding work in progress such as a recording. */
  readonly keepsState?: boolean;
  readonly children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [opened, setOpened] = useState(false);
  if (open && !opened) setOpened(true);
  const searchTargetId = useSettingsSearchTargetId();
  const [seenSearchTargetId, setSeenSearchTargetId] = useState<string | null>(null);
  if (seenSearchTargetId !== searchTargetId) {
    setSeenSearchTargetId(searchTargetId);
    if (searchTargetId !== null && targetIds.includes(searchTargetId)) setOpen(true);
  }

  // bottega: A heading disclosure can wrap multiple settings sections.
  const isHeading = variant === "heading";
  const trigger = (
    <CollapsibleTrigger
      className={cn(
        "group flex items-center gap-1.5 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        // bottega: Extend the heading hit area into the gutter so its text sits at the card edge.
        isHeading
          ? "-ms-2 min-h-11 w-fit rounded-md px-2 text-base font-semibold text-foreground hover:bg-muted/60 data-panel-open:bg-muted/60"
          : "min-h-10 w-full rounded-b-xl px-3 text-xs font-medium text-muted-foreground hover:text-foreground data-panel-open:rounded-none sm:px-4",
      )}
    >
      <ChevronRightIcon
        aria-hidden
        className={cn(
          "size-3.5 shrink-0 transition-transform duration-150 group-data-panel-open:rotate-90 motion-reduce:transition-none",
          isHeading && "order-last text-muted-foreground",
        )}
      />
      <T>Advanced</T>
    </CollapsibleTrigger>
  );

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      {isHeading ? <h2>{trigger}</h2> : trigger}
      <CollapsiblePanel keepMounted={keepMounted || (keepsState && opened)}>
        <div
          className={
            isHeading
              ? "space-y-6 pt-2.5 pb-0.5"
              : "border-t border-border/50 *:not-first:border-t *:not-first:border-border/50 [&_[data-slot=settings-row]]:rounded-none"
          }
        >
          <AdvancedSettingsOpenContext value={open}>{children}</AdvancedSettingsOpenContext>
        </div>
      </CollapsiblePanel>
    </Collapsible>
  );
}
