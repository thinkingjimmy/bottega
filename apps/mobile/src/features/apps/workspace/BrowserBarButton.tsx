/**
 * [INPUT]: BrowserBar theme ink, control slots, address content, editor state, and pane sizing hooks.
 * [OUTPUT]: Shared browser controls, grouped Open Artifact actions, scrolling, background and pane-layout hooks.
 * [POS]: Owns Bottega's uniform browser bar chrome and pane alignment so inherited BrowserBar.tsx stays minimal.
 * [PROTOCOL]: Update this header when making changes.
 */

import { BlurView } from "expo-blur";
import { GlassView } from "expo-glass-effect";
import { createContext, use, useState, type ReactNode } from "react";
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

import { AppActivityIndicator } from "../../../components/ui/AppActivityIndicator";
import { SymbolView, type AppSymbolName } from "../../../components/ui/AppSymbol";
import { AndroidWorkspaceDetailPanelContext } from "../../../components/ui/Pane";
import { useAndroidControlSizing } from "../../../components/ui/useAndroidControlSizing";
import { useToolbarLayout } from "../../../components/ui/useToolbarLayout";
import { WORKSPACE_PANEL_GUTTER } from "../../../lib/designTokens";
import { isDarkThemeColor, themeColorWithAlpha } from "../../../lib/mobileTheme";
import { NATIVE_LIQUID_GLASS_SUPPORTED } from "../../../native/native-glass";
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
import type { BrowserBarSlotButton, BrowserBarSlots } from "./inspectorChrome.logic";

export type BrowserBarInk = "light" | "dark";

export interface BrowserBarChromeContextValue extends BrowserBarControlMetrics {
  readonly ink: BrowserBarInk;
  readonly plain?: boolean;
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
  if (NATIVE_LIQUID_GLASS_SUPPORTED) {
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
  readonly loading?: boolean;
  readonly testID?: string;
}) {
  const { ink, controlSize, touchSize, iconSize, plain } = use(BrowserBarChromeContext);
  const resolvedIcon: AppSymbolName =
    props.icon === "ellipsis" ? { ios: "ellipsis", android: "more_vert" } : props.icon;
  const boxStyle = { width: touchSize, height: touchSize } as const;
  const color = ink === "light" ? "#ffffff" : "#000000";
  const glyph = props.loading ? (
    <AppActivityIndicator color={color} />
  ) : (
    <SymbolView name={resolvedIcon} size={iconSize} tintColor={color} />
  );
  const content = plain ? (
    glyph
  ) : (
    <BrowserBarGlass
      ink={ink}
      className="items-center justify-center rounded-full"
      style={{ width: controlSize, height: controlSize, borderRadius: controlSize / 2 }}
    >
      {glyph}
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
        {content}
      </View>
    );
  }

  return (
    <Pressable
      testID={props.testID}
      accessibilityRole="button"
      accessibilityLabel={props.accessibilityLabel}
      accessibilityState={{ busy: !!props.loading }}
      disabled={props.loading}
      android_ripple={{
        color: ink === "light" ? "rgba(255,255,255,0.16)" : "rgba(0,0,0,0.12)",
        borderless: true,
        radius: controlSize / 2,
      }}
      className="items-center justify-center"
      style={boxStyle}
      onPress={props.onPress}
    >
      {content}
    </Pressable>
  );
}

function slotButton(button: BrowserBarSlotButton) {
  return (
    <BrowserBarControl
      key={button.key}
      icon={button.icon}
      accessibilityLabel={button.label}
      onPress={button.onPress}
    />
  );
}

/** Home shares a single glass background between actions on iOS and uses plain icons on Android. */
function EditorActions({ children }: { readonly children: ReactNode }) {
  const chrome = use(BrowserBarChromeContext);
  if (!NATIVE_LIQUID_GLASS_SUPPORTED) {
    return <View className="flex-row items-center">{children}</View>;
  }
  return (
    <BrowserBarChromeContext value={{ ...chrome, plain: true }}>
      <BrowserBarGlass
        ink={chrome.ink}
        className="flex-row items-center rounded-full"
        style={{ height: chrome.controlSize, gap: 12 }}
      >
        {children}
      </BrowserBarGlass>
    </BrowserBarChromeContext>
  );
}

/** An editor stays expanded and its scrolls must not collapse the next web page. */
export function useBrowserBarScroll(artifact = false, holdExpanded = false) {
  const [scrolledDown, setScrolledDown] = useState(false);
  return {
    compact: scrolledDown && !artifact && !holdExpanded,
    setScrolledDown: (down: boolean) => setScrolledDown(!artifact && down),
  };
}

/** A regular tab keeps its address. An editor leaves the same flexible space between actions. */
export function BrowserBarRow(props: {
  readonly ink: BrowserBarInk;
  readonly metrics: BrowserBarControlMetrics;
  readonly narrow: boolean;
  readonly slots: BrowserBarSlots;
  readonly artifact: boolean;
  readonly browserActions: ReactNode;
  readonly trailing: ReactNode;
  readonly children: ReactNode;
}) {
  const rowLayout = resolveBrowserBarRowLayout({
    platform: Platform.OS === "android" ? "android" : "ios",
    narrow: props.narrow,
  });
  const plain = props.artifact && !NATIVE_LIQUID_GLASS_SUPPORTED;
  return (
    <BrowserBarChromeContext value={{ ink: props.ink, ...props.metrics, plain }}>
      <View className={rowLayout.className}>
        {props.slots.leading.map(slotButton)}
        {props.artifact ? <View className="flex-1" /> : props.children}
        {props.browserActions}
        {props.artifact && props.trailing ? (
          <EditorActions>{props.trailing}</EditorActions>
        ) : (
          props.trailing
        )}
        {props.slots.trailing.map(slotButton)}
      </View>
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
