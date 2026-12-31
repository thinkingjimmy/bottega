/**
 * [INPUT]: Timeline activity labels, icons, disclosures, and detail content.
 * [OUTPUT]: Work log rows with inline disclosure controls, groups, and detail surfaces.
 * [POS]: Shared layout for work activity in the web and desktop chat timeline.
 * [PROTOCOL]: Update this header when making changes.
 */

import { ChevronRightIcon } from "lucide-react";
import { useId, useLayoutEffect, useRef, type ComponentProps, type ReactNode } from "react";
import { cn } from "../../lib/utils";

// bottega: Keep the virtualized estimate in step with the trace line's minimum height.
export const WORK_LOG_LINE_HEIGHT = 28;

/** Groups may span virtualized timeline items. Each part owns its trailing space. */
export function WorkLogBlock({
  layout = "standalone",
  continues = false,
  children,
}: {
  layout?: "standalone" | "group-header" | "group-content";
  continues?: boolean | undefined;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "flow-root",
        continues || layout === "group-header"
          ? "pb-0"
          : layout === "group-content"
            ? "pb-1"
            : "pb-2",
      )}
    >
      {children}
    </div>
  );
}

export function WorkLogList({ children }: { children: ReactNode }) {
  return <div className="ms-3.5 my-1 min-w-0 border-s border-border ps-2.5">{children}</div>;
}

type RowContent = {
  icon?: ReactNode;
  label: ReactNode;
  /** Links right after the label. They sit outside a toggle, which would hide them from assistive tech. */
  beside?: ReactNode;
  trailing?: ReactNode;
  wrapLabel?: boolean;
};

// bottega: The disclosure follows the label before any trailing status or timestamp.
export function WorkLogLine({
  icon,
  label,
  trailing,
  wrapLabel,
  afterLabel,
}: RowContent & { afterLabel?: ReactNode }) {
  return (
    <span
      className={cn(
        "flex min-h-7 min-w-0 flex-1 gap-1.5 ps-0.5 text-sm leading-5 select-none",
        wrapLabel ? "items-start py-1" : "items-center",
      )}
    >
      {icon ? (
        <span className="flex h-5 min-w-6 shrink-0 items-center justify-center">{icon}</span>
      ) : null}
      <span
        className={cn(
          // bottega: Activity labels sit below the conversation text.
          "min-w-0 text-muted-foreground",
          !afterLabel && "flex-1",
          // A wrapped label with no spaces still has to break, or the lane clips it unmarked.
          wrapLabel ? "wrap-anywhere" : "truncate",
        )}
      >
        {label}
      </span>
      {afterLabel}
      {trailing}
    </span>
  );
}

export function WorkLogChevron({ expanded }: { expanded: boolean }) {
  return (
    <ChevronRightIcon
      aria-hidden
      className={cn(
        "size-3.5 shrink-0 text-muted-foreground transition-transform duration-150 motion-reduce:transition-none",
        expanded && "rotate-90",
      )}
    />
  );
}

// bottega: Linked labels keep their own target and use an adjacent disclosure button.
export function WorkLogButton({
  children,
  expanded,
  highlight = true,
  ...buttonProps
}: Omit<ComponentProps<"button">, "className" | "style"> & {
  expanded?: boolean | undefined;
  highlight?: boolean;
}) {
  return (
    <button
      {...buttonProps}
      type="button"
      aria-expanded={expanded}
      className={cn(
        "group/timeline-row relative flex min-h-7 min-w-0 cursor-pointer rounded-md text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70",
        highlight && "hover:bg-muted/60",
        children ? "w-full flex-1 flex-col" : "shrink-0 items-center pe-1.5",
      )}
    >
      {children ?? <WorkLogChevron expanded={expanded ?? false} />}
    </button>
  );
}

// bottega: Links and secondary actions sit beside the disclosure so each remains reachable.
export function WorkLogRow({
  icon,
  label,
  beside,
  trailing,
  wrapLabel = false,
  disclosure,
  actions,
  timestamp,
  children,
  ...rowProps
}: RowContent &
  Omit<ComponentProps<"div">, "className" | "style"> & {
    actions?: ReactNode;
    timestamp?: ReactNode;
    disclosure?:
      | {
          expanded: boolean;
          accessibleLabel: string;
          linkedLabel?: boolean;
          onToggle: () => void;
        }
      | undefined;
  }) {
  const detailsId = useId();
  const linkedLabel = disclosure?.linkedLabel === true;
  const disclosureButtonProps = disclosure && {
    expanded: disclosure.expanded,
    "aria-label": disclosure.accessibleLabel,
    "aria-controls": detailsId,
    onClick: disclosure.onToggle,
  };
  const line = (
    <WorkLogLine
      icon={icon}
      label={label}
      trailing={trailing}
      wrapLabel={wrapLabel}
      afterLabel={
        disclosureButtonProps &&
        (linkedLabel ? (
          <WorkLogButton {...disclosureButtonProps} />
        ) : (
          <WorkLogChevron expanded={disclosureButtonProps.expanded} />
        ))
      }
    />
  );
  return (
    <div {...rowProps} className="relative flex min-w-0 flex-col">
      <div
        className={cn(
          "group/timeline-row relative flex min-w-0 items-center gap-1 rounded-md pe-1.5",
          disclosureButtonProps && !linkedLabel && "hover:bg-muted/60",
        )}
      >
        {disclosureButtonProps && !linkedLabel ? (
          <WorkLogButton {...disclosureButtonProps} highlight={false}>
            {line}
          </WorkLogButton>
        ) : (
          line
        )}
        {beside ? (
          <div className="flex max-w-1/2 shrink-0 flex-wrap items-baseline gap-x-1.5 text-sm">
            {beside}
          </div>
        ) : null}
        {actions}
        {timestamp}
      </div>
      {disclosure ? (
        <div id={detailsId} hidden={!disclosure.expanded}>
          {children}
        </div>
      ) : (
        children
      )}
    </div>
  );
}

const LIVE_EDGE_PX = 4;

export function WorkLogDetails({
  children,
  kind = "text",
  followLive = false,
}: {
  children: ReactNode;
  kind?: "text" | "panel" | "compact-panel" | "media";
  followLive?: boolean;
}) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const atLiveEdgeRef = useRef(true);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- pins the scroller's scrollTop to the bottom after each commit while following live output
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (followLive && atLiveEdgeRef.current && scroller) {
      scroller.scrollTop = scroller.scrollHeight;
    }
  });
  return (
    <div
      ref={scrollerRef}
      aria-keyshortcuts={kind === "text" ? "Space Shift+Space" : undefined}
      onScroll={(event) => {
        const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
        atLiveEdgeRef.current = scrollHeight - scrollTop - clientHeight <= LIVE_EDGE_PX;
      }}
      // bottega: Connect reasoning to its icon and give tool output its own reading surface.
      className={cn(
        "mt-1 mb-2 min-w-0 cursor-auto select-text",
        kind === "text"
          ? "ms-3.5 flex max-h-96 flex-col gap-3 overflow-auto border-s border-border py-1 pe-2 ps-4"
          : kind === "panel" || kind === "compact-panel"
            ? "ms-8 overflow-hidden rounded-lg border border-border bg-muted/35"
            : "ms-8",
      )}
      onClick={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
    >
      {children}
    </div>
  );
}
