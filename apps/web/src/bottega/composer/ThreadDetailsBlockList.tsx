/**
 * [INPUT]: Ordered thread details blocks, their content, and optional reorder grips.
 * [OUTPUT]: The visible rows grouped into sections at the card's current density.
 * [POS]: Shared layout for the fixed and sortable thread details cards.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useGT } from "gt-react";
import type { ReactNode, Ref } from "react";

import { ThreadDetailsSection } from "~/components/chat/ThreadDetailsSection";
import {
  THREAD_DETAILS_BLOCKS,
  type ThreadDetailsBlockId,
} from "~/components/chat/threadDetailsItems";
import { cn } from "~/lib/utils";

type Block = (typeof THREAD_DETAILS_BLOCKS)[number];

export interface ThreadDetailsBlockListProps {
  readonly order: ReadonlyArray<ThreadDetailsBlockId>;
  readonly blocks: Readonly<Record<ThreadDetailsBlockId, ReactNode>>;
  readonly density: "full" | "compact" | "essential";
}

export function ThreadDetailsBlockList({
  order,
  blocks,
  density,
  listRef,
  renderGrip,
}: ThreadDetailsBlockListProps & {
  readonly listRef?: Ref<HTMLDivElement>;
  readonly renderGrip?: (block: Block) => ReactNode;
}) {
  const gt = useGT();
  const groupTitles = { workspace: gt`Workspace`, versionControl: gt`Version Control` };
  const runs: Block[][] = [];
  for (const id of order) {
    if (blocks[id] === null) continue;
    const block = THREAD_DETAILS_BLOCKS.find((candidate) => candidate.id === id)!;
    const last = runs.at(-1);
    if (last && block.group !== null && last[0]!.group === block.group) last.push(block);
    else runs.push([block]);
  }
  return (
    <div ref={listRef} className="contents">
      {runs.map((run, index) => {
        const group = run[0]!.group;
        const rows = run.map((block) => (
          <div
            key={block.id}
            data-thread-details-block-id={block.id}
            className="group/block relative has-[>div:last-child:empty]:hidden has-[>button[data-dragging]]:opacity-40"
          >
            {renderGrip?.(block)}
            <div data-thread-details-block>{blocks[block.id]}</div>
          </div>
        ));
        return (
          <div
            // Keep the section mounted when its rows change order.
            key={
              group === null
                ? run[0]!.id
                : `${group}-${runs.slice(0, index).filter((other) => other[0]!.group === group).length}`
            }
            data-thread-details-unit
            // Empty blocks can return later. Only visible units get dividers.
            className={cn(
              "not-has-[[data-thread-details-block]:not(:empty)]:hidden",
              (group !== "versionControl" || density === "full") &&
                "border-border/65 [[data-thread-details-unit]:has([data-thread-details-block]:not(:empty))~&]:border-t",
            )}
          >
            {group === null ? (
              rows
            ) : (
              <ThreadDetailsSection
                headingId={`thread-details-${run[0]!.id}-group-heading`}
                title={groupTitles[group]}
                showHeading={false}
                separated={false}
              >
                <div className="flex flex-col">{rows}</div>
              </ThreadDetailsSection>
            )}
          </div>
        );
      })}
    </div>
  );
}
