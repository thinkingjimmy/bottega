import { MOBILE_SHAPE } from "../../lib/designTokens";
// bottega: Apply iOS section header inset and card radius inside Settings on Android.
import {
  IOS_SETTINGS_GROUP_RADIUS,
  useIosSettingsStyle,
} from "../../features/apps/settings/iosSettingsStyle";
import type { ReactNode } from "react";
import { Platform, View } from "react-native";

import { AppText as Text } from "./AppText";

export function ListSection(props: {
  readonly title?: string;
  readonly titleIcon?: ReactNode;
  readonly trailing?: ReactNode;
  readonly children: ReactNode;
  readonly footer?: string;
  // bottega: Workspace panels and their settings groups share a corner size.
  readonly radius?: number;
}) {
  const iosSettingsStyle = useIosSettingsStyle();
  const useAndroidMetrics = Platform.OS === "android" && !iosSettingsStyle;
  return (
    <View className="gap-2">
      {props.title ? (
        <View className="flex-row items-center justify-between gap-3">
          <View
            className={
              useAndroidMetrics
                ? "min-w-0 flex-1 flex-row items-center gap-2 px-4"
                : "min-w-0 flex-1 flex-row items-center gap-2 px-2"
            }
          >
            {props.titleIcon}
            <Text textRole="footnote" className="shrink font-t3-medium text-foreground-muted">
              {props.title}
            </Text>
          </View>
          {props.trailing}
        </View>
      ) : null}
      <View
        className="overflow-hidden border-continuous bg-grouped-card"
        style={{
          // bottega: Keep the 20px Settings card radius scoped to Settings; other sheets keep platform defaults.
          borderRadius:
            props.radius ??
            (iosSettingsStyle
              ? IOS_SETTINGS_GROUP_RADIUS
              : Platform.OS === "android"
                ? MOBILE_SHAPE.group.android
                : MOBILE_SHAPE.group.ios),
        }}
      >
        {props.children}
      </View>
      {props.footer ? (
        <Text textRole="footnote" className="px-4 text-foreground-muted">
          {props.footer}
        </Text>
      ) : null}
    </View>
  );
}
