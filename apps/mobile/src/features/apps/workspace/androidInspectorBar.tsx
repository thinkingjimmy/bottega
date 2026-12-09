/**
 * [INPUT]: Optional inspector leading action, Back handler, localized Navigate up label, and fallback leading control.
 * [OUTPUT]: Resolved AndroidScreenHeader `onBack` and `leading` props placing a leading action in slot 0 before Back.
 * [POS]: Keeps Android AppBar leading-control composition out of inherited AppBar.android.tsx.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ReactNode } from "react";

import { AndroidHeaderIconButton } from "../../../components/ui/AndroidScreenHeader.android";
import type { AppBarProps } from "../../../components/ui/AppBar.types";

export function composeAndroidAppBarLeading(input: {
  readonly leadingAction: AppBarProps["leadingAction"];
  readonly onBack: (() => void) | undefined;
  readonly navigateUpLabel: string;
  readonly fallbackLeading: ReactNode;
}): {
  readonly onBack: (() => void) | undefined;
  readonly leading: ReactNode;
} {
  const action = input.leadingAction;
  if (!action) {
    return { onBack: input.onBack, leading: input.fallbackLeading };
  }
  return {
    onBack: undefined,
    leading: (
      <>
        <AndroidHeaderIconButton
          accessibilityLabel={action.accessibilityLabel}
          disabled={action.disabled}
          selected={action.selected}
          icon={action.icon}
          onPress={action.onPress}
        />
        {input.onBack ? (
          <AndroidHeaderIconButton
            accessibilityLabel={input.navigateUpLabel}
            icon="arrow.left"
            onPress={input.onBack}
          />
        ) : null}
        {input.fallbackLeading}
      </>
    ),
  };
}
