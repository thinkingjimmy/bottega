/**
 * [INPUT]: iOS system tab bar state, active Space drill-down header state, and Space's create-sheet trigger.
 * [OUTPUT]: Space drill-down header hook, back-title component, and native UIKit left back / right folder-menu / Create toolbar items.
 * [POS]: Owns iOS WorkspaceRootScreen Space header integration for Space Home and Project/Subfolder drill-down so WorkspaceRootScreen stays minimal.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { useGT } from "gt-react-native";
import type { ReactNode } from "react";
import { Pressable } from "react-native";

import { AppText } from "../../../components/ui/AppText";
import { createNativeHeaderMenu } from "../../../components/ui/nativeHeaderMenu.ios";
import { Toolbar } from "../../../components/ui/Toolbar";
import { useSystemWorkspaceTabBar } from "../../layout/workspace/useSystemWorkspaceTabBar";
import { triggerSpaceCreate } from "../space/spaceCreateTrigger";
import {
  spaceDrilldownHeaderAtom,
  type SpaceDrilldownHeaderState,
} from "../space/spaceFoldersState";

export interface IosSpaceDrilldownHeaderBinding {
  readonly active: boolean;
  readonly state: SpaceDrilldownHeaderState | null;
  readonly hasFolderMenu: boolean;
  readonly optionsKey: string | null;
}

export function useIosSpaceDrilldownHeader(enabled: boolean): IosSpaceDrilldownHeaderBinding {
  const state = useAtomValue(spaceDrilldownHeaderAtom);
  const active = enabled && state !== null;
  const hasFolderMenu =
    active && Boolean(state.folderMenuItems && state.folderMenuItems.length > 0);
  return {
    active,
    state: active ? state : null,
    hasFolderMenu,
    optionsKey: active ? `${state.locationKey}:${hasFolderMenu ? "menu" : "none"}` : null,
  };
}

export function IosSpaceHeaderTitle(props: {
  readonly drilldown: IosSpaceDrilldownHeaderBinding;
  readonly columnWidth: number;
  readonly fallback: ReactNode;
}) {
  const gt = useGT();
  const { drilldown } = props;
  if (!drilldown.active || !drilldown.state) {
    return props.fallback;
  }
  const { backLabel, onBack } = drilldown.state;
  return (
    <Pressable
      testID="space-drilldown-back-title"
      accessibilityRole="button"
      accessibilityLabel={gt`Back to ${{ target: backLabel }}`}
      onPress={onBack}
      style={{
        maxWidth: Math.max(0, props.columnWidth - 160),
        minHeight: 32,
        justifyContent: "center",
      }}
      className="active:opacity-70"
    >
      <AppText numberOfLines={1} className="text-[16px] font-t3-medium text-foreground">
        {backLabel}
      </AppText>
    </Pressable>
  );
}

export function IosSpaceHeaderCreateAction() {
  const gt = useGT();
  const systemTabBar = useSystemWorkspaceTabBar();
  const drilldown = useAtomValue(spaceDrilldownHeaderAtom);

  const hasFolderMenu = Boolean(drilldown?.folderMenuItems && drilldown.folderMenuItems.length > 0);
  const hasRightToolbar = systemTabBar || hasFolderMenu;

  if (!drilldown && !systemTabBar) return null;

  return (
    <>
      {drilldown ? (
        <Toolbar placement="left">
          <Toolbar.Button
            identifier="space-drilldown-back"
            accessibilityLabel={gt`Back to ${{ target: drilldown.backLabel }}`}
            icon="chevron.left"
            onPress={drilldown.onBack}
            separateBackground
          />
        </Toolbar>
      ) : null}
      {hasRightToolbar ? (
        <Toolbar placement="right">
          {hasFolderMenu && drilldown?.folderMenuItems
            ? createNativeHeaderMenu({
                title: drilldown.folderMenuTitle ?? gt`Folder actions`,
                icon: "ellipsis",
                items: drilldown.folderMenuItems,
                separateBackground: !systemTabBar,
              })
            : null}
          {systemTabBar ? (
            <Toolbar.Button
              identifier="workspace-space-create"
              accessibilityLabel={gt`Create`}
              icon="plus"
              onPress={triggerSpaceCreate}
            />
          ) : null}
        </Toolbar>
      ) : null}
    </>
  );
}
