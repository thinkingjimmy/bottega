/**
 * [INPUT]: The settings search entries that are available, whether the relay bills, and whether this build has a relay.
 * [OUTPUT]: useConnectPlanSearchItems: the same entries, with the plan's entry while the relay bills. Settings search and the command palette then find the Connect page's account card for "plan", "buy", "renew", "upgrade" and "remote control".
 * [POS]: Bottega Connect billing: the search entry of the plan. It does not exist while billing is off, so no search leads to a purchase then.
 * [PROTOCOL]: Update this header when making changes.
 */
import { msg } from "gt-react";

import { hasCloudPublicConfig } from "~/cloud/publicConfig";
import type { SettingsSearchItem } from "~/components/settings/settingsSearch";
import { useConnectBillingOn } from "./useConnectPlan";

const CONNECT_PLAN_SEARCH_ITEM: SettingsSearchItem = {
  id: "connect-plan",
  title: msg("Bottega Connect plan"),
  to: "/settings/access",
  targetId: "connect-account",
  searchTerms: [msg("remote control buy renew upgrade price trial payment orders receipts")],
};

export function useConnectPlanSearchItems(
  items: ReadonlyArray<SettingsSearchItem>,
): ReadonlyArray<SettingsSearchItem> {
  const billingOn = useConnectBillingOn();
  return billingOn && hasCloudPublicConfig() ? [...items, CONNECT_PLAN_SEARCH_ITEM] : items;
}
