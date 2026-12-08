/**
 * [INPUT]: Header actions, panel placement, and the current mobile theme.
 * [OUTPUT]: Android screen headers and their icon buttons.
 * [POS]: Renders native screen bars and the split Settings sidebar controls.
 * [PROTOCOL]: Update this header when making changes.
 */

import { AppActivityIndicator } from "./AppActivityIndicator";
import { Column, Text as NativeText, RNHostView } from "@expo/ui/jetpack-compose";
import { useGT } from "gt-react-native";
import { use, useState, type ReactNode } from "react";
import { View } from "react-native";

import { AndroidWorkspaceDetailPanelContext } from "./Pane";
import { ANDROID_WORKSPACE_HEADER_ICON_SIZE } from "../../lib/designTokens";
import type { AppBarProps } from "./AppBar.types";
import type { AppSymbolName } from "./AppSymbol";
import { NativeAppBar } from "./NativeAppBar.android";
import { IconButton } from "./IconButton";
import { AndroidAnchoredMenu } from "./AndroidAnchoredMenu.android";
import { splitAndroidHeaderActions } from "./headerMenu.android";
import { useScaledTextRole } from "../../features/settings/appearance/useScaledTextRole";
import { useToolbarLayout } from "./useToolbarLayout";
import { useControlTheme } from "./useControlTheme";
import { RoutedFormSheetContext } from "./RoutedFormSheetContext";

export interface AndroidHeaderAction {
  readonly accessibilityLabel: string;
  readonly icon: AppSymbolName;
  readonly onPress: () => void;
  readonly disabled?: boolean;
  readonly loading?: boolean;
  readonly selected?: boolean;
  readonly subtitle?: string;
  readonly destructive?: boolean;
  readonly iconScale?: number;
  readonly overflowOnly?: boolean;
}

export function AndroidHeaderIconButton(props: {
  readonly accessibilityLabel: string;
  readonly icon: AppSymbolName;
  readonly onPress?: () => void;
  readonly disabled?: boolean;
  readonly selected?: boolean;
  readonly iconScale?: number;
}) {
  const inDetailPanel = use(AndroidWorkspaceDetailPanelContext);
  return (
    <IconButton
      {...props}
      iconSize={inDetailPanel ? ANDROID_WORKSPACE_HEADER_ICON_SIZE : undefined}
      tintColorClassName="accent-header-foreground"
    />
  );
}

export function AndroidScreenHeader(props: {
  readonly title: string;
  readonly titleContent?: ReactNode;
  readonly subtitle?: string | null;
  readonly subtitleAccent?: boolean;
  readonly actions?: ReadonlyArray<AndroidHeaderAction>;
  readonly leading?: ReactNode;
  readonly trailing?: ReactNode;
  readonly onBack?: () => void;
  readonly embedded?: boolean;
  readonly panel?: AppBarProps["androidPanel"];
  // bottega: Allow full-bleed Android screens (e.g. PR and Issue detail) to paint the bar on bg-screen.
  readonly surface?: AppBarProps["androidSurface"];
  readonly hideBottomBorder?: boolean;
}) {
  const gt = useGT();
  const { colors } = useControlTheme();
  const screenSurface = props.surface === "screen";
  const titleTypography = useScaledTextRole("title");
  const subtitleTypography = useScaledTextRole("label");
  const inFormSheet = use(RoutedFormSheetContext);
  const { height, paddingTop, paddingBottom } = useToolbarLayout(props.embedded || inFormSheet);
  const [headerWidth, setHeaderWidth] = useState(0);
  const { visibleActions, overflowActions } = splitAndroidHeaderActions(
    props.actions ?? [],
    headerWidth >= 600,
  );

  const navigationIcon =
    props.onBack || props.leading ? (
      <View collapsable={false} className="flex-row items-center">
        {props.onBack ? (
          <AndroidHeaderIconButton
            accessibilityLabel={gt`Navigate up`}
            icon="arrow.left"
            onPress={props.onBack}
          />
        ) : null}

        {props.leading}
      </View>
    ) : undefined;
  const actions =
    visibleActions.length > 0 || overflowActions.length > 0 || props.trailing ? (
      <View collapsable={false} className="flex-row items-center">
        {visibleActions.map((action) =>
          action.loading ? (
            <View
              key={action.accessibilityLabel}
              accessibilityLabel={action.accessibilityLabel}
              className="size-12 items-center justify-center"
            >
              <AppActivityIndicator colorClassName="accent-header-foreground" />
            </View>
          ) : (
            <AndroidHeaderIconButton
              key={action.accessibilityLabel}
              accessibilityLabel={action.accessibilityLabel}
              disabled={action.disabled}
              selected={action.selected}
              icon={action.icon}
              iconScale={action.iconScale}
              onPress={action.onPress}
            />
          ),
        )}
        {overflowActions.length > 0 ? (
          <AndroidAnchoredMenu
            actions={overflowActions.map((action, index) => ({
              id: String(index),
              title: action.accessibilityLabel,
              subtitle: action.subtitle,
              state: action.selected ? "on" : undefined,
              attributes: {
                disabled: Boolean(action.disabled),
                destructive: action.destructive,
              },
            }))}
            onPressAction={({ nativeEvent }) =>
              overflowActions[Number(nativeEvent.event)]?.onPress()
            }
          >
            {(open) => (
              <AndroidHeaderIconButton
                accessibilityLabel={gt`More actions`}
                icon="ellipsis"
                onPress={open}
              />
            )}
          </AndroidAnchoredMenu>
        ) : null}
        {props.trailing}
      </View>
    ) : undefined;

  return (
    <View
      onLayout={(event) => setHeaderWidth(event.nativeEvent.layout.width)}
      className={
        props.panel
          ? "border-b border-header-border"
          : screenSurface
            ? "border-b border-header-border bg-screen"
            : "border-b border-header-border bg-header"
      }
      style={{
        paddingTop: props.panel ? 0 : paddingTop,
        paddingBottom,
        borderBottomWidth: props.hideBottomBorder ? 0 : undefined,
      }}
    >
      {inFormSheet ? (
        <View
          pointerEvents="none"
          className="absolute top-1 h-1 w-8 self-center rounded-full bg-header-foreground/40"
        />
      ) : null}
      {props.panel === "sidebar" ? (
        // bottega: Keep the Back button in the sidebar's layout from the first frame.
        <View className="flex-row items-center px-[4px]" style={{ height }}>
          {navigationIcon}
          <View className="flex-1" />
          {actions}
        </View>
      ) : (
        <NativeAppBar
          transparent={props.panel === "content" || screenSurface}
          navigationIcon={navigationIcon}
          title={
            props.titleContent ? (
              <RNHostView matchContents={{ vertical: true }}>
                <View collapsable={false}>{props.titleContent}</View>
              </RNHostView>
            ) : !props.subtitle ? (
              <NativeText
                color={colors[screenSurface ? "--color-foreground" : "--color-header-foreground"]}
                maxLines={1}
                overflow="ellipsis"
                style={titleTypography}
              >
                {props.title}
              </NativeText>
            ) : (
              <Column>
                <NativeText
                  color={colors[screenSurface ? "--color-foreground" : "--color-header-foreground"]}
                  maxLines={1}
                  overflow="ellipsis"
                  style={titleTypography}
                >
                  {props.title}
                </NativeText>
                {props.subtitle ? (
                  <NativeText
                    color={
                      props.subtitleAccent
                        ? colors["--color-primary-text"]
                        : colors["--color-foreground-muted"]
                    }
                    maxLines={1}
                    overflow="ellipsis"
                    style={subtitleTypography}
                  >
                    {props.subtitle}
                  </NativeText>
                ) : null}
              </Column>
            )
          }
          actions={actions}
        />
      )}
    </View>
  );
}
