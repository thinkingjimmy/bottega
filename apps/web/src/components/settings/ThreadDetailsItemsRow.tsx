/**
 * [INPUT]: Device settings, thread details options, and shared menu and select controls.
 * [OUTPUT]: The ThreadDetailsItemsRow settings control.
 * [POS]: The Appearance row for choosing which items the thread details card shows.
 * [PROTOCOL]: Update this header when making changes.
 */

import { T, useGT, Var } from "gt-react";
// bottega: The fixed card offers item visibility from its context menu.
import { isHidden } from "@t3tools/shared/bottegaFeatures";

import { updateClientSettings, useClientSettings } from "../../hooks/useSettings";
import { ThreadDetailsItemsMenuItems } from "../chat/ThreadDetailsItemsMenu";
import {
  isDefaultThreadDetailsOrder,
  isDefaultThreadDetailsVisibility,
  resolveThreadDetailsOrder,
  resolveThreadDetailsVisibility,
  RESET_THREAD_DETAILS_ITEMS,
} from "../chat/threadDetailsItems";
// bottega: Count the grouped user-facing Thread details menu entries.
import { countEnabledThreadDetailsMenuEntries } from "~/bottega/composer/threadDetailsMenuEntries";
import { Menu, MenuPopup, MenuTrigger } from "../ui/menu";
// bottega: Match the adjacent Appearance dropdowns.
import { SelectButton } from "../ui/select";
import { SettingResetButton, SettingsRow } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";

export function ThreadDetailsItemsRow() {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const visibility = useClientSettings(resolveThreadDetailsVisibility);
  const order = useClientSettings(resolveThreadDetailsOrder);
  const { enabled, total } = countEnabledThreadDetailsMenuEntries(visibility);
  return (
    <SettingsRow
      {...searchableSetting("thread-details-items")}
      // bottega: Only describe actions available on the card.
      description={
        isHidden("thread-details-reordering")
          ? gt`You can also right-click the thread details card to choose which items it shows.`
          : gt`Choose what the thread details card shows. On the card, right-click for this list or drag an item to move it.`
      }
      resetAction={
        isDefaultThreadDetailsVisibility(visibility) &&
        isDefaultThreadDetailsOrder(order) ? null : (
          <SettingResetButton
            ariaLabel={gt`Reset thread details to default`}
            onClick={() => updateClientSettings(RESET_THREAD_DETAILS_ITEMS)}
          />
        )
      }
      control={
        <div className="w-full sm:w-40">
          <Menu>
            <MenuTrigger
              aria-label={gt`Thread details: ${{ enabled }} of ${{ total }} on`}
              render={<SelectButton size="sm" className="min-w-0" />}
            >
              <T>
                <Var>{enabled}</Var> of <Var>{total}</Var> on
              </T>
            </MenuTrigger>
            <MenuPopup align="end">
              <ThreadDetailsItemsMenuItems />
            </MenuPopup>
          </Menu>
        </div>
      }
    />
  );
}
