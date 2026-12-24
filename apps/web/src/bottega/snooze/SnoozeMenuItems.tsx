/**
 * [INPUT]: The displayed snooze presets and the originating row's action.
 * [OUTPUT]: Paired snooze and write-letter menu items.
 * [POS]: Shared by thread and group snooze menus.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { TimestampFormat } from "@t3tools/contracts/settings";
import { useGT, useMessages } from "gt-react";
import { MailPlusIcon } from "~/bottega/icons";

import type { SnoozePreset } from "~/components/Sidebar.snooze";
import { chooseSnooze } from "./chooseSnooze";
import type { SnoozeChoice } from "~/components/customSnoozeDialogStore";
import { MenuItem, MenuItemDetail, MenuSeparator } from "~/components/ui/menu";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";

export function SnoozeMenuItems({
  presets,
  environmentId,
  timestampFormat,
  onSnooze,
}: {
  readonly presets: readonly SnoozePreset[];
  readonly environmentId: EnvironmentId;
  readonly timestampFormat: TimestampFormat;
  readonly onSnooze: (choice: SnoozeChoice) => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const writeLabel = gt`Write to your future self`;
  const choose = async (preset: SnoozePreset | null, write: boolean) => {
    const id = preset?.id ?? "custom";
    const choice = await chooseSnooze(
      write ? `snooze:letter:${id}` : `snooze:${id}`,
      presets,
      timestampFormat,
      environmentId,
      messages,
    );
    if (choice) onSnooze(choice);
  };
  const row = (preset: SnoozePreset | null) => {
    const label = preset?.label ?? gt`Custom…`;
    return (
      <div
        key={preset?.id ?? "custom"}
        className="flex items-stretch gap-0.5 rounded-sm hover:bg-accent/50"
      >
        <MenuItem
          className="min-w-0 flex-1 sm:min-h-8"
          onClick={(event) => {
            event.stopPropagation();
            void choose(preset, false);
          }}
        >
          {label}
          {preset?.whenLabel ? <MenuItemDetail>{preset.whenLabel}</MenuItemDetail> : null}
        </MenuItem>
        <Tooltip>
          <TooltipTrigger
            render={
              <MenuItem
                className="w-10 shrink-0 justify-center sm:w-8 sm:min-h-8"
                aria-label={gt`Write a letter · ${{ time: label }}`}
                onClick={(event) => {
                  event.stopPropagation();
                  void choose(preset, true);
                }}
              />
            }
          >
            <MailPlusIcon aria-hidden className="size-4" />
          </TooltipTrigger>
          <TooltipPopup>{writeLabel}</TooltipPopup>
        </Tooltip>
      </div>
    );
  };
  return (
    <>
      {presets.map(row)}
      {presets.length > 0 ? <MenuSeparator /> : null}
      {row(null)}
    </>
  );
}
