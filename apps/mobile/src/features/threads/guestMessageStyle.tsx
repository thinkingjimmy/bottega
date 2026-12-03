/**
 * [INPUT]: A guest name and the shared mobile message bubble shape.
 * [OUTPUT]: The guest attribution, sent bubble tint, and pending bubble classes.
 * [POS]: Gives guest messages their own treatments within the native thread feed.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useGT } from "gt-react-native";
import { View } from "react-native";

import { AppText as Text } from "../../components/ui/AppText";
import { USER_MESSAGE_BUBBLE } from "../../lib/designTokens";

/** The guest's name above their message, where "Sent by T3 Code" sits for server messages. */
export function GuestMessageName(props: { readonly name: string }) {
  const gt = useGT();
  return (
    <Text
      accessibilityLabel={gt("{name} (guest)", { name: props.name })}
      className="mb-1 pr-1 font-t3-medium text-2xs text-adaptive-fuchsia-600-300"
      numberOfLines={1}
    >
      {props.name}
    </Text>
  );
}

/**
 * First child of a sent guest bubble. Over the bubble color it gives the web's 14% fuchsia mix,
 * which every theme gets without a per-theme token.
 */
export function GuestBubbleTint() {
  return (
    <View
      pointerEvents="none"
      className="absolute inset-0 bg-fuchsia-500/14"
      style={{ borderRadius: USER_MESSAGE_BUBBLE.radius }}
    />
  );
}

/** A pending guest bubble has a dashed edge and no fill. */
export const GUEST_PENDING_BUBBLE_CLASS_NAME =
  "min-w-0 border border-dashed border-adaptive-fuchsia-500-a50-300-a40 bg-transparent";
