/**
 * [INPUT]: Ordered thread details blocks, their content, optional Code branch summary, linked sections, and reorder grips.
 * [OUTPUT]: The visible rows grouped into sections at the card's current density, with a collapsible Code block.
 * [POS]: Shared layout for the fixed and sortable thread details cards.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useGT } from "gt-react";
import { FolderGitIcon } from "~/bottega/icons";
import { Fragment, type ReactNode, type Ref } from "react";

import { ThreadDetailsSection } from "~/components/chat/ThreadDetailsSection";
import {
  THREAD_DETAILS_BLOCKS,
  type ThreadDetailsBlockId,
} from "~/components/chat/threadDetailsItems";
import { cn } from "~/lib/utils";
import { ThreadDetailsCollapsibleSection } from "./ThreadDetailsCollapsibleSection";
import { useThreadDetailsSectionExpanded } from "./threadDetailsCollapseStore";

type Block = (typeof THREAD_DETAILS_BLOCKS)[number];

export interface ThreadDetailsBlockListProps {
  readonly order: ReadonlyArray<ThreadDetailsBlockId>;
  readonly blocks: Readonly<Record<ThreadDetailsBlockId, ReactNode>>;
  readonly density: "full" | "compact" | "essential";
  /** Active branch name shown on the right when the Code section is collapsed. */
  readonly codeBranchSummary?: string | null;
  /** True when the versionControl run already renders Bottega's self-contained collapsible Code section. */
  readonly unifiedCodeSection?: boolean;
  /** Dedicated collapsible Pull Requests / Issues sections rendered right after the Code block. */
  readonly linkedSections?: ReactNode;
}

export function ThreadDetailsBlockList({
  order,
  blocks,
  density,
  codeBranchSummary,
  unifiedCodeSection = false,
  linkedSections,
  listRef,
  renderGrip,
}: ThreadDetailsBlockListProps & {
  readonly listRef?: Ref<HTMLDivElement>;
  readonly renderGrip?: (block: Block) => ReactNode;
}) {
  const gt = useGT();
  const [codeExpanded, toggleCode] = useThreadDetailsSectionExpanded("code", true);
  const groupTitles = {
    workspace: gt`Workspace`,
    versionControl: gt({ context: "thread details section: branch, changes, git actions" })`Code`,
  };
  const runs: Block[][] = [];
  for (const id of order) {
    if (blocks[id] === null) continue;
    const block = THREAD_DETAILS_BLOCKS.find((candidate) => candidate.id === id)!;
    const last = runs.at(-1);
    if (last && block.group !== null && last[0]!.group === block.group) last.push(block);
    else runs.push([block]);
  }

  const lastVersionControlIndex = runs.findLastIndex((run) => run[0]!.group === "versionControl");
  const lastWorkspaceIndex = runs.findLastIndex((run) => run[0]!.group === "workspace");
  const linkedAnchorIndex =
    lastVersionControlIndex !== -1 ? lastVersionControlIndex : lastWorkspaceIndex;

  const linkedUnit = linkedSections ? (
    <div
      key="linked-sections"
      data-thread-details-unit
      className="not-has-[[data-thread-details-block]:not(:empty)]:hidden border-border/65 [[data-thread-details-unit]:has([data-thread-details-block]:not(:empty))~&]:border-t"
    >
      <div data-thread-details-block>{linkedSections}</div>
    </div>
  ) : null;

  return (
    <div ref={listRef} className="contents">
      {linkedAnchorIndex === -1 ? linkedUnit : null}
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
        const unitKey =
          group === null
            ? run[0]!.id
            : `${group}-${runs.slice(0, index).filter((other) => other[0]!.group === group).length}`;
        return (
          <Fragment key={unitKey}>
            <div
              // Keep the section mounted when its rows change order.
              data-thread-details-unit
              // Empty blocks can return later. Only visible units get dividers.
              className={cn(
                "not-has-[[data-thread-details-block]:not(:empty)]:hidden",
                (group !== "versionControl" || density === "full") &&
                  "border-border/65 [[data-thread-details-unit]:has([data-thread-details-block]:not(:empty))~&]:border-t",
              )}
            >
              {group === null || (group === "versionControl" && unifiedCodeSection) ? (
                rows
              ) : group === "versionControl" ? (
                <ThreadDetailsCollapsibleSection
                  headingId={`thread-details-${run[0]!.id}-group-heading`}
                  bodyId={`thread-details-${run[0]!.id}-group-body`}
                  title={groupTitles[group]}
                  accessibleTitle={groupTitles[group]}
                  icon={<FolderGitIcon aria-hidden />}
                  summary={
                    !codeExpanded && codeBranchSummary ? (
                      <span className="max-w-30 truncate">{codeBranchSummary}</span>
                    ) : null
                  }
                  expanded={codeExpanded}
                  onToggle={toggleCode}
                  separated={false}
                  // Keep rows mounted while collapsed so the unit's :not(:empty) check stays accurate.
                  keepBodyMounted
                >
                  {rows}
                </ThreadDetailsCollapsibleSection>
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
            {index === linkedAnchorIndex ? linkedUnit : null}
          </Fragment>
        );
      })}
    </div>
  );
}
