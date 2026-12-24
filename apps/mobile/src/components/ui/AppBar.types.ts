/**
 * [INPUT]: React content and the shared menu and action types.
 * [OUTPUT]: The cross-platform AppBar props and supporting control types.
 * [POS]: Defines the contracts used by the platform app bar renderers.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ReactNode, RefObject } from "react";
import type { ColorValue } from "react-native";
import type { SearchBarCommands } from "react-native-screens";
import type { AppSymbolName } from "./AppSymbol";

export interface AppBarAction {
  readonly accessibilityLabel: string;
  readonly icon: AppSymbolName;
  readonly onPress: () => void;
  readonly disabled?: boolean;
  readonly loading?: boolean;
  readonly selected?: boolean;
  readonly tintColor?: ColorValue;
  /** Android overflow menu: the row's second line. */
  readonly subtitle?: string;
  readonly destructive?: boolean;
  /** Android: scales the toolbar glyph, for one that overshoots its neighbours' bounds. */
  readonly iconScale?: number;
  /** Android: always in the overflow menu, never a toolbar button. */
  readonly overflowOnly?: boolean;
  /** iOS: false shares one glass capsule with neighbouring items. Defaults to true. */
  readonly separateBackground?: boolean;
}

export type AppBarMenuItem =
  | {
      readonly id: string;
      readonly title: string;
      readonly icon?: string;
      /** Android: tints the icon, such as a label's color dot. */
      readonly iconColor?: ColorValue;
      readonly subtitle?: string;
      readonly disabled?: boolean;
      readonly selected?: boolean;
      readonly destructive?: boolean;
      readonly onPress: () => void;
    }
  | {
      readonly id: string;
      readonly title?: string;
      readonly icon?: string;
      readonly inline?: boolean;
      readonly items: ReadonlyArray<AppBarMenuItem>;
    };

export interface AppBarMenu {
  readonly title: string;
  readonly icon: AppSymbolName;
  readonly status?: string;
  readonly separateBackground?: boolean;
  readonly items: ReadonlyArray<AppBarMenuItem>;
  // bottega: Allow filter triggers to open a unified Sheet with an active-count badge.
  readonly badge?: string | undefined;
  readonly testID?: string | undefined;
  readonly hidden?: boolean | undefined;
  readonly onPress?: (() => void) | undefined;
  readonly sheet?: ReactNode;
}

export interface AppBarConfirm {
  readonly label: string;
  /** Goes on to another page. iOS then draws an arrow, as a checkmark says it is done. */
  readonly forward?: boolean;
  readonly onPress: () => void;
  readonly disabled?: boolean;
  readonly loading?: boolean;
}

export interface AppBarSearch {
  // bottega: A tabbed sheet can dismiss an active UIKit search before changing its toolbar.
  readonly nativeRef?: RefObject<SearchBarCommands | null>;
  readonly value: string;
  readonly onChangeText: (value: string) => void;
  // bottega: Forward the submitted native text so immediate submit after paste does not read a lagging query prop.
  readonly onSubmit?: (value: string) => boolean | void;
  readonly placeholder: string;
  /** Defaults to the placeholder. */
  readonly accessibilityLabel?: string;
  // bottega: Add trigger mode and testID for modal search buttons on Settings headers.
  readonly mode?: "inline" | "collapsible" | "trigger";
  readonly testID?: string | undefined;
  readonly compactToolbar?: boolean;
  readonly compactPlaceholder?: string;
  readonly closeAccessibilityLabel?: string;
  readonly clearAccessibilityLabel?: string;
  /** Controlled open state. The owner then also handles back and the keyboard shortcut. */
  readonly active?: boolean;
  readonly onOpen?: () => void;
  readonly onClose?: () => void;
}

export interface AppBarProps {
  readonly title: string;
  readonly titleMenu?: {
    readonly items: ReadonlyArray<AppBarMenuItem>;
    readonly paneWidth: number;
  };
  /** Android: replaces the title text, such as the brand title. iOS ignores it. */
  readonly titleContent?: ReactNode;
  readonly subtitle?: string | null;
  /** Draws the subtitle in the accent color. */
  readonly subtitleAccent?: boolean;
  // bottega: Allow inspector screens to place a leading action (e.g., maximize) in the first left slot.
  readonly leadingAction?: Pick<
    AppBarAction,
    "accessibilityLabel" | "icon" | "onPress" | "disabled" | "selected"
  >;
  readonly actions?: ReadonlyArray<AppBarAction>;
  /**
   * Pull-to-refresh is the gesture on both platforms. Android also lists this in the overflow
   * menu, or shows it as a button in a bottom sheet, where the sheet owns the pull.
   */
  readonly refresh?: Pick<AppBarAction, "accessibilityLabel" | "disabled" | "onPress">;
  readonly menus?: ReadonlyArray<AppBarMenu>;
  // bottega: A tab can explicitly clear the preceding tab's native search toolbar.
  readonly search?: AppBarSearch | null;
  readonly hideBarWithBottomSearch?: boolean;
  readonly onBack?: () => void;
  /** Back runs `onBack` and swipe-back is off, so a `usePreventRemove` guard sees it first. */
  readonly guardBack?: boolean;
  /**
   * Back for a page whose parent is the workspace list. Hidden in split view, where the list is
   * beside the page; shown even when the page opened with nothing beneath it.
   */
  readonly onBackToList?: () => void;
  /**
   * iOS: a labelled compose button beside the sidebar button in split view. The Duo's column bar
   * and Android's sidebar compose on their own, so they ignore it.
   */
  readonly onCompose?: () => void;
  /**
   * The bar of a sheet or modal: a close button leads the bar in place of Back and the sidebar
   * button, on both platforms.
   */
  readonly onClose?: () => void;
  /** Defaults to "Close". */
  readonly closeAccessibilityLabel?: string;
  /** A sheet's confirm button, last in the bar. */
  readonly confirm?: AppBarConfirm;
  /** Android: replaces the sidebar button at the start of the bar. */
  readonly leading?: ReactNode;
  /**
   * Workspace shell only: a second bar inside a route whose own bar is drawn elsewhere, such as
   * a workspace tab pane. Leaves route options alone; iOS draws nothing. Screens never set it.
   */
  readonly embedded?: boolean;
  /** Android: an action-only sidebar bar or a content bar inside the split workspace. */
  readonly androidPanel?: "sidebar" | "content" | undefined;
  // bottega: Allow full-bleed Android screens (e.g. PR and Issue detail) to paint the bar on bg-screen.
  readonly androidSurface?: "header" | "screen" | undefined;
  /** A bar at the top of a sheet that is not a route (routed sheets are detected). */
  readonly sheet?: boolean;
  readonly backInSplitView?: {
    readonly accessibilityLabel: string;
    readonly icon: string;
    readonly separateBackground?: boolean;
    readonly onPress?: () => void;
  };
  readonly hideBottomBorder?: boolean;
  readonly trailing?: ReactNode;
  readonly matchSearchSurface?: boolean;
  readonly optionsVersion?: unknown;
}
