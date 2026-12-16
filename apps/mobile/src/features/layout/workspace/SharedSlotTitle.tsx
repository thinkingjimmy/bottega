/**
 * [INPUT]: The active developer list tab.
 * [OUTPUT]: The localized toolbar title for Pull requests or Issues.
 * [POS]: The toolbar title for Pull Requests and Issues on phones and tablets.
 * [PROTOCOL]: Update this header when making changes.
 */

import { msg, useMessages } from "gt-react-native";
import { Platform } from "react-native";

import { AppText as Text } from "../../../components/ui/AppText";
import { useAndroidControlSizing } from "../../../components/ui/useAndroidControlSizing";
import type { SharedSlotTab } from "./navigation-tab-order";

const TITLES = {
  pullRequests: msg("Pull requests"),
  issues: msg({ context: "screen title, list of issues" })`Issues`,
  // bottega: Space uses the same top-level workspace title style as Pull requests and Issues.
  space: msg("Space"),
} as const;

export function SharedSlotTitle(props: { readonly tab: SharedSlotTab | "space" }) {
  const messages = useMessages();
  const { scale } = useAndroidControlSizing();
  // bottega: Pull requests and Issues each have their own bottom-dock tab.
  return (
    <Text
      allowFontScaling={Platform.OS === "ios"}
      maxFontSizeMultiplier={1.4}
      numberOfLines={1}
      className="font-t3-bold text-foreground"
      style={{ fontSize: 20 * scale, letterSpacing: -0.4 * scale }}
    >
      {messages(TITLES[props.tab])}
    </Text>
  );
}
