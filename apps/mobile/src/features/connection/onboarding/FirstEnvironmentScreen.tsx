/**
 * [INPUT]: Mobile theme, launch textures, Bottega wordmark, and setup page content.
 * [OUTPUT]: The first-connection layout, welcome illustration, and inline status notice.
 * [POS]: Shared by setup pages. The welcome page is the only one with a wordmark.
 * [PROTOCOL]: Update this header when making changes.
 */

import { BOTTEGA_NAME } from "@t3tools/shared/bottega/brand";
import { BOTTEGA_ANDROID_LAUNCH } from "@t3tools/shared/bottega/mark";
import { Image } from "expo-image";
import { useGT } from "gt-react-native";
import { useEffect, useEffectEvent, type ReactNode } from "react";
import {
  BackHandler,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { useResolveClassNames, withUniwind } from "uniwind";

import { SymbolView, type AppSymbolName } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import { Button } from "../../../components/ui/Button";
import { cn } from "../../../lib/cn";
import { useAppearancePreferences } from "../../settings/appearance/AppearancePreferencesProvider";

const lightSky = require("../../../../assets/android-launch/sky-light.png");
const darkSky = require("../../../../assets/android-launch/sky-dark.png");
const wordmark = require("../../../../assets/bottega-wordmark.png");
const ThemedImage = withUniwind(Image);

function SetupBackground() {
  const { width } = useWindowDimensions();
  const { themeAppearance } = useAppearancePreferences();
  const screenColor =
    StyleSheet.flatten(useResolveClassNames("bg-screen"))?.backgroundColor ??
    BOTTEGA_ANDROID_LAUNCH[themeAppearance].surface;
  const dark = themeAppearance === "dark";
  const wide = width >= 720;

  return (
    <View pointerEvents="none" accessible={false} style={StyleSheet.absoluteFill}>
      <Image
        accessible={false}
        source={dark ? darkSky : lightSky}
        contentFit="cover"
        style={{
          position: "absolute",
          top: 0,
          bottom: 0,
          right: 0,
          width: wide ? "62%" : "100%",
          opacity: dark ? 0.43 : 0.53,
        }}
      />
      <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient
            id="onboarding-veil"
            x1="0%"
            y1="0%"
            x2={wide ? "100%" : "0%"}
            y2={wide ? "0%" : "100%"}
          >
            <Stop offset="0%" stopColor={screenColor} stopOpacity={wide ? 1 : 0.15} />
            <Stop offset="45%" stopColor={screenColor} stopOpacity={0.68} />
            <Stop offset="70%" stopColor={screenColor} stopOpacity={0.62} />
            <Stop offset="100%" stopColor={screenColor} stopOpacity={wide ? 0 : 0.8} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#onboarding-veil)" />
      </Svg>
    </View>
  );
}

export function FirstEnvironmentScreen(props: {
  readonly title?: string;
  readonly detail?: string;
  readonly welcome?: boolean;
  readonly onBack?: () => void;
  readonly busy?: boolean;
  readonly nativeContent?: boolean;
  readonly children?: ReactNode;
  readonly footer?: ReactNode;
}) {
  const gt = useGT();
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

  const header = props.welcome ? (
    <ThemedImage
      accessibilityLabel={BOTTEGA_NAME}
      accessible
      source={wordmark}
      contentFit="contain"
      tintColorClassName="accent-foreground"
      style={styles.wordmark}
    />
  ) : props.onBack ? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={gt("Go back")}
      accessibilityState={{ disabled: props.busy === true }}
      disabled={props.busy}
      onPress={props.onBack}
      className="size-12 items-center justify-center rounded-full bg-subtle active:opacity-70"
    >
      <SymbolView name="chevron.left" size={22} tintColorClassName="accent-icon" />
    </Pressable>
  ) : null;

  if (props.nativeContent) {
    return (
      <SafeAreaView
        className="bg-screen"
        style={styles.fill}
        edges={["top", "left", "right", "bottom"]}
      >
        <View style={styles.nativeHeader}>{header}</View>
        <View className="flex-1">{props.children}</View>
      </SafeAreaView>
    );
  }

  return (
    <View className="flex-1 bg-screen" testID="first-environment-setup">
      <SetupBackground />
      <SafeAreaView style={styles.fill} edges={["top", "left", "right", "bottom"]}>
        <KeyboardAvoidingView
          style={styles.fill}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <View style={styles.column}>
            <View style={styles.header}>{header}</View>
            <ScrollView
              style={styles.fill}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.scrollContent}
            >
              {props.title ? (
                <View className="gap-2">
                  <Text accessibilityRole="header" className="text-3xl font-t3-bold tracking-tight">
                    {props.title}
                  </Text>
                  {props.detail ? (
                    <Text className="text-base leading-normal text-foreground-muted">
                      {props.detail}
                    </Text>
                  ) : null}
                </View>
              ) : null}
              {props.children}
              {props.footer ? <View style={styles.footer}>{props.footer}</View> : null}
            </ScrollView>
          </View>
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
        "flex-row items-start gap-3 rounded-2xl p-4",
        error ? "bg-danger" : "bg-subtle",
      )}
    >
      <SymbolView
        name={props.icon ?? (error ? "exclamationmark.circle" : "info.circle")}
        size={20}
        tintColorClassName={error ? "accent-danger-foreground" : "accent-icon"}
      />
      <View className="min-w-0 flex-1 gap-1.5">
        <Text className={cn("font-t3-semibold", error && "text-danger-foreground")}>
          {props.title}
        </Text>
        {props.detail ? (
          <Text
            className={cn(
              "text-sm leading-normal",
              error ? "text-danger-foreground" : "text-foreground-muted",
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
  const desktopSymbol = props.cloudConfigured ? "laptopcomputer" : "qrcode.viewfinder";
  const phoneSymbol = props.cloudConfigured ? "cloud" : "qrcode.viewfinder";
  return (
    <FirstEnvironmentScreen
      welcome
      footer={
        props.cloudConfigured ? (
          <>
            <Button
              fullWidth
              icon="cloud"
              label={gt("Sign in with Bottega")}
              onPress={props.onCloud}
              tone="primary"
            />
            <Button
              fullWidth
              icon="qrcode.viewfinder"
              label={gt("Scan Wi-Fi QR code")}
              onPress={props.onScan}
              tone="secondary"
            />
            <Button fullWidth label={gt("Connect manually")} onPress={props.onManual} tone="text" />
          </>
        ) : (
          <>
            <Button
              fullWidth
              icon="qrcode.viewfinder"
              label={gt("Scan QR code")}
              onPress={props.onScan}
              tone="primary"
            />
            <Button fullWidth label={gt("Connect manually")} onPress={props.onManual} tone="text" />
          </>
        )
      }
    >
      <View className="flex-1 justify-center gap-6" style={styles.welcomeBody}>
        <View
          accessible={false}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          className="flex-row items-center justify-center gap-4 rounded-[28px] border border-border bg-screen/50"
          style={styles.illustration}
        >
          <View className="items-center">
            <View className="h-[92px] w-[136px] items-center justify-center rounded-xl border border-border bg-card">
              <View className="size-14 items-center justify-center rounded-xl bg-subtle">
                <SymbolView name={desktopSymbol} size={34} tintColorClassName="accent-icon" />
              </View>
            </View>
            <View className="h-3 w-1 bg-border" />
            <View className="h-1 w-12 rounded-full bg-border" />
          </View>
          <SymbolView name="arrow.right" size={22} tintColorClassName="accent-foreground-muted" />
          <View className="h-[112px] w-[62px] items-center justify-center rounded-2xl bg-primary">
            <SymbolView
              name={phoneSymbol}
              size={29}
              tintColorClassName="accent-primary-foreground"
            />
          </View>
        </View>
        <View className="gap-2">
          <Text
            accessibilityRole="header"
            className="text-center text-3xl font-t3-bold tracking-tight"
          >
            {gt("Connect your computer")}
          </Text>
          <Text className="text-center text-sm leading-normal text-foreground-muted">
            {props.cloudConfigured
              ? gt(
                  "Sign in with the same Bottega account as your computer, or scan a Wi-Fi QR code.",
                )
              : gt("Turn on same Wi-Fi access in Sharing & access on your computer.")}
          </Text>
        </View>
      </View>
    </FirstEnvironmentScreen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  column: { flex: 1, width: "100%", maxWidth: 450, alignSelf: "center" },
  header: {
    minHeight: 58,
    justifyContent: "center",
    marginTop: 12,
    paddingHorizontal: 26,
  },
  nativeHeader: {
    minHeight: 58,
    justifyContent: "center",
    paddingHorizontal: 26,
  },
  wordmark: { width: 122, height: 43 },
  scrollContent: { flexGrow: 1, paddingHorizontal: 26, paddingTop: 14, paddingBottom: 22, gap: 20 },
  footer: { marginTop: "auto", paddingTop: 4, gap: 6 },
  welcomeBody: { paddingBottom: 18 },
  illustration: { minHeight: 194, paddingHorizontal: 12, paddingVertical: 22 },
});
