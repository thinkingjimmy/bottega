import type { AppBarMenu } from "../../../components/ui/AppBar.types";
// bottega: Use the unified SettingsFilterSheet and Home-matched filter icon across Settings headers.
import { useSettingsFilterMenu } from "../../apps/settings/SettingsFilterSheet";

/** The settings scope filter, as an `AppBar` menu. */
export function useSettingsEnvironmentMenu(): AppBarMenu {
  return useSettingsFilterMenu();
}
