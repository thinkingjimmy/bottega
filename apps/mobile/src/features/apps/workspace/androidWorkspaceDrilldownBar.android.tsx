/**
 * [INPUT]: Workspace drill-down title, back handler, optional overflow menu actions, and surface tone.
 * [OUTPUT]: Material drill-down header row with tappable back arrow, back title, and anchored overflow menu.
 * [POS]: Rendered inside Android WorkspaceAppBar when a workspace pane (such as Space folders) drills below root.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { MenuAction } from "@react-native-menu/menu";
import { useGT } from "gt-react-native";
import { Pressable } from "react-native";

import { AndroidAnchoredMenu } from "../../../components/ui/AndroidAnchoredMenu.android";
import { AppText } from "../../../components/ui/AppText";
import { IconButton } from "../../../components/ui/IconButton";

export interface AndroidWorkspaceDrilldownBarProps {
  readonly title: string;
  readonly onBack: () => void;
  readonly surface?: "header" | "screen";
  readonly menu?: {
    readonly accessibilityLabel: string;
    readonly actions: MenuAction[];
    readonly onSelect: (id: string) => void;
  };
}

export function AndroidWorkspaceDrilldownBar(props: AndroidWorkspaceDrilldownBarProps) {
  const gt = useGT();
  const backLabel = gt`Back to ${{ target: props.title }}`;
  const textClassName = props.surface === "screen" ? "text-foreground" : "text-header-foreground";
  const tintColorClassName =
    props.surface === "screen" ? "accent-foreground" : "accent-header-foreground";

  return (
    <>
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
    </>
  );
}
