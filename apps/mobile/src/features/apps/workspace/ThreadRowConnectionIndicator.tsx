/**
 * [INPUT]: Host availability/approval indicator, selection state, pane role, and optional computer/branch metadata.
 * [OUTPUT]: Quiet typographic Offline / Waiting for approval / Connecting / Reconnecting indicators and row subtitle cells.
 * [POS]: Owns host availability presentation for mobile thread rows so thread-list-items stays minimal.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentListIssue } from "@t3tools/client-runtime/bottega/environment-availability";
import type { EnvironmentMachineKind } from "@t3tools/contracts/environment";
import { useGT } from "gt-react-native";
import { View } from "react-native";

import { EnvironmentMachineSymbol } from "../../../components/EnvironmentMachineSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import { cn } from "../../../lib/cn";
import { selectedThreadRowColors } from "../../threads/thread-list-row-appearance";
export type MobileRowHostIndicator = EnvironmentListIssue | "awaitingApproval";

export function threadRowConnectionLabel(
  availability: MobileRowHostIndicator,
  gt: ReturnType<typeof useGT>,
): string {
  switch (availability) {
    case "awaitingApproval":
      return gt`Waiting for approval`;
    case "connecting":
      return gt({ context: "connection status" })`Connecting`;
    case "reconnecting":
      return gt({ context: "connection status" })`Reconnecting`;
    case "offline":
      return gt({ context: "connection status" })`Offline`;
    // bottega: A computer whose remote control is off is not offline.
    case "unreachable":
      return gt`Temporarily unavailable`;
    case "restricted":
      return gt`No connection allowed on this network`;
    case "authorization":
      return gt`Waiting for authorization`;
    case "syncing":
      return gt`Updating progress`;
    case "remoteControlOff":
      return gt({ context: "connection status" })`Remote control off`;
    // The account's doing, not the user's choice at the computer.
    case "remoteControlPaused":
      return gt({ context: "connection status" })`Remote control paused`;
  }
}

export function ThreadRowConnectionIndicator(props: {
  readonly availability: MobileRowHostIndicator;
  readonly selected: boolean;
  readonly pane?: "screen" | "sidebar" | undefined;
  readonly compact?: boolean | undefined;
}) {
  const gt = useGT();
  const sidebarPane = props.pane === "sidebar";
  const isConnecting =
    props.availability === "connecting" ||
    props.availability === "reconnecting" ||
    props.availability === "syncing" ||
    props.availability === "authorization" ||
    props.availability === "awaitingApproval";

  const dot = isConnecting ? (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className={cn(
        "h-2.5 w-2.5 items-center justify-center rounded-full",
        props.selected ? "bg-thread-selected-foreground/20" : "bg-warning-border",
      )}
    >
      <View
        className={cn(
          "h-1.5 w-1.5 rounded-full",
          props.selected ? "bg-thread-selected-foreground" : "bg-warning-foreground",
        )}
      />
    </View>
  ) : (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className={cn(
        "h-1.5 w-1.5 rounded-full border-[1.5px]",
        props.selected
          ? "border-thread-selected-foreground-muted"
          : sidebarPane
            ? "border-drawer-foreground-muted"
            : "border-foreground-muted",
      )}
    />
  );

  if (props.compact) {
    return <View className="shrink-0 items-center justify-center">{dot}</View>;
  }

  return (
    <View className="shrink-0 flex-row items-center gap-1">
      {dot}
      <Text
        className={cn(
          "text-xs",
          isConnecting
            ? props.selected
              ? selectedThreadRowColors.foregroundClassName
              : "text-warning-foreground"
            : props.selected
              ? selectedThreadRowColors.mutedForegroundClassName
              : sidebarPane
                ? "text-drawer-foreground-muted"
                : "text-foreground-muted",
        )}
        numberOfLines={1}
      >
        {threadRowConnectionLabel(props.availability, gt)}
      </Text>
    </View>
  );
}

export function ThreadRowEnvironmentSubtitle(props: {
  readonly branch?: string | null | undefined;
  readonly environmentLabel: string | null;
  readonly environmentMachine?: EnvironmentMachineKind | undefined;
  readonly availability?: MobileRowHostIndicator | null | undefined;
  readonly machineIconSize: number;
  readonly selected: boolean;
  readonly pane?: "screen" | "sidebar" | undefined;
  readonly mutedForegroundClassName: string;
  readonly tertiaryForegroundClassName: string;
  readonly tertiaryIconTintClassName: string;
}) {
  const hasMetadata = Boolean(props.branch || props.environmentLabel);
  if (!hasMetadata && !props.availability) {
    return <View className="flex-1" />;
  }
  return (
    <View className="min-w-0 flex-1 flex-row items-center gap-1.5">
      {hasMetadata ? (
        <View className="min-w-0 shrink flex-row items-center gap-1">
          {props.environmentLabel && props.environmentMachine ? (
            <EnvironmentMachineSymbol
              kind={props.environmentMachine}
              size={props.machineIconSize}
              tintColorClassName={
                props.selected
                  ? selectedThreadRowColors.mutedIconTintClassName
                  : props.tertiaryIconTintClassName
              }
            />
          ) : null}
          {props.branch ? (
            <Text
              className={cn(
                "shrink text-xs text-foreground-muted",
                props.selected
                  ? selectedThreadRowColors.mutedForegroundClassName
                  : props.mutedForegroundClassName,
              )}
              numberOfLines={1}
            >
              <Text
                className={cn(
                  "font-mono text-xs",
                  props.selected
                    ? selectedThreadRowColors.mutedForegroundClassName
                    : props.mutedForegroundClassName,
                )}
              >
                {props.branch}
              </Text>
              {props.environmentLabel ? "  ·  " : null}
              {props.environmentLabel ? (
                <Text
                  className={cn(
                    "text-xs",
                    props.selected
                      ? selectedThreadRowColors.mutedForegroundClassName
                      : props.tertiaryForegroundClassName,
                  )}
                >
                  {props.environmentLabel}
                </Text>
              ) : null}
            </Text>
          ) : props.environmentLabel ? (
            <Text
              className={cn(
                "shrink text-xs",
                props.selected
                  ? selectedThreadRowColors.mutedForegroundClassName
                  : props.tertiaryForegroundClassName,
              )}
              numberOfLines={1}
            >
              {props.environmentLabel}
            </Text>
          ) : null}
        </View>
      ) : null}
      {props.availability ? (
        <ThreadRowConnectionIndicator
          availability={props.availability}
          selected={props.selected}
          pane={props.pane}
        />
      ) : null}
    </View>
  );
}
