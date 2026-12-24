/**
 * [INPUT]: Active Design mode/style options, project ./DESIGN.md availability, and change/remove callbacks.
 * [OUTPUT]: Native Bottom Sheet for configuring Bottega Design mode and drilling into style presets on Mobile.
 * [POS]: Mobile equivalent of the Web/Desktop cascading Design chip menu, opened from ComposerEditor.
 * [PROTOCOL]: Update this header when making changes.
 */

import type {
  BottegaDesignMode,
  BottegaDesignOptions,
  BottegaDesignStyle,
} from "@t3tools/contracts/bottega";
import {
  BOTTEGA_DESIGN_PRESET_LIST,
  BOTTEGA_DESIGN_PRESET_META,
  PROJECT_DESIGN_FILENAME,
  defaultBottegaDesignStyle,
  isBottegaDesignBuiltinStyle,
  resolveBottegaDesignOptions,
  updateBottegaDesignMode,
  updateBottegaDesignStyle,
} from "@t3tools/shared/bottega/designOptions";
import {
  BOTTEGA_DESIGN_COPY,
  BOTTEGA_DESIGN_MODE_LIST,
  formatBottegaDesignModeLabel,
  formatBottegaDesignStyleSummary,
} from "@t3tools/shared/bottega/designOptionsCopy";
import { useGT, useMessages } from "gt-react-native";
import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText as Text } from "../../../components/ui/AppText";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { Button } from "../../../components/ui/Button";
import { Sheet } from "../../../components/ui/Sheet";
import { cn } from "../../../lib/cn";

export function DesignStyleSwatchMobile(props: { readonly designStyle: BottegaDesignStyle }) {
  if (isBottegaDesignBuiltinStyle(props.designStyle)) {
    const preset = BOTTEGA_DESIGN_PRESET_META[props.designStyle];
    return (
      <View
        className="size-4 shrink-0 items-center justify-center rounded-sm"
        style={{
          backgroundColor: preset.ground,
          borderWidth: 1,
          borderColor: "rgba(128, 128, 128, 0.28)",
        }}
      >
        <View
          style={{
            width: 7,
            height: 7,
            borderRadius: 999,
            backgroundColor: preset.accent,
          }}
        />
      </View>
    );
  }
  return (
    <View className="size-4 shrink-0 items-center justify-center rounded-sm border border-border bg-subtle">
      <SymbolView
        name={props.designStyle === "project" ? "doc.text" : "slash.circle"}
        size={11}
        tintColorClassName="accent-icon-muted"
      />
    </View>
  );
}

export function DesignOptionsSheet(props: {
  readonly designOptions: BottegaDesignOptions | undefined;
  readonly hasProjectDesignFile: boolean;
  readonly onChangeDesignOptions: (next: BottegaDesignOptions | undefined) => void;
  readonly onClose: () => void;
  readonly onRemove?: (() => void) | undefined;
}) {
  const gt = useGT();
  const translate = useMessages();
  const insets = useSafeAreaInsets();
  const [page, setPage] = useState<"main" | "style">("main");

  const resolved = resolveBottegaDesignOptions(props.designOptions, props.hasProjectDesignFile);
  const styleIsCustom = resolved.style !== defaultBottegaDesignStyle(props.hasProjectDesignFile);
  const styleSummary = formatBottegaDesignStyleSummary(resolved.style, translate);

  const selectMode = (nextMode: BottegaDesignMode) => {
    props.onChangeDesignOptions(
      updateBottegaDesignMode(props.designOptions, nextMode, props.hasProjectDesignFile),
    );
  };

  const selectStyle = (nextStyle: BottegaDesignStyle) => {
    props.onChangeDesignOptions(
      updateBottegaDesignStyle(props.designOptions, nextStyle, props.hasProjectDesignFile),
    );
    setPage("main");
  };

  return (
    <Sheet
      title={
        page === "style"
          ? translate(BOTTEGA_DESIGN_COPY.styleHeading)
          : translate(BOTTEGA_DESIGN_COPY.chipBase)
      }
      initialDetent={0.55}
      onClose={props.onClose}
    >
      <ScrollView
        nestedScrollEnabled
        keyboardShouldPersistTaps="handled"
        className="flex-1"
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{
          paddingHorizontal: 16,
          paddingTop: 8,
          gap: 12,
          paddingBottom: Math.max(24, insets.bottom + 12),
        }}
      >
        {page === "main" ? (
          <>
            <View className="gap-1">
              <Text className="px-3 pb-1 text-xs font-t3-medium text-foreground-muted">
                {translate(BOTTEGA_DESIGN_COPY.modeHeading)}
              </Text>
              {BOTTEGA_DESIGN_MODE_LIST.map((mode) => {
                const selected = resolved.mode === mode.id;
                return (
                  <Pressable
                    key={mode.id}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected }}
                    className={cn(
                      "min-h-[52px] flex-row items-center gap-3 rounded-xl px-3 py-2.5 active:opacity-80",
                      selected && "bg-subtle",
                    )}
                    onPress={() => selectMode(mode.id)}
                  >
                    <View className="min-w-0 flex-1 gap-0.5">
                      <Text className="text-sm font-t3-medium text-foreground">
                        {formatBottegaDesignModeLabel(mode.id, translate)}
                      </Text>
                      <Text className="text-xs text-foreground-muted">
                        {translate(mode.subtitle)}
                      </Text>
                    </View>
                    {selected ? (
                      <SymbolView name="checkmark" size={16} tintColorClassName="accent-icon" />
                    ) : null}
                  </Pressable>
                );
              })}
            </View>

            <View className="mx-2 h-px bg-border" />

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${translate(BOTTEGA_DESIGN_COPY.styleHeading)}: ${styleSummary}`}
              className="min-h-[50px] flex-row items-center gap-3 rounded-xl px-3 py-2.5 active:bg-subtle"
              onPress={() => setPage("style")}
            >
              <DesignStyleSwatchMobile designStyle={resolved.style} />
              <Text className="min-w-0 flex-1 text-sm font-t3-medium text-foreground">
                {translate(BOTTEGA_DESIGN_COPY.styleHeading)}
              </Text>
              <Text
                className={cn(
                  "text-xs",
                  styleIsCustom ? "font-t3-medium text-foreground" : "text-foreground-muted",
                )}
              >
                {styleSummary}
              </Text>
              <SymbolView name="chevron.right" size={15} tintColorClassName="accent-icon-muted" />
            </Pressable>

            {props.onRemove ? (
              <View className="pt-2">
                <Button
                  label={gt`Remove from draft`}
                  tone="secondary"
                  onPress={props.onRemove}
                  fullWidth
                />
              </View>
            ) : null}
          </>
        ) : (
          <View className="gap-1">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={gt`Back`}
              className="min-h-[44px] flex-row items-center gap-2 rounded-xl px-2 py-2 active:bg-subtle"
              onPress={() => setPage("main")}
            >
              <SymbolView name="chevron.left" size={16} tintColorClassName="accent-icon-muted" />
              <Text className="text-sm font-t3-semibold text-foreground">
                {translate(BOTTEGA_DESIGN_COPY.chipBase)}
              </Text>
            </Pressable>

            <Pressable
              accessibilityRole="radio"
              accessibilityState={{
                checked: resolved.style === "project",
                disabled: !props.hasProjectDesignFile,
              }}
              disabled={!props.hasProjectDesignFile}
              className={cn(
                "min-h-[52px] flex-row items-center gap-3 rounded-xl px-3 py-2.5 active:opacity-80",
                resolved.style === "project" && "bg-subtle",
                !props.hasProjectDesignFile && "opacity-45",
              )}
              onPress={() => selectStyle("project")}
            >
              <DesignStyleSwatchMobile designStyle="project" />
              <View className="min-w-0 flex-1 gap-0.5">
                <Text className="text-sm font-t3-medium text-foreground">
                  {translate(BOTTEGA_DESIGN_COPY.projectPresetLabel)}
                </Text>
                <Text className="text-xs text-foreground-muted">
                  {props.hasProjectDesignFile
                    ? PROJECT_DESIGN_FILENAME
                    : translate(BOTTEGA_DESIGN_COPY.projectPresetNotFound)}
                </Text>
              </View>
              {resolved.style === "project" ? (
                <SymbolView name="checkmark" size={16} tintColorClassName="accent-icon" />
              ) : null}
            </Pressable>

            <Pressable
              accessibilityRole="radio"
              accessibilityState={{ checked: resolved.style === "none" }}
              className={cn(
                "min-h-[52px] flex-row items-center gap-3 rounded-xl px-3 py-2.5 active:opacity-80",
                resolved.style === "none" && "bg-subtle",
              )}
              onPress={() => selectStyle("none")}
            >
              <DesignStyleSwatchMobile designStyle="none" />
              <View className="min-w-0 flex-1 gap-0.5">
                <Text className="text-sm font-t3-medium text-foreground">
                  {translate(BOTTEGA_DESIGN_COPY.noneLabel)}
                </Text>
                <Text className="text-xs text-foreground-muted">
                  {translate(BOTTEGA_DESIGN_COPY.noneSubtitle)}
                </Text>
              </View>
              {resolved.style === "none" ? (
                <SymbolView name="checkmark" size={16} tintColorClassName="accent-icon" />
              ) : null}
            </Pressable>

            <View className="mx-2 my-1 h-px bg-border" />

            <Text className="px-3 pb-1 text-xs font-t3-medium text-foreground-muted">
              {translate(BOTTEGA_DESIGN_COPY.builtinPresetsHeading)}
            </Text>

            {BOTTEGA_DESIGN_PRESET_LIST.map((preset) => {
              const selected = resolved.style === preset.id;
              return (
                <Pressable
                  key={preset.id}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  className={cn(
                    "min-h-[48px] flex-row items-center gap-3 rounded-xl px-3 py-2.5 active:opacity-80",
                    selected && "bg-subtle",
                  )}
                  onPress={() => selectStyle(preset.id)}
                >
                  <DesignStyleSwatchMobile designStyle={preset.id} />
                  <Text className="min-w-0 flex-1 text-sm font-t3-medium text-foreground">
                    {preset.label}
                  </Text>
                  {selected ? (
                    <SymbolView name="checkmark" size={16} tintColorClassName="accent-icon" />
                  ) : null}
                </Pressable>
              );
            })}
          </View>
        )}
      </ScrollView>
    </Sheet>
  );
}
