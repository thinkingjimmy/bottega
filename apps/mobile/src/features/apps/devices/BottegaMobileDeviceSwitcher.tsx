/**
 * [INPUT]: Running ThreadDevicePreview items, active key, stopping keys, and select/stop/collapse handlers.
 * [OUTPUT]: BottegaMobileDeviceSwitcher — floating 1-tap quick-switcher card with inline simulator Stop controls.
 * [POS]: Rendered directly beneath the top GlassSurface bar in DevicePreviewRouteScreen when 2+ devices are running.
 * [PROTOCOL]: Update this header when making changes.
 */
import { T, useGT } from "gt-react-native";
import { Pressable, View } from "react-native";

import { AppActivityIndicator } from "../../../components/ui/AppActivityIndicator";
import { AppText } from "../../../components/ui/AppText";
import { GlassSurface } from "../../../components/ui/GlassSurface";
import { cn } from "../../../lib/cn";
import type { ThreadDevicePreview } from "../../devices/threadDevicePreviews";

export function BottegaMobileDeviceSwitcher(props: {
  readonly previews: ReadonlyArray<ThreadDevicePreview>;
  readonly activeKey: string | null;
  readonly stoppingKeys: ReadonlySet<string>;
  readonly onSelect: (key: string) => void;
  readonly onStop: (preview: ThreadDevicePreview) => void;
  readonly onCollapse: () => void;
}) {
  const gt = useGT();
  return (
    <View className="mt-2 px-3">
      <GlassSurface className="gap-2 p-2.5">
        <View className="flex-row items-center justify-between px-1">
          <AppText className="font-t3-semibold text-xs text-foreground">
            <T>Running devices in this thread</T>
          </AppText>
          <AppText className="text-2xs text-foreground-muted">
            <T>Active stream only</T>
          </AppText>
        </View>

        <View className="gap-1.5">
          {props.previews.map((device) => {
            const active = device.key === props.activeKey;
            const stopping = props.stoppingKeys.has(device.key);
            const subtitle = active
              ? device.description
                ? gt`Viewing · ${{ meta: device.description }}`
                : gt`Viewing`
              : device.description;
            return (
              <View
                key={device.key}
                className={cn(
                  "flex-row items-center gap-2 rounded-xl border px-2.5 py-2",
                  active ? "border-border bg-subtle" : "border-transparent bg-screen/60",
                )}
              >
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={device.name}
                  className="min-w-0 flex-1 flex-row items-center gap-2"
                  onPress={() => props.onSelect(device.key)}
                >
                  <View className="size-2 shrink-0 rounded-full bg-emerald-500" />
                  <View className="min-w-0 flex-1">
                    <AppText numberOfLines={1} className="font-t3-medium text-xs text-foreground">
                      {device.name}
                    </AppText>
                    {subtitle ? (
                      <AppText numberOfLines={1} className="text-2xs text-foreground-muted">
                        {subtitle}
                      </AppText>
                    ) : null}
                  </View>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={gt`Stop ${{ device: device.name }}`}
                  disabled={stopping}
                  onPress={() => props.onStop(device)}
                  className="h-7 shrink-0 flex-row items-center justify-center rounded-lg border border-border bg-screen px-2.5 active:bg-subtle"
                >
                  {stopping ? (
                    <AppActivityIndicator size="small" />
                  ) : (
                    <AppText className="font-t3-medium text-2xs text-destructive">
                      <T context="verb, stops a running simulator">Stop</T>
                    </AppText>
                  )}
                </Pressable>
              </View>
            );
          })}
        </View>

        <View className="flex-row items-center justify-between border-t border-border/60 px-1 pt-2">
          <AppText className="flex-1 text-2xs text-foreground-muted">
            <T>Closing returns to chat without stopping simulators.</T>
          </AppText>
          <Pressable
            accessibilityRole="button"
            onPress={props.onCollapse}
            className="pl-3 py-0.5 active:opacity-70"
          >
            <AppText className="font-t3-semibold text-2xs text-foreground">
              <T>Collapse</T>
            </AppText>
          </Pressable>
        </View>
      </GlassSurface>
    </View>
  );
}
