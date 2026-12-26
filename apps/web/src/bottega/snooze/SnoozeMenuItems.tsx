/**
 * [INPUT]: The displayed snooze presets and the originating row's action.
 * [OUTPUT]: Paired snooze and write-letter menu items.
 * [POS]: Shared by thread and group snooze menus.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { TimestampFormat } from "@t3tools/contracts/settings";
import { useMessages } from "gt-react";
import { Fragment } from "react";
import { MailPlusIcon } from "~/bottega/icons";

import type { SnoozePreset } from "~/components/Sidebar.snooze";
import { chooseSnooze } from "./chooseSnooze";
import { buildSnoozeActions } from "./snoozeActions";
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
  const messages = useMessages();
  const choose = async (action: string) => {
    const choice = await chooseSnooze(action, presets, timestampFormat, environmentId, messages);
    if (choice) onSnooze(choice);
  };
  return buildSnoozeActions(presets, messages).map(
    ({ id, label, detail, separatorBefore, trailingAction }) => (
      <Fragment key={id}>
        {separatorBefore ? <MenuSeparator /> : null}
        <div className="flex items-stretch gap-0.5 rounded-sm hover:bg-accent/50">
          <MenuItem
            className="min-w-0 flex-1 sm:min-h-8"
            onClick={(event) => {
              event.stopPropagation();
              void choose(id);
            }}
          >
            {label}
            {detail ? <MenuItemDetail>{detail}</MenuItemDetail> : null}
          </MenuItem>
          <Tooltip>
            <TooltipTrigger
              render={
                <MenuItem
                  className="w-10 shrink-0 justify-center sm:w-8 sm:min-h-8"
                  aria-label={trailingAction.label}
                  onClick={(event) => {
                    event.stopPropagation();
                    void choose(trailingAction.id);
                  }}
                />
              }
            >
              <MailPlusIcon aria-hidden className="size-4" />
            </TooltipTrigger>
            <TooltipPopup>{trailingAction.tooltip}</TooltipPopup>
          </Tooltip>
        </div>
      </Fragment>
    ),
  );
}
