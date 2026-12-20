/**
 * [INPUT]: Available environment filter rows, selected scope, and change callback.
 * [OUTPUT]: A unified vertical Inset Grouped environment list with matching connection status dots/labels, reusable EnvironmentPhaseDot, and shared checkmark accessory.
 * [POS]: Replaces horizontal environment pills inside ThreadFilterSheet across iOS and Android.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentConnectionPhase } from "@t3tools/client-runtime/connection";
import type { EnvironmentId } from "@t3tools/contracts";
import { useGT } from "gt-react-native";
import { Platform, View } from "react-native";
import { useResolveClassNames } from "uniwind";

import { EnvironmentMachineSymbol } from "../../../components/EnvironmentMachineSymbol";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText } from "../../../components/ui/AppText";
import { ListSection } from "../../../components/ui/ListSection";
import { RowPressable } from "../../../components/ui/RowPressable";
import { cn } from "../../../lib/cn";
import { IOS_SETTINGS_GROUP_RADIUS } from "../settings/iosSettingsStyle";
import type { ThreadFilterEnvironmentRow } from "./threadFilterSheet.logic";

export function ThreadFilterCheckmark(props: { readonly selected: boolean }) {
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className="size-6 shrink-0 items-center justify-center"
    >
      {props.selected ? (
        <SymbolView
          name="checkmark"
          size={18}
          tintColorClassName="accent-primary-text"
          type="monochrome"
          weight="semibold"
        />
      ) : null}
    </View>
  );
}

export interface ThreadFilterEnvironmentSectionProps {
  readonly environments: ReadonlyArray<ThreadFilterEnvironmentRow>;
  readonly selectedEnvironmentId: EnvironmentId | null;
  readonly onEnvironmentChange: (environmentId: EnvironmentId | null) => void;
}

export function EnvironmentPhaseDot(props: { readonly phase: EnvironmentConnectionPhase }) {
  if (props.phase === "connecting" || props.phase === "reconnecting") {
    return (
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        className="h-2.5 w-2.5 items-center justify-center rounded-full bg-warning-border"
      >
        <View className="h-1.5 w-1.5 rounded-full bg-warning-foreground" />
      </View>
    );
  }
  if (props.phase === "offline" || props.phase === "available") {
    return (
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        className="h-1.5 w-1.5 rounded-full border-[1.5px] border-foreground-muted"
      />
    );
  }
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className={cn(
        "h-1.5 w-1.5 rounded-full",
        props.phase === "connected"
          ? "bg-adaptive-emerald-600-400"
          : props.phase === "error"
            ? "bg-danger-foreground"
            : "bg-warning-foreground",
      )}
    />
  );
}

export function ThreadFilterEnvironmentSection(props: ThreadFilterEnvironmentSectionProps) {
  const gt = useGT();
  const rippleStyle = useResolveClassNames("bg-subtle-strong");
  if (props.environments.length <= 1) return null;

  const statusLabels: Record<EnvironmentConnectionPhase, string> = {
    connected: gt`Online`,
    connecting: gt({ context: "connection status" })`Connecting`,
    reconnecting: gt({ context: "connection status" })`Reconnecting`,
    offline: gt({ context: "connection status" })`Offline`,
    available: gt({ context: "connection status" })`Available`,
    unsupported: gt`Client not supported`,
    error: gt`Connection failed`,
  };

  return (
    <ListSection
      title={gt({ context: "filter menu heading" })`Environment`}
      radius={IOS_SETTINGS_GROUP_RADIUS}
    >
      <RowPressable
        testID="thread-filter-env-all"
        accessibilityRole="radio"
        accessibilityLabel={gt`All environments`}
        accessibilityState={{ checked: props.selectedEnvironmentId === null }}
        android_ripple={{ color: rippleStyle.backgroundColor }}
        unstable_pressDelay={Platform.OS === "android" ? 50 : undefined}
        className="bg-grouped-card"
        onPress={() => props.onEnvironmentChange(null)}
      >
        <View className="min-h-[50px] flex-row items-center gap-3 px-4 py-2.5">
          <View className="size-6 shrink-0 items-center justify-center rounded-[6px] bg-foreground/[0.08]">
            <SymbolView
              name="globe"
              size={13}
              tintColorClassName="accent-icon"
              type="monochrome"
              weight="semibold"
            />
          </View>
          <AppText textRole="body" numberOfLines={1} className="min-w-0 flex-1 text-foreground">
            {gt`All environments`}
          </AppText>
          <ThreadFilterCheckmark selected={props.selectedEnvironmentId === null} />
        </View>
      </RowPressable>

      {props.environments.map((environment) => {
        const statusLabel =
          environment.availability === "remoteControlOff"
            ? gt({ context: "connection status" })`Remote control off`
            : statusLabels[environment.connectionState];
        const isConnecting =
          environment.connectionState === "connecting" ||
          environment.connectionState === "reconnecting";
        return (
          <RowPressable
            key={environment.environmentId}
            testID={`thread-filter-env-${environment.environmentId}`}
            accessibilityRole="radio"
            accessibilityLabel={environment.label}
            accessibilityState={{ checked: environment.selected }}
            accessibilityValue={{ text: statusLabel }}
            android_ripple={{ color: rippleStyle.backgroundColor }}
            unstable_pressDelay={Platform.OS === "android" ? 50 : undefined}
            className="border-t border-border-subtle bg-grouped-card"
            onPress={() => props.onEnvironmentChange(environment.environmentId)}
          >
            <View className="min-h-[50px] flex-row items-center gap-3 px-4 py-2.5">
              <View className="size-6 shrink-0 items-center justify-center rounded-[6px] bg-foreground/[0.08]">
                <EnvironmentMachineSymbol
                  kind={environment.kind ?? "desktop"}
                  size={13}
                  tintColorClassName={
                    environment.online || isConnecting ? "accent-icon" : "accent-icon-muted"
                  }
                />
              </View>
              <View className="min-w-0 flex-1 flex-row flex-wrap items-center gap-x-1.5 gap-y-0.5">
                <AppText
                  textRole="body"
                  numberOfLines={1}
                  className={cn(
                    "max-w-full shrink",
                    environment.online || isConnecting
                      ? "text-foreground"
                      : "text-foreground-muted",
                  )}
                >
                  {environment.label}
                </AppText>
                <View className="shrink-0 flex-row items-center gap-1">
                  {/* bottega: A remote-control-off host takes the quiet offline dot, not the error dot. */}
                  <EnvironmentPhaseDot
                    phase={
                      environment.availability === "remoteControlOff"
                        ? "offline"
                        : environment.connectionState
                    }
                  />
                  <AppText
                    textRole="footnote"
                    className={cn(
                      "max-w-full",
                      isConnecting ? "text-warning-foreground" : "text-foreground-muted",
                    )}
                  >
                    {statusLabel}
                  </AppText>
                </View>
              </View>
              <ThreadFilterCheckmark selected={environment.selected} />
            </View>
          </RowPressable>
        );
      })}
    </ListSection>
  );
}
