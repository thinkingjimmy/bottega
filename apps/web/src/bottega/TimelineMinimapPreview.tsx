/**
 * [INPUT]: Active minimap turn preview, user timestamp format, locale, and vertical rail position.
 * [OUTPUT]: TimelineMinimapPreview, the dark-island single-turn minimap preview card.
 * [POS]: Owns Bottega's timestamp + user-message minimap preview so TimelineMinimap stays a thin inherited shell.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { TimestampFormat } from "@t3tools/contracts/settings";
import { T, useLocale } from "gt-react";
import type { TimelineMinimapItem } from "~/components/chat/timelineMinimapItems";
import { cn } from "~/lib/utils";
import { formatShortTimestamp } from "~/timestampFormat";

export function TimelineMinimapPreview({
  item,
  timestampFormat,
  topPercent,
}: {
  item: Pick<TimelineMinimapItem, "createdAt" | "userText">;
  timestampFormat: TimestampFormat;
  topPercent: number;
}) {
  const locale = useLocale();
  const timestamp = formatShortTimestamp(item.createdAt, timestampFormat, locale);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute left-8 w-80 -translate-y-1/2"
      data-minimap-preview
      style={{ top: `${topPercent}%` }}
    >
      <div className="toast-solid rounded-xl px-3.5 py-3 text-left text-popover-foreground">
        {timestamp ? (
          <time
            className="block text-xs leading-4 text-muted-foreground tabular-nums"
            dateTime={item.createdAt}
          >
            {timestamp}
          </time>
        ) : null}
        <div
          dir="auto"
          className={cn("line-clamp-3 text-sm leading-5 wrap-break-word", timestamp && "mt-1.5")}
        >
          {item.userText ?? <T>User message</T>}
        </div>
      </div>
    </div>
  );
}
