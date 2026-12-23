/**
 * [INPUT]: The shared alarm clock and the surrounding status text size.
 * [OUTPUT]: The clock shown beside snoozed and woken thread labels.
 * [POS]: Shared by the sidebar and the chat timeline.
 * [PROTOCOL]: Update this header when making changes.
 */
import { AlarmClockIcon } from "~/bottega/icons";

export function SnoozeStatusIcon() {
  // The clock face sits below the center of its viewBox.
  return <AlarmClockIcon aria-hidden className="size-3.5 shrink-0 -translate-y-[0.0625em]" />;
}
