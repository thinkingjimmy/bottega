/**
 * [INPUT]: The chosen menu action, displayed times and originating host.
 * [OUTPUT]: A confirmed snooze and optional note, or null when cancelled.
 * [POS]: Shares time validation across web rows, system menus and the command palette.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { TimestampFormat } from "@t3tools/contracts/settings";
import { pickSnoozePreset, type SnoozePreset } from "~/components/Sidebar.snooze";
import { requestCustomSnooze, type SnoozeChoice } from "~/components/customSnoozeDialogStore";
import type { MessageResolver } from "~/i18n/messages";

export async function chooseSnooze(
  action: string,
  presets: ReadonlyArray<SnoozePreset>,
  timestampFormat: TimestampFormat,
  environmentId: EnvironmentId,
  resolve: MessageResolver,
): Promise<SnoozeChoice | null> {
  const write = action.startsWith("snooze:letter:");
  const id = action.slice(write ? "snooze:letter:".length : "snooze:".length);
  if (id === "custom") return requestCustomSnooze(write ? { timestampFormat } : undefined);
  const preset = pickSnoozePreset(presets, id, timestampFormat, environmentId, resolve);
  if (!preset) return null;
  return write
    ? requestCustomSnooze({ timestampFormat, snoozedUntil: preset.snoozedUntil })
    : preset;
}
