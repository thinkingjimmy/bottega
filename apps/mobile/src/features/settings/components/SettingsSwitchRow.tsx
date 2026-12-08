import type { ComponentProps } from "react";

import { ListToggleRow } from "../../../components/ui/ListToggleRow";

export function SettingsSwitchRow({
  subtitle,
  icon: _icon,
  ...props
}: Omit<ComponentProps<typeof ListToggleRow>, "description"> & {
  readonly subtitle?: string;
}) {
  // bottega: Omit leading icons on Settings toggle rows so multi-line config rows align flush-left with 16px hairlines.
  return <ListToggleRow {...props} icon={undefined} description={subtitle} />;
}
