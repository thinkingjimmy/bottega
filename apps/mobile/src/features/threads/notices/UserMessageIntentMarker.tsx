/**
 * [INPUT]: A localized steer label and its full accessibility description.
 * [OUTPUT]: The right-aligned steer marker above the message bubble.
 * [POS]: Shares the same glyph and type treatment across native thread views.
 * [PROTOCOL]: Update this header when making changes.
 */

import IconArrowForwardUp from "@tabler/icons-react-native/IconArrowForwardUp";
import { View } from "react-native";
import { withUniwind } from "uniwind";

import { AppText } from "../../../components/ui/AppText";
import type { UserMessageIntentBadgePresentation } from "../userMessageIntentBadge";

const SteerIcon = withUniwind(IconArrowForwardUp, {
  color: { fromClassName: "colorClassName", styleProperty: "accentColor" },
});

export function UserMessageIntentMarker({
  label,
  problemLabel,
  accessibilityLabel,
}: UserMessageIntentBadgePresentation) {
  return (
    <View
      accessible
      accessibilityLabel={accessibilityLabel}
      className="mb-[4px] me-[4px] max-w-full flex-row items-center gap-[4px]"
    >
      {label ? (
        <SteerIcon size={12} colorClassName="accent-foreground-muted" accessible={false} />
      ) : null}
      <AppText
        className="min-w-0 shrink text-2xs leading-[14px] text-foreground-muted"
        style={{ includeFontPadding: false }}
      >
        {label}
        {problemLabel ? (
          <>
            {label ? " · " : null}
            <AppText
              className="text-2xs leading-[14px] text-danger-foreground"
              style={{ includeFontPadding: false }}
            >
              {problemLabel}
            </AppText>
          </>
        ) : null}
      </AppText>
    </View>
  );
}
