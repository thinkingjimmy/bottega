/**
 * [INPUT]: A notice's status, summary, diagnostic text, and optional actions.
 * [OUTPUT]: TimelineNotice with a one-line expandable summary and full-width details.
 * [POS]: The shared notice layout for the web and desktop timeline.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { WorkLogNotice, WorkLogNoticeItem } from "@t3tools/client-runtime/work-log/notice";
import type { OrchestrationV2ProjectedTurnItem } from "@t3tools/contracts/orchestrationV2";
import { T } from "gt-react";
import { CheckIcon, CopyIcon } from "lucide-react";
import { useId, type ReactNode } from "react";

import { WorkLogChevron } from "../../../components/chat/WorkLog";
import { useCopyToClipboard } from "../../../hooks/useCopyToClipboard";
import { cn } from "../../../lib/utils";

const STATUS_TONE = {
  neutral: "bg-muted text-muted-foreground",
  warning: "bg-warning/10 text-warning-foreground",
  error: "bg-destructive/10 text-destructive",
  success: "bg-success/10 text-success-foreground",
} as const satisfies Record<WorkLogNotice["tone"], string>;

const buttonClass =
  "group/notice-action flex min-h-11 min-w-0 cursor-pointer items-center rounded-md text-start focus-visible:outline-2 focus-visible:outline-ring";

export function TimelineNotice({
  item,
  visibility,
  notice,
  expanded,
  onToggle,
  timestamp,
  action,
  canCopy = false,
}: {
  item: Pick<WorkLogNoticeItem, "id" | "type">;
  visibility: OrchestrationV2ProjectedTurnItem["visibility"];
  notice: WorkLogNotice;
  expanded: boolean;
  onToggle: () => void;
  timestamp?: ReactNode;
  action?: ReactNode;
  canCopy?: boolean;
}) {
  const detailsId = useId();
  const summary = (
    <span className="flex min-h-7 min-w-0 items-center gap-2 rounded-md px-1.5 text-sm group-hover/notice-action:bg-muted/60">
      <span
        className={cn(
          "shrink-0 rounded-md px-1.5 py-0.5 text-xs leading-4 font-medium",
          STATUS_TONE[notice.tone],
        )}
      >
        {notice.status}
      </span>
      <span
        className={cn(
          "min-w-0 text-foreground",
          notice.detail !== null ? "truncate" : "[overflow-wrap:anywhere]",
        )}
      >
        {notice.summary}
      </span>
      {notice.detail !== null ? <WorkLogChevron expanded={expanded} /> : null}
    </span>
  );

  return (
    <div
      data-work-entry-id={item.id}
      data-v2-item-type={item.type}
      data-v2-item-visibility={visibility}
      className="min-w-0"
    >
      <div
        data-slot="timeline-notice-header"
        className="group/timeline-row relative flex min-w-0 items-center justify-between gap-2"
      >
        {notice.detail !== null ? (
          <button
            type="button"
            aria-label={notice.accessibleLabel ?? `${notice.status} ${notice.summary}`}
            aria-expanded={expanded}
            aria-controls={detailsId}
            onClick={onToggle}
            className={buttonClass}
          >
            {summary}
          </button>
        ) : (
          <div className="flex min-h-7 min-w-0 items-center">{summary}</div>
        )}
        {action || timestamp ? (
          <div className="flex shrink-0 items-center gap-2 text-xs">
            {action}
            {timestamp}
          </div>
        ) : null}
      </div>
      {notice.detail !== null ? (
        <div id={detailsId} hidden={!expanded}>
          {expanded ? (
            <TimelineNoticeDetails
              label={notice.detailLabel}
              detail={notice.detail}
              help={notice.help}
              canCopy={canCopy}
            />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function TimelineNoticeDetails({
  label,
  detail,
  help,
  canCopy,
}: {
  label: string;
  detail: string;
  help: string | undefined;
  canCopy: boolean;
}) {
  const { copyToClipboard, isCopied } = useCopyToClipboard();
  return (
    <div
      data-slot="timeline-notice-details"
      className="mt-0.5 mb-2 flex min-w-0 flex-col gap-1.5 rounded-lg border border-border bg-muted/35 px-3 py-2.5 select-text"
    >
      {help ? <p className="text-xs leading-relaxed text-foreground">{help}</p> : null}
      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>{label}</span>
        {canCopy ? (
          <button type="button" onClick={() => copyToClipboard(detail)} className={buttonClass}>
            <span className="flex min-h-[26px] items-center gap-1.5 rounded-md px-1.5 group-hover/notice-action:bg-muted">
              {isCopied ? (
                <CheckIcon aria-hidden className="size-3.5" />
              ) : (
                <CopyIcon aria-hidden className="size-3.5" />
              )}
              <span aria-live="polite">{isCopied ? <T>Copied</T> : <T>Copy</T>}</span>
            </span>
          </button>
        ) : null}
      </div>
      <pre className="max-h-40 min-w-0 overflow-auto overscroll-contain font-mono text-xs leading-relaxed whitespace-pre-wrap text-foreground/80 [overflow-wrap:anywhere]">
        {detail}
      </pre>
    </div>
  );
}
