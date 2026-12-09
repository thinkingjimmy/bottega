/**
 * [INPUT]: Saved environments and the account action supplied by a Connect-enabled build.
 * [OUTPUT]: The account, environments, and notifications rows in the mobile Settings index.
 * [POS]: Keeps connection settings visible when the app runs without an account provider.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useGT } from "gt-react-native";
import type { ComponentProps } from "react";

import type { AppSymbolName } from "../../../components/ui/AppSymbol";
import { useSavedRemoteConnections } from "../../../state/use-remote-environment-registry";
import type { SettingsRow } from "../../settings/components/SettingsRow";

export type SettingsListRow = Omit<ComponentProps<typeof SettingsRow>, "icon"> & {
  readonly id: string;
  readonly icon: AppSymbolName;
};
export type SettingsAccountAction = Required<
  Pick<SettingsListRow, "value" | "disabled" | "onPress">
>;

export function useConnectionSettingsRows(
  account?: SettingsAccountAction,
): readonly SettingsListRow[] {
  const gt = useGT();
  const { savedConnectionsById } = useSavedRemoteConnections();
  return [
    {
      id: "account",
      icon: "person.crop.circle",
      label: gt`Bottega Account`,
      ...(account ?? {
        value: gt`This build is not connected to Bottega accounts.`,
        valuePosition: "below",
        disabled: true,
      }),
    },
    {
      id: "SettingsEnvironments",
      icon: "desktopcomputer",
      label: gt`Environments`,
      value: String(Object.keys(savedConnectionsById).length),
      valuePosition: "trailing",
      target: "SettingsEnvironments",
    },
    {
      id: "SettingsNotifications",
      icon: "bell.badge",
      label: gt`Notifications`,
      target: "SettingsNotifications",
    },
  ];
}
