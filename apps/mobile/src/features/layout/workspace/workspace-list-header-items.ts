/**
 * [INPUT]: Available search trigger, filter choices or sheet trigger, and optional Settings navigation.
 * [OUTPUT]: Native header buttons for the workspace thread list.
 * [POS]: Supplies the iOS fallback sidebar with its search trigger, filter trigger or menu, and settings button.
 * [PROTOCOL]: Update this header when making changes.
 */

import type {
  NativeStackHeaderItem,
  NativeStackHeaderItemMenu,
} from "@react-navigation/native-stack";
import { mSource, msg } from "gt-react-native";

import type { AppBarMenuItem } from "../../../components/ui/AppBar.types";
import type { MessageResolver } from "../../../i18n/messages";
import { withNativeGlassHeaderItem } from "../native-glass-header-items";

type NativeHeaderMenuItems = NativeStackHeaderItemMenu["menu"]["items"];
type NativeHeaderIcon = NonNullable<Extract<NativeStackHeaderItem, { type: "button" }>["icon"]>;

function sfSymbolIcon(name: string): NativeHeaderIcon {
  return { type: "sfSymbol", name: name as never };
}

function toNativeHeaderMenuItems(items: ReadonlyArray<AppBarMenuItem>): NativeHeaderMenuItems {
  return items.map((item) =>
    "items" in item
      ? {
          type: "submenu" as const,
          label: item.title ?? "",
          items: toNativeHeaderMenuItems(item.items),
        }
      : {
          type: "action" as const,
          label: item.title,
          description: item.subtitle,
          onPress: item.onPress,
          state: item.selected ? ("on" as const) : undefined,
        },
  );
}

/** The sidebar column's bar items, as native header items so the title can size around them. */
export function createWorkspaceListHeaderItems(input: {
  readonly search?:
    | {
        readonly accessibilityLabel: string;
        readonly onPress: () => void;
      }
    | undefined;
  readonly filter: {
    readonly accessibilityLabel: string;
    readonly icon: string;
    readonly title: string;
    readonly items: ReadonlyArray<AppBarMenuItem>;
    readonly onPress?: (() => void) | undefined;
  };
  readonly onOpenSettings?: () => void;
  readonly resolve?: MessageResolver;
}): NativeStackHeaderItem[] {
  const resolve = input.resolve ?? mSource;
  return [
    ...(input.search
      ? [
          withNativeGlassHeaderItem({
            type: "button",
            axisBehavior: "horizontalOnly",
            label: "",
            accessibilityLabel: input.search.accessibilityLabel,
            icon: sfSymbolIcon("magnifyingglass"),
            onPress: input.search.onPress,
          }),
        ]
      : []),
    ...(input.filter.onPress
      ? [
          withNativeGlassHeaderItem({
            type: "button",
            axisBehavior: "horizontalOnly",
            label: "",
            accessibilityLabel: input.filter.accessibilityLabel,
            icon: sfSymbolIcon(input.filter.icon),
            onPress: input.filter.onPress,
          }),
        ]
      : input.filter.items.length > 0
        ? [
            withNativeGlassHeaderItem({
              type: "menu",
              axisBehavior: "horizontalOnly",
              label: "",
              accessibilityLabel: input.filter.accessibilityLabel,
              icon: sfSymbolIcon(input.filter.icon),
              menu: {
                title: input.filter.title,
                items: toNativeHeaderMenuItems(input.filter.items),
              },
            }),
          ]
        : []),
    ...(input.onOpenSettings
      ? [
          withNativeGlassHeaderItem({
            type: "button",
            axisBehavior: "horizontalOnly",
            label: resolve(msg("Settings")),
            accessibilityLabel: resolve(msg("Open settings")),
            icon: sfSymbolIcon("gearshape"),
            onPress: input.onOpenSettings,
          }),
        ]
      : []),
  ];
}
