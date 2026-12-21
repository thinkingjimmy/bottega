/**
 * [INPUT]: Workspace drill-down title, back handler, optional overflow menu actions, surface tone, and Material toolbar height.
 * [OUTPUT]: Material drill-down header bar with tappable back arrow, back title, and anchored overflow menu.
 * [POS]: Rendered inside Android WorkspaceAppBar when a workspace pane (such as Space folders) drills below root.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useGT } from "gt-react-native";
import { Pressable, View } from "react-native";

import { AndroidAnchoredMenu } from "../../../components/ui/AndroidAnchoredMenu.android";
import { AppText } from "../../../components/ui/AppText";
import { IconButton } from "../../../components/ui/IconButton";
import type { AndroidWorkspaceDrilldownProps } from "./androidWorkspaceDrilldown.logic";

// Material TopAppBar horizontal edge inset for 48dp icon buttons.
const ACTION_END_INSET = 4;

export interface AndroidWorkspaceDrilldownBarProps extends AndroidWorkspaceDrilldownProps {
  readonly title: string;
  readonly surface?: "header" | "screen";
  readonly height: number;
}

export function AndroidWorkspaceDrilldownBar(props: AndroidWorkspaceDrilldownBarProps) {
  const gt = useGT();
  const backLabel = gt`Back to ${{ target: props.title }}`;
  const textClassName = props.surface === "screen" ? "text-foreground" : "text-header-foreground";
  const tintColorClassName =
    props.surface === "screen" ? "accent-foreground" : "accent-header-foreground";

  return (
    <View
      className="flex-row items-center gap-1"
      style={{
        height: props.height,
        paddingStart: ACTION_END_INSET,
        paddingEnd: ACTION_END_INSET,
      }}
    >
      <IconButton
        accessibilityLabel={backLabel}
        icon="arrow.left"
        tintColorClassName={tintColorClassName}
        onPress={props.onBack}
      />
      <Pressable
        testID="space-drilldown-back-title"
        accessibilityRole="button"
        accessibilityLabel={backLabel}
        onPress={props.onBack}
        className="min-h-11 min-w-0 flex-1 justify-center px-1 active:opacity-70"
      >
        <AppText textRole="title" numberOfLines={1} className={textClassName}>
          {props.title}
        </AppText>
      </Pressable>
      {props.menu && props.menu.actions.length > 0 ? (
        <AndroidAnchoredMenu
          actions={props.menu.actions}
          onPressAction={({ nativeEvent }) => props.menu?.onSelect(nativeEvent.event)}
        >
          {(open) => (
            <IconButton
              accessibilityLabel={props.menu!.accessibilityLabel}
              icon="ellipsis"
              tintColorClassName={tintColorClassName}
              onPress={open}
            />
          )}
        </AndroidAnchoredMenu>
      ) : null}
    </View>
  );
}
