/**
 * [INPUT]: Section heading metadata, leading icon, trailing summary/actions, and collapse state.
 * [OUTPUT]: Unified full-width 32px collapsible header and section shell for ThreadDetailsPanel.
 * [POS]: Single disclosure grammar for Bottega's thread details inspector sections.
 * [PROTOCOL]: Update this header when making changes.
 */
import { ChevronRightIcon } from "~/bottega/icons";
import type { ComponentProps, ReactNode } from "react";

import { ThreadDetailsSection } from "~/components/chat/ThreadDetailsSection";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import {
  THREAD_DETAILS_PANEL_CONTROL_TEXT_CLASS,
  THREAD_DETAILS_PANEL_LABEL_CLASS,
} from "~/components/chat/threadDetailsPanelStyles";
import { cn } from "~/lib/utils";
import {
  type ThreadDetailsCollapsibleSectionId,
  useThreadDetailsSectionExpanded,
} from "./threadDetailsCollapseStore";

export function ThreadDetailsDisclosureChevron({
  expanded,
  className,
}: {
  readonly expanded: boolean;
  readonly className?: string;
}) {
  return (
    <ChevronRightIcon
      aria-hidden
      className={cn(
        "size-3.5 shrink-0 text-muted-foreground transition-transform duration-150 ease-out motion-reduce:transition-none",
        expanded ? "rotate-90" : "rtl:rotate-180",
        className,
      )}
    />
  );
}

/**
 * Full-width 32px collapsible header row matching Bottega's unified list grammar:
 * [15px icon] [13px medium label] [optional sibling actions] ... [optional trailing action] [summary] [14px rotating >].
 * Keeps every section's summary and disclosure chevron locked to the same far-right rail
 * without nesting interactive controls inside the toggle button.
 */
export function ThreadDetailsCollapsibleHeader({
  headingId,
  accessibleTitle,
  icon,
  title,
  summary,
  actions,
  trailingAction,
  expanded,
  onToggle,
  ariaLabel,
  bodyId,
  tooltip,
  tooltipSide = "left",
  tooltipSideOffset = 16,
  className,
}: {
  readonly headingId?: string | undefined;
  readonly accessibleTitle?: string | undefined;
  readonly icon: ReactNode;
  readonly title: ReactNode;
  readonly summary?: ReactNode | undefined;
  /** Interactive controls placed beside the title outside the toggle button. */
  readonly actions?: ReactNode | undefined;
  /** Interactive control placed on the right rail immediately before the summary and chevron. */
  readonly trailingAction?: ReactNode | undefined;
  readonly expanded: boolean;
  readonly onToggle: () => void;
  readonly ariaLabel?: string | undefined;
  readonly bodyId?: string | undefined;
  readonly tooltip?: ReactNode | undefined;
  readonly tooltipSide?: "top" | "bottom" | "left" | "right" | undefined;
  readonly tooltipSideOffset?: number | undefined;
  readonly className?: string | undefined;
}) {
  const hasSiblingActions = Boolean(actions || trailingAction);

  return (
    <div
      className={cn(
        "group/collapsible-header relative flex h-8 min-w-0 items-center gap-1.5 rounded-lg border border-transparent px-2.5",
        "hover:bg-black/[0.035] dark:hover:bg-white/[0.08]",
        "has-[>[data-header-actions]:hover]:bg-transparent dark:has-[>[data-header-actions]:hover]:bg-transparent",
        "has-[[data-header-trailing-action]:hover]:bg-transparent dark:has-[[data-header-trailing-action]:hover]:bg-transparent",
        "has-[>h3>button:focus-visible]:ring-2 has-[>h3>button:focus-visible]:ring-inset has-[>h3>button:focus-visible]:ring-ring has-[>h3>button:focus-visible]:ring-offset-1 has-[>h3>button:focus-visible]:ring-offset-background",
        className,
      )}
    >
      <h3
        id={headingId}
        aria-label={accessibleTitle}
        className={cn("m-0 flex min-w-0 items-center", hasSiblingActions ? "shrink" : "flex-1")}
      >
        <SharedTooltipTrigger
          side={tooltipSide}
          sideOffset={tooltipSideOffset}
          label={tooltip}
          disabled={!tooltip}
          render={
            <button
              type="button"
              aria-expanded={expanded}
              aria-controls={expanded ? bodyId : undefined}
              aria-label={ariaLabel}
              onClick={onToggle}
              className={cn(
                "inline-flex h-8 min-w-0 cursor-pointer items-center gap-2.5 whitespace-nowrap text-left outline-none before:absolute before:inset-0 before:rounded-lg",
                hasSiblingActions ? "max-w-full" : "w-full",
                THREAD_DETAILS_PANEL_CONTROL_TEXT_CLASS,
              )}
            />
          }
        >
          <span
            aria-hidden
            className="relative inline-flex size-4 shrink-0 items-center justify-center text-muted-foreground [&>svg]:size-[15px]"
          >
            {icon}
          </span>
          <span
            className={cn(
              "min-w-0 truncate",
              !hasSiblingActions && "flex-1",
              THREAD_DETAILS_PANEL_LABEL_CLASS,
            )}
          >
            {title}
          </span>
          {!hasSiblingActions && summary ? (
            <span className="relative flex shrink-0 items-center gap-1.5 text-xs font-normal tabular-nums text-muted-foreground">
              {summary}
            </span>
          ) : null}
          {!hasSiblingActions ? <ThreadDetailsDisclosureChevron expanded={expanded} /> : null}
        </SharedTooltipTrigger>
      </h3>
      {actions ? (
        <div
          data-header-actions=""
          className="relative z-10 flex min-w-6 shrink-[999] items-center gap-0.5 opacity-55 transition-opacity duration-150 group-hover/collapsible-header:opacity-100 focus-within:opacity-100 has-[[aria-expanded='true']]:opacity-100 has-[[data-popup-open]]:opacity-100 pointer-coarse:opacity-100 [@media(hover:none)]:opacity-100"
        >
          {actions}
        </div>
      ) : null}
      {hasSiblingActions ? (
        <>
          <span aria-hidden className="pointer-events-none flex-1" />
          <span className="flex shrink-0 items-center gap-2.5">
            {trailingAction || summary ? (
              <span className="flex shrink-0 items-center gap-1">
                {trailingAction ? (
                  <span
                    data-header-trailing-action=""
                    className="relative z-10 inline-flex shrink-0 items-center opacity-45 transition-opacity duration-150 group-hover/collapsible-header:opacity-100 focus-within:opacity-100 has-[[data-active='true']]:opacity-100 pointer-coarse:opacity-100 [@media(hover:none)]:opacity-100"
                  >
                    {trailingAction}
                  </span>
                ) : null}
                {summary ? (
                  <span className="pointer-events-none flex shrink-0 items-center gap-1.5 text-xs font-normal tabular-nums text-muted-foreground">
                    {summary}
                  </span>
                ) : null}
              </span>
            ) : null}
            <ThreadDetailsDisclosureChevron expanded={expanded} className="pointer-events-none" />
          </span>
        </>
      ) : null}
    </div>
  );
}

/**
 * ThreadDetailsSection paired with ThreadDetailsCollapsibleHeader.
 * Keeps the header mounted while collapsing the body cleanly with consistent vertical rhythm.
 */
export function ThreadDetailsCollapsibleSection({
  headingId,
  bodyId,
  title,
  accessibleTitle,
  icon,
  summary,
  actions,
  trailingAction,
  expanded,
  onToggle,
  ariaLabel,
  separated = true,
  keepBodyMounted = false,
  children,
  ...sectionProps
}: Omit<
  ComponentProps<typeof ThreadDetailsSection>,
  "title" | "showHeading" | "actions" | "onToggle"
> & {
  readonly bodyId?: string | undefined;
  readonly title: ReactNode;
  readonly accessibleTitle: string;
  readonly icon: ReactNode;
  readonly summary?: ReactNode | undefined;
  readonly actions?: ReactNode | undefined;
  readonly trailingAction?: ReactNode | undefined;
  readonly expanded: boolean;
  readonly onToggle: () => void;
  readonly ariaLabel?: string | undefined;
  readonly keepBodyMounted?: boolean | undefined;
}) {
  return (
    <ThreadDetailsSection
      {...sectionProps}
      headingId={headingId}
      title={accessibleTitle}
      separated={separated}
      showHeading={false}
    >
      <ThreadDetailsCollapsibleHeader
        headingId={headingId}
        accessibleTitle={accessibleTitle}
        bodyId={bodyId}
        icon={icon}
        title={title}
        summary={summary}
        actions={actions}
        trailingAction={trailingAction}
        expanded={expanded}
        onToggle={onToggle}
        ariaLabel={ariaLabel}
      />
      {keepBodyMounted ? (
        <div
          id={bodyId}
          hidden={!expanded}
          className={expanded ? "flex flex-col pt-0.5" : "hidden"}
        >
          {children}
        </div>
      ) : expanded ? (
        <div id={bodyId} className="flex flex-col pt-0.5">
          {children}
        </div>
      ) : null}
    </ThreadDetailsSection>
  );
}

/**
 * Collapsible section wired directly to Bottega's persisted collapse store and optional count summary,
 * so inherited panel components delegate collapse state and summary formatting in a single call.
 */
export function ThreadDetailsStoredCollapsibleSection({
  sectionId,
  defaultExpanded = true,
  counts,
  summary,
  ...props
}: Omit<ComponentProps<typeof ThreadDetailsCollapsibleSection>, "expanded" | "onToggle"> & {
  readonly sectionId: ThreadDetailsCollapsibleSectionId;
  readonly defaultExpanded?: boolean | undefined;
  readonly counts?: ReadonlyArray<number> | undefined;
}) {
  const [expanded, onToggle] = useThreadDetailsSectionExpanded(sectionId, defaultExpanded);
  const totalCount = counts?.reduce((sum, count) => sum + count, 0);
  const resolvedSummary =
    summary ?? (totalCount !== undefined && totalCount > 0 ? <span>{totalCount}</span> : null);
  return (
    <ThreadDetailsCollapsibleSection
      {...props}
      summary={resolvedSummary}
      expanded={expanded}
      onToggle={onToggle}
    />
  );
}
