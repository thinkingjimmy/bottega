/**
 * [INPUT]: Bottega brand mark path, wordmark asset, mobile theme tokens, and AppSymbol/AppText primitives.
 * [OUTPUT]: PC-aligned 6/8/10/14px onboarding buttons, back bar, brand lockup, provider marks, and wide welcome preview.
 * [POS]: Shared visual primitives for the redesigned mobile onboarding screens.
 * [PROTOCOL]: Update this header when making changes.
 */

import { BOTTEGA_NAME } from "@t3tools/shared/bottega/brand";
import { BOTTEGA_MARK_PATH, BOTTEGA_MARK_VIEWBOX } from "@t3tools/shared/bottega/mark";
import { Image } from "expo-image";
import { useGT } from "gt-react-native";
import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { useResolveClassNames } from "uniwind";

import { AppActivityIndicator } from "../../../components/ui/AppActivityIndicator";
import { SymbolView, type AppSymbolName } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import { cn } from "../../../lib/cn";
import { useAppearancePreferences } from "../../settings/appearance/AppearancePreferencesProvider";

const wordmark = require("../../../../assets/bottega-wordmark.png");

export type OnboardingButtonTone = "primary" | "outline" | "ghost";

const BUTTON_TONE_CLASSES: Readonly<
  Record<
    OnboardingButtonTone,
    {
      readonly container: string;
      readonly label: string;
      readonly icon: string;
      readonly spinner: string;
    }
  >
> = {
  primary: {
    container: "border border-primary bg-primary",
    label: "text-primary-foreground",
    icon: "accent-primary-foreground",
    spinner: "accent-primary-foreground",
  },
  outline: {
    container: "border border-border bg-card",
    label: "text-foreground",
    icon: "accent-foreground",
    spinner: "accent-foreground-muted",
  },
  ghost: {
    container: "border border-transparent bg-transparent",
    label: "text-foreground-muted",
    icon: "accent-foreground-muted",
    spinner: "accent-foreground-muted",
  },
};

export function OnboardingButton(props: {
  readonly label: string;
  readonly onPress: () => void;
  readonly tone?: OnboardingButtonTone;
  readonly size?: "default" | "sm";
  readonly fullWidth?: boolean;
  readonly disabled?: boolean;
  readonly loading?: boolean;
  readonly icon?: AppSymbolName;
  readonly trailingIcon?: AppSymbolName;
  readonly leading?: ReactNode;
  readonly accessibilityLabel?: string;
}) {
  const tone = BUTTON_TONE_CLASSES[props.tone ?? "outline"];
  const disabled = Boolean(props.disabled || props.loading);
  const compact = props.size === "sm";

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.accessibilityLabel ?? props.label}
      accessibilityState={{ disabled, busy: Boolean(props.loading) }}
      disabled={disabled}
      onPress={props.onPress}
      className={cn(
        "flex-row items-center justify-center gap-2 active:opacity-80",
        compact ? "min-h-9 rounded-lg px-3" : "min-h-[48px] rounded-[12px] px-4",
        props.fullWidth ? "w-full" : "self-start",
        tone.container,
        disabled && "opacity-55",
      )}
    >
      {props.loading ? (
        <AppActivityIndicator size="small" colorClassName={tone.spinner} />
      ) : props.leading ? (
        props.leading
      ) : props.icon ? (
        <SymbolView
          name={props.icon}
          size={compact ? 14 : 16}
          tintColorClassName={tone.icon}
          type="monochrome"
        />
      ) : null}
      <Text
        className={cn(
          "min-w-0 shrink text-center font-t3-medium",
          compact ? "text-xs" : "text-[14.5px]",
          tone.label,
        )}
        numberOfLines={1}
      >
        {props.label}
      </Text>
      {!props.loading && props.trailingIcon ? (
        <SymbolView
          name={props.trailingIcon}
          size={compact ? 13 : 15}
          tintColorClassName={tone.icon}
          type="monochrome"
        />
      ) : null}
    </Pressable>
  );
}

export function OnboardingBackButton(props: {
  readonly onPress: () => void;
  readonly disabled?: boolean;
  readonly floating?: boolean;
}) {
  const gt = useGT();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={gt`Go back`}
      accessibilityState={{ disabled: props.disabled === true }}
      disabled={props.disabled}
      onPress={props.onPress}
      className={cn(
        "min-h-9 self-start flex-row items-center gap-1 rounded-lg px-2 active:opacity-70",
        props.floating ? "bg-screen/80" : "-ml-2 bg-transparent",
        props.disabled && "opacity-50",
      )}
    >
      <SymbolView
        name="chevron.left"
        size={17}
        tintColorClassName="accent-foreground-muted"
        type="monochrome"
      />
      <Text className="text-sm font-t3-medium text-foreground-muted">{gt`Back`}</Text>
    </Pressable>
  );
}

export function OnboardingBrandLockup() {
  const primaryFg = StyleSheet.flatten(useResolveClassNames("text-primary-foreground"))?.color;
  const fg = StyleSheet.flatten(useResolveClassNames("text-foreground"))?.color;
  const markColor = typeof primaryFg === "string" ? primaryFg : "#fafafa";
  const wordmarkTint = typeof fg === "string" ? fg : "#171717";

  return (
    <View className="flex-row items-center gap-3">
      <View
        accessible={false}
        className="size-[42px] items-center justify-center rounded-[14px] bg-primary"
      >
        <Svg width={18} height={22} viewBox={BOTTEGA_MARK_VIEWBOX}>
          <Path d={BOTTEGA_MARK_PATH} fill={markColor} fillRule="evenodd" />
        </Svg>
      </View>
      <Image
        accessibilityLabel={BOTTEGA_NAME}
        accessible
        source={wordmark}
        contentFit="contain"
        tintColor={wordmarkTint}
        style={styles.wordmark}
      />
    </View>
  );
}

export function AppleProviderMark() {
  const fg = StyleSheet.flatten(useResolveClassNames("text-foreground"))?.color;
  const fill = typeof fg === "string" ? fg : "#171717";
  return (
    <Svg width={15} height={15} viewBox="0 0 24 24" accessible={false}>
      <Path
        fill={fill}
        d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701"
      />
    </Svg>
  );
}

export function GoogleProviderMark() {
  const fg = StyleSheet.flatten(useResolveClassNames("text-foreground"))?.color;
  const fill = typeof fg === "string" ? fg : "#171717";
  return (
    <Svg width={15} height={15} viewBox="0 0 24 24" accessible={false}>
      <Path
        fill={fill}
        d="M12.48 10.92v3.28h7.84c-.24 1.84-.853 3.187-1.787 4.133-1.147 1.147-2.933 2.4-6.053 2.4-4.827 0-8.6-3.893-8.6-8.72s3.773-8.72 8.6-8.72c2.6 0 4.507 1.027 5.907 2.347l2.307-2.307C18.747 1.44 16.133 0 12.48 0 5.867 0 .307 5.387.307 12s5.56 12 12.173 12c3.573 0 6.267-1.173 8.373-3.36 2.16-2.16 2.84-5.213 2.84-7.667 0-.76-.053-1.467-.173-2.053H12.48z"
      />
    </Svg>
  );
}

const PREVIEW_PROJECTS = [
  { key: "p1", primaryWidth: "72%", secondaryWidth: "56%", active: true },
  { key: "p2", primaryWidth: "58%", secondaryWidth: "46%", active: false },
  { key: "p3", primaryWidth: "64%", secondaryWidth: "52%", active: false },
] as const;

/**
 * Quiet desktop-inspired workspace preview rendered on the right half of wide Welcome screens
 * (Foldable / iPad) and omitted on portrait phones and all subpages.
 */
export function OnboardingWorkspacePreview() {
  const gt = useGT();
  const { themeAppearance } = useAppearancePreferences();
  const fg = StyleSheet.flatten(useResolveClassNames("text-foreground"))?.color;
  const wordmarkTint = typeof fg === "string" ? fg : "#171717";
  const onlineColor = themeAppearance === "dark" ? "#34d399" : "#059669";
  return (
    <View
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      className="flex-1 overflow-hidden"
    >
      <View
        className="overflow-hidden rounded-tl-[14px] border border-r-0 border-b-0 border-border bg-drawer"
        style={styles.previewFrame}
      >
        <View className="flex-1 flex-row">
          <View className="w-[218px] gap-2.5 bg-drawer px-3 pt-3.5 pb-8">
            <View className="flex-row items-center gap-1.5 px-1">
              <View className="size-2 rounded-full bg-border" />
              <View className="size-2 rounded-full bg-border" />
              <View className="size-2 rounded-full bg-border" />
            </View>
            <View className="flex-row items-center justify-between px-1 py-1">
              <Image
                accessible={false}
                source={wordmark}
                contentFit="contain"
                tintColor={wordmarkTint}
                style={styles.previewWordmark}
              />
              <View className="rounded-md bg-subtle px-2 py-0.5">
                <Text className="text-[10px] font-t3-semibold text-foreground-muted">
                  {gt`Ready`}
                </Text>
              </View>
            </View>
            <View className="gap-1">
              <View className="flex-row items-center gap-2 rounded-md px-2 py-1.5">
                <SymbolView
                  name="square.and.pencil"
                  size={13}
                  tintColorClassName="accent-foreground-muted"
                  type="monochrome"
                />
                <Text className="text-2xs font-t3-medium text-foreground-muted">
                  {gt`New thread`}
                </Text>
              </View>
              <View className="flex-row items-center gap-2 rounded-md px-2 py-1.5">
                <SymbolView
                  name="square.grid.2x2"
                  size={13}
                  tintColorClassName="accent-foreground-muted"
                  type="monochrome"
                />
                <Text className="text-2xs font-t3-medium text-foreground-muted">{gt`Apps`}</Text>
              </View>
            </View>
            <View className="mt-1 gap-1.5">
              {PREVIEW_PROJECTS.map((project) => (
                <View
                  key={project.key}
                  className={cn(
                    "gap-2 rounded-lg px-2.5 py-2",
                    project.active && "border border-border-subtle bg-card",
                  )}
                >
                  <View className="flex-row items-center gap-2">
                    <View className="size-4 rounded-[4px] bg-subtle-strong" />
                    <View
                      className="h-2 rounded-full bg-foreground/20"
                      style={{ width: project.primaryWidth }}
                    />
                  </View>
                  <View
                    className="h-1.5 rounded-full bg-foreground/10"
                    style={{ width: project.secondaryWidth }}
                  />
                </View>
              ))}
            </View>
          </View>

          <View className="my-2 flex-1 overflow-hidden rounded-tl-[10px] border border-r-0 border-border bg-screen">
            <View className="h-9 flex-row items-center gap-2 border-b border-border-subtle px-3.5">
              <View className="size-4 rounded-[4px] bg-subtle-strong" />
              <View className="h-2 w-24 rounded-full bg-foreground/15" />
            </View>
            <View className="flex-1 justify-end gap-3 p-4 pb-8">
              <View className="w-[72%] self-end gap-1.5 rounded-lg bg-grouped-card px-3 py-2.5">
                <View className="h-1.5 w-[78%] rounded-full bg-foreground/20" />
                <View className="h-1.5 w-[48%] rounded-full bg-foreground/12" />
              </View>
              <View className="gap-1.5 pr-4">
                <View className="h-1.5 w-[92%] rounded-full bg-foreground/12" />
                <View className="h-1.5 w-[80%] rounded-full bg-foreground/12" />
                <View className="h-1.5 w-[56%] rounded-full bg-foreground/12" />
              </View>
              <View className="flex-row items-center gap-2 rounded-lg border border-border px-3 py-2.5">
                <View className="size-2 rounded-full" style={{ backgroundColor: onlineColor }} />
                <View className="h-1.5 w-[46%] rounded-full bg-foreground/18" />
              </View>
              <View className="mt-1 flex-row items-center justify-between rounded-[10px] border border-border bg-card py-2 pr-2 pl-3">
                <Text className="text-3xs text-foreground-muted" numberOfLines={1}>
                  {gt`Ask anything…`}
                </Text>
                <View className="size-6 items-center justify-center rounded-md bg-primary">
                  <SymbolView
                    name="arrow.up"
                    size={12}
                    tintColorClassName="accent-primary-foreground"
                    type="monochrome"
                  />
                </View>
              </View>
            </View>
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wordmark: { width: 84, height: 28, transform: [{ translateY: 1 }] },
  previewWordmark: { width: 58, height: 20 },
  previewFrame: {
    position: "absolute",
    top: 56,
    left: 16,
    right: -120,
    bottom: -24,
  },
});
