/**
 * [INPUT]: Active Base dock state, keyboard visibility, safe-area inset, and action callback.
 * [OUTPUT]: System iOS Liquid Glass bottom UIToolbar (left grouped action pill + right translucent glass Add circle) and pass-through host.
 * [POS]: Replaces Base's WebView action dock on narrow iOS screens via native UINavigationController toolbarItems.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { BaseDock, BaseDockAction } from "@t3tools/contracts/bottega";
import { useGT } from "gt-react-native";
import type { ReactNode } from "react";
import { View } from "react-native";
import { Toolbar } from "../../components/ui/Toolbar";
import { useControlTheme } from "../../components/ui/useControlTheme";
import { useSoftKeyboardShowing } from "../keyboard/useSoftKeyboardShowing";
import { resolveBaseDockItemLabel, resolveBaseDockSelectionLabel } from "./BaseNativeDock.labels";
import { resolveBaseDockIosIcon, resolveVisibleBaseDock } from "./BaseNativeDock.logic";

export interface BaseNativeDockHostProps {
  readonly enabled: boolean;
  readonly dock: BaseDock | null;
  readonly bottomInset: number;
  readonly onAction: (action: BaseDockAction) => void;
  readonly children: ReactNode;
}

export function BaseNativeDockHost(props: BaseNativeDockHostProps) {
  const gt = useGT();
  const { colors } = useControlTheme();
  const keyboardVisible = useSoftKeyboardShowing();
  const visibleDock = resolveVisibleBaseDock({
    enabled: props.enabled,
    dock: props.dock,
    keyboardVisible,
  });

  return (
    <View className="flex-1">
      {props.children}
      {visibleDock?.mode === "actions" ? (
        <Toolbar placement="bottom">
          {visibleDock.items.map((item) => (
            <Toolbar.Button
              key={item.id}
              identifier={`base-dock-${item.id}`}
              icon={resolveBaseDockIosIcon(item)}
              accessibilityLabel={resolveBaseDockItemLabel(item, gt)}
              disabled={item.disabled}
              onPress={() => props.onAction(item.id)}
            />
          ))}
          <Toolbar.Spacer flexible />
          <Toolbar.Button
            identifier="base-dock-add"
            icon="plus"
            accessibilityLabel={gt`Add row`}
            disabled={!visibleDock.canAdd}
            onPress={() => props.onAction("add")}
          />
        </Toolbar>
      ) : visibleDock?.mode === "selection" ? (
        <Toolbar placement="bottom">
          <Toolbar.Button
            identifier="base-dock-selection-clear"
            label={gt`Clear`}
            accessibilityLabel={gt`Clear`}
            onPress={() => props.onAction("selection-clear")}
          />
          <Toolbar.Spacer flexible />
          <Toolbar.Button
            identifier="base-dock-selection-count"
            label={resolveBaseDockSelectionLabel(visibleDock.count, gt)}
            accessibilityLabel={resolveBaseDockSelectionLabel(visibleDock.count, gt)}
            disabled
          />
          <Toolbar.Spacer flexible />
          <Toolbar.Button
            identifier="base-dock-selection-delete"
            icon="trash"
            accessibilityLabel={gt`Delete`}
            disabled={visibleDock.count === 0}
            tintColor={visibleDock.count > 0 ? colors["--color-danger-foreground"] : undefined}
            onPress={() => props.onAction("selection-delete")}
          />
        </Toolbar>
      ) : null}
    </View>
  );
}
