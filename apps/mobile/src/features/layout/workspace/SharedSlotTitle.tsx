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
// bottega: Proposal A editorial dual-title switcher for the merged Track tab.
import { TrackHeaderTitle } from "../../apps/workspace/TrackHeaderTitle";
import type { SharedSlotTab } from "./navigation-tab-order";

const SPACE_TITLE = msg("Space");

export function SharedSlotTitle(props: { readonly tab: SharedSlotTab | "space" }) {
  const messages = useMessages();
  const { scale } = useAndroidControlSizing();
  // bottega: Keep Space's existing bold workspace title untouched; PRs and Issues share the editorial Track header switcher.
  if (props.tab !== "space") {
    return <TrackHeaderTitle tab={props.tab} />;
  }
  return (
    <Text
      allowFontScaling={Platform.OS === "ios"}
      maxFontSizeMultiplier={1.4}
      numberOfLines={1}
      className="font-t3-bold text-foreground"
      style={{ fontSize: 20 * scale, letterSpacing: -0.4 * scale }}
    >
      {messages(SPACE_TITLE)}
    </Text>
  );
}
