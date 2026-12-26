/**
 * [INPUT]: The displayed snooze presets and a message resolver.
 * [OUTPUT]: A time action and a matching letter action per row, including custom time.
 * [POS]: Shared by sidebar clocks, thread menus and the command palette.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { SnoozePreset } from "@t3tools/client-runtime/state/thread-settled";
import { msg } from "gt-react";
import type { MessageResolver } from "~/i18n/messages";

export function buildSnoozeActions(presets: readonly SnoozePreset[], resolve: MessageResolver) {
  const tooltip = resolve(msg("Write to your future self"));
  const row = (id: string, label: string, detail: string, separatorBefore = false) => ({
    id: `snooze:${id}` as const,
    label,
    detail,
    separatorBefore,
    trailingAction: {
      id: `snooze:letter:${id}` as const,
      icon: "mail-plus",
      label: resolve(msg`Write a letter · ${{ time: detail ? `${label}, ${detail}` : label }}`),
      tooltip,
    },
  });
  return [
    ...presets.map(({ id, label, whenLabel }) => row(id, label, whenLabel)),
    row("custom", resolve(msg("Custom…")), "", presets.length > 0),
  ];
}
