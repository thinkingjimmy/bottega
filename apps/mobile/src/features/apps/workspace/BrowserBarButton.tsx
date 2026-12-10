/**
 * [INPUT]: BrowserBar theme ink, control metrics, surface resolution, and Android compact toolbar sizing hooks.
 * [OUTPUT]: Shared Glass surface, BrowserBarBackdrop, BrowserBarChromeProvider, unified BrowserBarControl button, and pane-layout hooks.
 * [POS]: Owns Bottega's uniform browser bar chrome and pane alignment so inherited BrowserBar.tsx stays minimal.
 * [PROTOCOL]: Update this header when making changes.
 */

import { BlurView } from "expo-blur";
import { GlassView, isGlassEffectAPIAvailable } from "expo-glass-effect";
import { createContext, use, type ReactNode } from "react";
import {
  Platform,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { withUniwind } from "uniwind";

import { SymbolView, type AppSymbolName } from "../../../components/ui/AppSymbol";
import { AndroidWorkspaceDetailPanelContext } from "../../../components/ui/Pane";
import { useAndroidControlSizing } from "../../../components/ui/useAndroidControlSizing";
import { useToolbarLayout } from "../../../components/ui/useToolbarLayout";
import { WORKSPACE_PANEL_GUTTER } from "../../../lib/designTokens";
import { isDarkThemeColor, themeColorWithAlpha } from "../../../lib/mobileTheme";
import { WorkspaceColumnMetricsContext } from "../../../native/v5-workspace-context";
import { useAppearancePreferences } from "../../settings/appearance/AppearancePreferencesProvider";
import { useScaledTextRole } from "../../settings/appearance/useScaledTextRole";
import {
  resolveBrowserBarControlMetrics,
  resolveBrowserBarPaneLayout,
  resolveBrowserBarRowLayout,
  resolveBrowserBarSurface,
  type BrowserBarControlMetrics,
  type BrowserBarPaneLayout,
  type BrowserBarSurface,
} from "./browserBarChrome.logic";
import { useIsInlineInspector } from "./inspectorChrome";

export type BrowserBarInk = "light" | "dark";

export interface BrowserBarChromeContextValue extends BrowserBarControlMetrics {
  readonly ink: BrowserBarInk;
}

const DEFAULT_BROWSER_BAR_CONTEXT: BrowserBarChromeContextValue = {
  ink: "dark",
  controlSize: 44,
  touchSize: 44,
  iconSize: 19,
  reloadWidth: 36,
};

const BrowserBarChromeContext = createContext<BrowserBarChromeContextValue>(
  DEFAULT_BROWSER_BAR_CONTEXT,
);

const StyledGlassView = withUniwind(GlassView, { style: { fromClassName: "className" } });

/** Liquid glass where iOS has it, matched to the page's lightness rather than the app's. */
export function BrowserBarGlass(props: {
  readonly ink: BrowserBarInk;
  readonly className?: string;
  readonly style?: StyleProp<ViewStyle>;
  readonly children: ReactNode;
}) {
  if (Platform.OS === "ios" && isGlassEffectAPIAvailable()) {
    return (
      <StyledGlassView
        glassEffectStyle="regular"
        colorScheme={props.ink === "light" ? "dark" : "light"}
        isInteractive
        className={props.className}
        style={props.style}
      >
        {props.children}
      </StyledGlassView>
    );
  }
  return (
    <View
      className={props.className}
      style={[
        {
          backgroundColor: props.ink === "light" ? "rgba(255,255,255,0.12)" : "rgba(0,0,0,0.06)",
        },
        props.style,
      ]}
    >
      {props.children}
    </View>
  );
}

/**
 * Circular browser bar action button shared by built-in BrowserBar controls (maximize, back, close)
 * and caller-supplied trailing controls (artifact options, tab menu, PiP, tabs).
 * On Android, wraps the 40dp visual circle in a genuine 48dp touch box so both standalone buttons
 * and AndroidAnchoredMenu triggers keep a 48dp hit target.
 */
export function BrowserBarControl(props: {
  readonly icon: AppSymbolName;
  readonly accessibilityLabel: string;
  readonly onPress?: () => void;
}) {
  const { ink, controlSize, touchSize, iconSize } = use(BrowserBarChromeContext);
  const resolvedIcon: AppSymbolName =
    props.icon === "ellipsis" ? { ios: "ellipsis", android: "more_vert" } : props.icon;
  const boxStyle = { width: touchSize, height: touchSize } as const;
  const circle = (
    <BrowserBarGlass
      ink={ink}
      className="items-center justify-center rounded-full"
      style={{ width: controlSize, height: controlSize, borderRadius: controlSize / 2 }}
    >
      <SymbolView
        name={resolvedIcon}
        size={iconSize}
        tintColor={ink === "light" ? "#ffffff" : "#000000"}
      />
    </BrowserBarGlass>
  );

  if (props.onPress === undefined) {
    return (
      <View
        accessible
        accessibilityRole="button"
        accessibilityLabel={props.accessibilityLabel}
        className="items-center justify-center"
        style={boxStyle}
      >
        {circle}
      </View>
    );
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.accessibilityLabel}
      android_ripple={{
        color: ink === "light" ? "rgba(255,255,255,0.16)" : "rgba(0,0,0,0.12)",
        borderless: true,
        radius: controlSize / 2,
      }}
      className="items-center justify-center"
      style={boxStyle}
      onPress={props.onPress}
    >
      {circle}
    </Pressable>
  );
}

/** Provides unified ink/sizing context and platform-aligned row spacing around BrowserBar controls. */
export function BrowserBarRow(props: {
  readonly ink: BrowserBarInk;
  readonly metrics: BrowserBarControlMetrics;
  readonly narrow: boolean;
  readonly children: ReactNode;
}) {
  const rowLayout = resolveBrowserBarRowLayout({
    platform: Platform.OS === "android" ? "android" : "ios",
    narrow: props.narrow,
  });
  return (
    <BrowserBarChromeContext value={{ ink: props.ink, ...props.metrics }}>
      <View className={rowLayout.className}>{props.children}</View>
    </BrowserBarChromeContext>
  );
}

/** Paints the bar background: workspace solid surface in inline third columns, frosted Safari bar elsewhere. */
export function BrowserBarBackdrop(props: {
  readonly surface: BrowserBarSurface;
  readonly ink: BrowserBarInk;
}) {
  return (
    <>
      {props.surface.useBlur ? (
        <BlurView
          pointerEvents="none"
          intensity={60}
          tint={props.ink === "light" ? "dark" : "light"}
          style={StyleSheet.absoluteFill}
        />
      ) : null}
      <View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          {
            backgroundColor:
              props.surface.surfaceAlpha < 1
                ? themeColorWithAlpha(props.surface.surface, props.surface.surfaceAlpha)
                : props.surface.surface,
          },
        ]}
      />
    </>
  );
}

export function useBrowserBarTheme(input: {
  readonly inPane: boolean;
  readonly rowHeight: number;
  readonly pageColor: string | null | undefined;
}) {
  const { themeVariables } = useAppearancePreferences();
  const inInlineInspector = useIsInlineInspector();
  const { scale } = useAndroidControlSizing();
  const platform = Platform.OS === "android" ? "android" : "ios";
  const surface = resolveBrowserBarSurface({
    platform,
    inInlineInspector: input.inPane && inInlineInspector,
    pageColor: input.pageColor,
    screenColor: themeVariables["--color-screen"],
    sheetColor: themeVariables["--color-sheet-solid"],
  });
  const ink: BrowserBarInk = isDarkThemeColor(surface.surface) ? "light" : "dark";
  const inkColor = ink === "light" ? "#ffffff" : "#000000";
  const metrics = resolveBrowserBarControlMetrics({
    platform,
    scale,
    rowHeight: input.rowHeight,
  });
  return {
    surface,
    ink,
    inkColor,
    metrics,
    inInlineInspector: input.inPane && inInlineInspector,
  };
}

export function useBrowserBarPaneGeometry(barInset: number): BrowserBarPaneLayout {
  const columns = use(WorkspaceColumnMetricsContext);
  const inDetailPanel = use(AndroidWorkspaceDetailPanelContext);
  const toolbar = useToolbarLayout();
  const title = useScaledTextRole("title");
  const { buttonSize } = useAndroidControlSizing();
  const { fontScale } = useWindowDimensions();
  const androidCompactHeight = Math.max(buttonSize, Math.ceil(title.lineHeight * fontScale + 1));
  const detailPanelTop = columns?.byColumn.get("detail-panel")?.safeArea.top;
  const emptyDetailTop = columns?.byColumn.get("empty-detail")?.safeArea.top;
  const primaryColumnTop = columns?.byColumn.get("primary")?.safeArea.top;

  return resolveBrowserBarPaneLayout({
    platform: Platform.OS === "android" ? "android" : "ios",
    inDetailPanel,
    barInset,
    detailPanelTop,
    emptyDetailTop,
    primaryColumnTop,
    panelTopGutter: WORKSPACE_PANEL_GUTTER,
    androidCompactHeight,
    androidToolbarHeight: toolbar.height,
  });
}
