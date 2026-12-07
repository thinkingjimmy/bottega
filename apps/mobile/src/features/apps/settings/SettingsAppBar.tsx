/**
 * [INPUT]: Cross-platform AppBar props for Settings screens.
 * [OUTPUT]: Delegates Settings headers to the platform AppBar on iOS and non-Android targets.
 * [POS]: Pairs with SettingsAppBar.android.tsx to customize Android Settings headers without touching iOS.
 * [PROTOCOL]: Update this header when making changes.
 */

import { AppBar } from "../../../components/ui/AppBar";
import type { AppBarProps } from "../../../components/ui/AppBar.types";

export function SettingsAppBar(props: AppBarProps) {
  return <AppBar {...props} />;
}
