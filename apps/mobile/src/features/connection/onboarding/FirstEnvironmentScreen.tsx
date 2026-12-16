/**
 * [INPUT]: Mobile theme, launch sky textures, hinge/layout metrics, and setup page content.
 * [OUTPUT]: Scheme B first-connection layout shell, shared onboarding screen color, shared loading view, pure welcome screen, and inline notice.
 * [POS]: Shared shell for onboarding pages with Foldable/iPad adaptation and Android Back handling.
 * [PROTOCOL]: Update this header when making changes.
 */

import { BOTTEGA_ANDROID_LAUNCH } from "@t3tools/shared/bottega/mark";
import { Image } from "expo-image";
import { useGT } from "gt-react-native";
import { useEffect, useEffectEvent, useState, type ReactNode } from "react";
import {
  BackHandler,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { useResolveClassNames } from "uniwind";

import { AppActivityIndicator } from "../../../components/ui/AppActivityIndicator";
import { SymbolView, type AppSymbolName } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import { cn } from "../../../lib/cn";
import type { VerticalHinge } from "../../../lib/layout";
import { AndroidHingeObserver } from "../../../native/AndroidHingeObserver";
import { useNativeLayoutMetrics } from "../../../native/native-layout-metrics";
import { useAppearancePreferences } from "../../settings/appearance/AppearancePreferencesProvider";
import {
  deriveOnboardingLayout,
  type OnboardingLayout,
  type OnboardingLayoutMode,
} from "./FirstEnvironmentLayout.logic";
import {
  OnboardingBackButton,
  OnboardingBrandLockup,
  OnboardingButton,
  OnboardingWorkspacePreview,
} from "./FirstEnvironmentPrimitives";

const lightSky = require("../../../../assets/android-launch/sky-light.png");
const darkSky = require("../../../../assets/android-launch/sky-dark.png");

export function useOnboardingScreenColor(): string {
  const { themeAppearance } = useAppearancePreferences();
  const resolved = StyleSheet.flatten(useResolveClassNames("bg-screen"))?.backgroundColor;
  return typeof resolved === "string" ? resolved : BOTTEGA_ANDROID_LAUNCH[themeAppearance].surface;
}

function SetupBackground(props: {
  readonly mode: OnboardingLayoutMode;
  readonly isFoldable: boolean;
}) {
  const { themeAppearance } = useAppearancePreferences();
  const screenColor = useOnboardingScreenColor();
  const dark = themeAppearance === "dark";
  const source = dark ? darkSky : lightSky;

  if (props.mode === "portrait-welcome") {
    return (
      <View pointerEvents="none" accessible={false} style={StyleSheet.absoluteFill}>
        <Image
          accessible={false}
          source={source}
          contentFit="cover"
          style={[styles.portraitWelcomeSky, { opacity: dark ? 0.36 : 0.44 }]}
        />
        <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
          <Defs>
            <LinearGradient id="onboarding-portrait-welcome" x1="0%" y1="0%" x2="0%" y2="100%">
              <Stop offset="0%" stopColor={screenColor} stopOpacity={0.22} />
              <Stop offset="24%" stopColor={screenColor} stopOpacity={0.48} />
              <Stop offset="38%" stopColor={screenColor} stopOpacity={0.94} />
              <Stop offset="48%" stopColor={screenColor} stopOpacity={1} />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height="100%" fill="url(#onboarding-portrait-welcome)" />
        </Svg>
      </View>
    );
  }

  if (props.mode === "portrait-subpage") {
    return (
      <View pointerEvents="none" accessible={false} style={StyleSheet.absoluteFill}>
        <Image
          accessible={false}
          source={source}
          contentFit="cover"
          style={[styles.portraitSubpageSky, { opacity: dark ? 0.2 : 0.24 }]}
        />
        <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
          <Defs>
            <LinearGradient id="onboarding-portrait-sub" x1="0%" y1="0%" x2="0%" y2="100%">
              <Stop offset="0%" stopColor={screenColor} stopOpacity={0.36} />
              <Stop offset="15%" stopColor={screenColor} stopOpacity={0.78} />
              <Stop offset="26%" stopColor={screenColor} stopOpacity={1} />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height="100%" fill="url(#onboarding-portrait-sub)" />
        </Svg>
      </View>
    );
  }

  if (props.mode === "welcome-split") {
    const solidStop = props.isFoldable ? "47%" : "42%";
    const fadeStop = props.isFoldable ? "53%" : "52%";
    const clearStop = props.isFoldable ? "63%" : "65%";
    return (
      <View pointerEvents="none" accessible={false} style={StyleSheet.absoluteFill}>
        <Image
          accessible={false}
          source={source}
          contentFit="cover"
          style={[StyleSheet.absoluteFill, { opacity: dark ? 0.5 : 0.62 }]}
        />
        <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
          <Defs>
            <LinearGradient id="onboarding-welcome-split" x1="0%" y1="0%" x2="100%" y2="0%">
              <Stop offset="0%" stopColor={screenColor} stopOpacity={1} />
              <Stop offset={solidStop} stopColor={screenColor} stopOpacity={1} />
              <Stop offset={fadeStop} stopColor={screenColor} stopOpacity={0.68} />
              <Stop offset={clearStop} stopColor={screenColor} stopOpacity={0} />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height="100%" fill="url(#onboarding-welcome-split)" />
        </Svg>
      </View>
    );
  }

  // Scheme B centered-sky: full-bleed serene sky framing both flanks around a crisp center band.
  return (
    <View pointerEvents="none" accessible={false} style={StyleSheet.absoluteFill}>
      <Image
        accessible={false}
        source={source}
        contentFit="cover"
        style={[StyleSheet.absoluteFill, { opacity: dark ? 0.46 : 0.56 }]}
      />
      <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id="onboarding-centered-sky" x1="0%" y1="0%" x2="100%" y2="0%">
            <Stop offset="0%" stopColor={screenColor} stopOpacity={0.04} />
            <Stop offset="18%" stopColor={screenColor} stopOpacity={0.56} />
            <Stop offset="30%" stopColor={screenColor} stopOpacity={0.95} />
            <Stop offset="36%" stopColor={screenColor} stopOpacity={1} />
            <Stop offset="64%" stopColor={screenColor} stopOpacity={1} />
            <Stop offset="70%" stopColor={screenColor} stopOpacity={0.95} />
            <Stop offset="82%" stopColor={screenColor} stopOpacity={0.56} />
            <Stop offset="100%" stopColor={screenColor} stopOpacity={0.04} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#onboarding-centered-sky)" />
      </Svg>
    </View>
  );
}

function HeadingBlock(props: { readonly title?: string; readonly detail?: string }) {
  if (!props.title) return null;
  return (
    <View className="gap-2">
      <Text
        accessibilityRole="header"
        className="text-[26px] leading-[32px] font-t3-bold tracking-tight text-foreground"
      >
        {props.title}
      </Text>
      {props.detail ? (
        <Text className="text-[14.5px] leading-[21px] text-foreground-muted">{props.detail}</Text>
      ) : null}
    </View>
  );
}

/** The only in-progress state of first setup: the launch spinner, so sign-in leads to Home without status pages. */
export function FirstEnvironmentLoading(props: {
  readonly title?: string;
  readonly detail?: string;
}) {
  return (
    <View
      className="flex-1 items-center justify-center gap-4 bg-screen px-8"
      testID="first-environment-loading"
    >
      <AppActivityIndicator colorClassName="accent-foreground-muted" />
      {props.title ? (
        <View accessibilityLiveRegion="polite" className="items-center gap-1">
          <Text className="text-center text-[15px] font-t3-semibold text-foreground">
            {props.title}
          </Text>
          {props.detail ? (
            <Text className="text-center text-sm leading-5 text-foreground-muted">
              {props.detail}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

/** The loader from sign-in until Home opens; one fixed message, so the wait never changes pages. */
export function FirstConnectionLoading() {
  const gt = useGT();
  return (
    <FirstEnvironmentLoading
      title={gt`Connecting to your computer…`}
      detail={gt`Home opens automatically once connected.`}
    />
  );
}

export function FirstEnvironmentScreen(props: {
  readonly title?: string;
  readonly detail?: string;
  readonly welcome?: boolean;
  readonly onBack?: () => void;
  readonly busy?: boolean;
  readonly children?: ReactNode;
  readonly footer?: ReactNode;
}) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const nativeMetrics = useNativeLayoutMetrics();
  const [androidHinge, setAndroidHinge] = useState<VerticalHinge | null>(null);
  const hasBack = props.onBack !== undefined;
  const handleBack = useEffectEvent(() => {
    if (!props.busy) props.onBack?.();
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Android system Back follows the setup pages instead of the hidden workspace stack
  useEffect(() => {
    if (!hasBack || Platform.OS !== "android") return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      handleBack();
      return true;
    });
    return () => subscription.remove();
  }, [hasBack]);

  const layout: OnboardingLayout = deriveOnboardingLayout({
    width,
    height,
    safeAreaLeft: insets.left,
    safeAreaRight: insets.right,
    androidHinge,
    nativeMetrics,
    isWelcome: props.welcome === true,
  });

  return (
    <View className="flex-1 bg-screen" testID="first-environment-setup">
      <AndroidHingeObserver onChange={(hinge) => setAndroidHinge(hinge)} />
      <SetupBackground mode={layout.mode} isFoldable={layout.isFoldable} />
      <SafeAreaView style={styles.fill} edges={["top", "left", "right", "bottom"]}>
        <KeyboardAvoidingView
          style={styles.fill}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          {layout.mode === "welcome-split" ? (
            <View className="flex-1 flex-row">
              <ScrollView
                style={[styles.welcomeLeftColumn, { width: layout.leftColumnWidth ?? 390 }]}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
                contentContainerStyle={styles.welcomeSplitScroll}
              >
                <View style={styles.welcomeSplitUnit}>
                  <OnboardingBrandLockup />
                  <HeadingBlock title={props.title} detail={props.detail} />
                  {props.children}
                  {props.footer ? <View className="gap-2 pt-1">{props.footer}</View> : null}
                </View>
              </ScrollView>
              {layout.hingeGap > 0 ? <View style={{ width: layout.hingeGap }} /> : null}
              <OnboardingWorkspacePreview />
            </View>
          ) : layout.mode === "centered-sky" ? (
            <View className="flex-1">
              {props.onBack ? (
                <View style={styles.centeredTopBar} pointerEvents="box-none">
                  <OnboardingBackButton onPress={props.onBack} disabled={props.busy} floating />
                </View>
              ) : null}
              <ScrollView
                style={styles.fill}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
                contentContainerStyle={styles.centeredScroll}
              >
                <View
                  style={[
                    styles.centeredUnit,
                    layout.contentMaxWidth ? { maxWidth: layout.contentMaxWidth } : undefined,
                  ]}
                >
                  {!hasBack ? <OnboardingBrandLockup /> : null}
                  <HeadingBlock title={props.title} detail={props.detail} />
                  {props.children}
                  {props.footer ? <View className="gap-2 pt-1">{props.footer}</View> : null}
                </View>
              </ScrollView>
            </View>
          ) : layout.mode === "portrait-welcome" ? (
            <ScrollView
              style={styles.fill}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.portraitWelcomeScroll}
            >
              <View className="gap-5">
                <OnboardingBrandLockup />
                <HeadingBlock title={props.title} detail={props.detail} />
                {props.children}
                {props.footer ? <View className="gap-2 pt-1">{props.footer}</View> : null}
              </View>
            </ScrollView>
          ) : (
            <View className="flex-1">
              {props.onBack ? (
                <View style={styles.portraitTopBar}>
                  <OnboardingBackButton onPress={props.onBack} disabled={props.busy} />
                </View>
              ) : null}
              <ScrollView
                style={styles.fill}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
                contentContainerStyle={[
                  styles.portraitSubpageScroll,
                  !hasBack && styles.portraitRootSubpageScroll,
                ]}
              >
                {!hasBack ? <OnboardingBrandLockup /> : null}
                <HeadingBlock title={props.title} detail={props.detail} />
                {props.children}
                {props.footer ? <View style={styles.portraitFooter}>{props.footer}</View> : null}
              </ScrollView>
            </View>
          )}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

export function SetupNotice(props: {
  readonly title: string;
  readonly detail?: string;
  readonly kind?: "error" | "info";
  readonly icon?: AppSymbolName;
  readonly children?: ReactNode;
}) {
  const error = props.kind === "error";
  return (
    <View
      accessibilityLiveRegion={error ? "assertive" : "polite"}
      className={cn(
        "flex-row items-start gap-2.5 rounded-[10px] border p-3.5",
        error ? "border-danger-border bg-danger" : "border-border bg-drawer",
      )}
    >
      <View className="mt-0.5">
        <SymbolView
          name={props.icon ?? (error ? "exclamationmark.circle" : "info.circle")}
          size={18}
          tintColorClassName={error ? "accent-danger-foreground" : "accent-foreground-muted"}
          type="monochrome"
        />
      </View>
      <View className="min-w-0 flex-1 gap-1">
        <Text className={cn("text-sm font-t3-semibold", error && "text-danger-foreground")}>
          {props.title}
        </Text>
        {props.detail ? (
          <Text
            className={cn(
              "text-xs leading-relaxed",
              error ? "text-danger-foreground/90" : "text-foreground-muted",
            )}
          >
            {props.detail}
          </Text>
        ) : null}
        {props.children}
      </View>
    </View>
  );
}

export function FirstEnvironmentWelcome(props: {
  readonly cloudConfigured: boolean;
  readonly onCloud: () => void;
  readonly onScan: () => void;
  readonly onManual: () => void;
}) {
  const gt = useGT();
  return (
    <FirstEnvironmentScreen
      welcome
      title={gt`Connect your computer`}
      detail={
        props.cloudConfigured
          ? gt`Sign in with the same Bottega account as your computer, or scan a Wi-Fi QR code.`
          : gt`Turn on same Wi-Fi access in Sharing & access on your computer.`
      }
      footer={
        props.cloudConfigured ? (
          <>
            <OnboardingButton
              fullWidth
              icon="cloud"
              label={gt`Sign in with Bottega`}
              onPress={props.onCloud}
              tone="primary"
            />
            <OnboardingButton
              fullWidth
              icon="qrcode.viewfinder"
              label={gt`Scan Wi-Fi QR code`}
              onPress={props.onScan}
              tone="outline"
            />
            <OnboardingButton
              fullWidth
              label={gt`Connect manually`}
              onPress={props.onManual}
              tone="ghost"
            />
          </>
        ) : (
          <>
            <OnboardingButton
              fullWidth
              icon="qrcode.viewfinder"
              label={gt`Scan QR code`}
              onPress={props.onScan}
              tone="primary"
            />
            <OnboardingButton
              fullWidth
              label={gt`Connect manually`}
              onPress={props.onManual}
              tone="ghost"
            />
          </>
        )
      }
    />
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  portraitWelcomeSky: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: "58%",
  },
  portraitSubpageSky: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 220,
  },
  welcomeLeftColumn: {
    flexGrow: 0,
    flexShrink: 0,
  },
  welcomeSplitScroll: {
    flexGrow: 1,
    justifyContent: "center",
    paddingHorizontal: 32,
    paddingVertical: 28,
  },
  welcomeSplitUnit: {
    width: "100%",
    maxWidth: 356,
    gap: 18,
  },
  centeredTopBar: {
    position: "absolute",
    top: 10,
    left: 24,
    zIndex: 10,
  },
  centeredScroll: {
    flexGrow: 1,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 32,
    paddingTop: 56,
    paddingBottom: 28,
  },
  centeredUnit: {
    width: "100%",
    gap: 18,
  },
  portraitWelcomeScroll: {
    flexGrow: 1,
    justifyContent: "flex-end",
    paddingHorizontal: 24,
    paddingTop: 40,
    paddingBottom: 24,
  },
  portraitTopBar: {
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: 24,
    paddingTop: 6,
  },
  portraitSubpageScroll: {
    flexGrow: 1,
    paddingHorizontal: 24,
    paddingTop: 10,
    paddingBottom: 26,
    gap: 18,
  },
  portraitRootSubpageScroll: {
    paddingTop: 32,
    gap: 20,
  },
  portraitFooter: {
    marginTop: "auto",
    paddingTop: 12,
    gap: 8,
  },
});
