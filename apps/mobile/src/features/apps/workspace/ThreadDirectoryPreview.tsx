/**
 * [INPUT]: Prompt rows and the current selection in the unobscured part of a thread pane.
 * [OUTPUT]: A touchable minimap, adjacent-message controls and a three-line prompt card.
 * [POS]: Mirrors the desktop timeline preview while keeping the thumb clear of its text.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  resolveUserMessagePresentation,
  withoutVoiceReferences,
} from "@t3tools/client-runtime/user-message";
import { BOTTEGA_COLORS } from "@t3tools/shared/bottega/theme";
import { replaceComposerContextReferences } from "@t3tools/shared/composerContextReferences";
import { composerFileLinksToPlainText } from "@t3tools/shared/composerInlineTokens";
import { useGT, useMessages } from "gt-react-native";
import { useRef } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, { FadeOut, useAnimatedStyle, type SharedValue } from "react-native-reanimated";

import { AppActivityIndicator } from "../../../components/ui/AppActivityIndicator";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText } from "../../../components/ui/AppText";
import { useReduceMotionEnabled } from "../../../lib/appState";
import { themeColorWithAlpha } from "../../../lib/mobileTheme";
import { useAppearancePreferences } from "../../settings/appearance/AppearancePreferencesProvider";
import { DIRECTORY_PITCH, directoryRail, type directoryTurns } from "./threadDirectory.logic";

const RAIL_WIDTH = 72;
const MAGNIFY = [0, 4, 6, 5, 4, 3, 2, 1];

export interface DirectoryHistory {
  readonly hasMoreHistory: boolean;
  readonly loading: boolean;
  readonly onLoadEarlier: () => void;
}

export function DirectoryPreview(props: {
  turns: ReturnType<typeof directoryTurns>;
  selected: number;
  active: number;
  held: boolean;
  finger: { x: number; y: number } | undefined;
  progress: SharedValue<number>;
  height: number;
  width: number;
  top: number;
  right: number;
  history: DirectoryHistory | undefined;
  formatTime: (timestamp: string) => string;
  onClose: () => void;
  onSelect: (index: number, held: boolean) => void;
  onJump: (index: number) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const reduceMotion = useReduceMotionEnabled();
  const { themeAppearance, themeVariables } = useAppearancePreferences();
  const palette = BOTTEGA_COLORS[themeAppearance];
  const canvas = themeVariables["--color-thread-canvas"];
  const { progress, turns, selected, height, width, history } = props;
  const { message } = turns[selected]!;
  const prompt = resolveUserMessagePresentation(message, m);
  const body = withoutVoiceReferences(prompt.text, message.context, message.attachments);
  const text =
    composerFileLinksToPlainText(
      replaceComposerContextReferences(body, (ref) => ref.label),
    ).trim() ||
    message.attachments[0]?.name ||
    gt`User message`;
  const time = props.formatTime(message.createdAt);
  const rail = directoryRail(height, turns.length);
  const tick = rail.tick(selected);
  const current = rail.tick(props.active);
  const center = rail.top + tick * DIRECTORY_PITCH;
  const railHeight = Math.max(44, (rail.ticks - 1) * DIRECTORY_PITCH + 20);
  const railTop = (height - railHeight) / 2;
  const lift =
    props.finger && props.finger.x > 85 && Math.abs(props.finger.y - center) < 74
      ? center < 148
        ? 88
        : -88
      : 0;
  const cardY = Math.max(60, Math.min(height - 60, center + lift));
  const backdrop = useAnimatedStyle(() => ({ opacity: progress.value }));
  const slide = useAnimatedStyle(() => ({
    transform: [{ translateX: reduceMotion ? 0 : 90 * (1 - progress.value) }],
  }));
  const drag = useRef<{ x: number; index: number | null }>({ x: 0, index: null });
  const scrub = usePanGesture({
    runOnJS: true,
    minDistance: 5,
    maxPointers: 1,
    onBegin: (event) => {
      const y = event.y - props.top;
      const inRail = event.x > width - RAIL_WIDTH && y >= railTop && y <= railTop + railHeight;
      drag.current = { x: event.x, index: inRail ? rail.index(y) : null };
    },
    onActivate: () => {
      if (drag.current.index !== null) props.onSelect(drag.current.index, true);
    },
    onUpdate: (event) => {
      const previous = drag.current.index;
      if (previous === null) return;
      const index = rail.index(event.y - props.top, previous);
      if (previous !== index) {
        drag.current.index = index;
        props.onSelect(index, true);
      }
    },
    onDeactivate: (event) => {
      const { x, index } = drag.current;
      if (
        event.canceled ||
        event.x - x > 36 ||
        (index !== null && event.x >= width - 7 && event.x - x > 10)
      ) {
        props.onClose();
      } else if (index !== null) {
        props.onJump(rail.index(event.y - props.top, index));
      }
    },
  });

  const loadEarlier = selected === 0 && history?.hasMoreHistory;
  const previous = () => {
    if (loadEarlier) history.onLoadEarlier();
    else if (selected > 0) props.onSelect(selected - 1, false);
  };
  const next = () => {
    if (selected + 1 < turns.length) props.onSelect(selected + 1, false);
  };
  return (
    <GestureDetector gesture={scrub}>
      <Animated.View
        style={[StyleSheet.absoluteFill, backdrop]}
        exiting={FadeOut.duration(120)}
        accessibilityViewIsModal
        onAccessibilityEscape={props.onClose}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={gt`Close`}
          onPress={props.onClose}
          style={[StyleSheet.absoluteFill, { backgroundColor: themeColorWithAlpha(canvas, 0.65) }]}
        />
        <Animated.View
          pointerEvents="box-none"
          style={[
            { position: "absolute", top: props.top, height, right: props.right, width },
            slide,
          ]}
        >
          <View
            pointerEvents="none"
            style={{
              position: "absolute",
              top: 0,
              bottom: 0,
              right: 0,
              width: 86,
              experimental_backgroundImage: `linear-gradient(90deg, ${themeColorWithAlpha(canvas, 0)}, ${canvas} 80%)`,
            }}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={loadEarlier ? gt`Load earlier activity` : gt`Previous message`}
            disabled={loadEarlier ? history.loading : selected === 0}
            className="absolute right-1 h-11 w-11 items-center justify-center rounded-xl active:bg-foreground/5 disabled:opacity-25"
            style={{ top: railTop - 44 }}
            onPress={previous}
          >
            {loadEarlier && history.loading ? (
              <AppActivityIndicator size="small" />
            ) : (
              <SymbolView name="chevron.up" size={18} tintColorClassName="accent-icon-subtle" />
            )}
          </Pressable>
          <Pressable
            accessible={false}
            onPress={(event) =>
              props.onJump(rail.tap(railTop + event.nativeEvent.locationY, selected))
            }
            style={{
              position: "absolute",
              right: 0,
              width: RAIL_WIDTH,
              top: railTop,
              height: railHeight,
            }}
          >
            {Array.from({ length: rail.ticks }, (_, index) => {
              const distance = Math.abs(index - tick);
              const shift = props.held ? Math.sign(index - tick) * (MAGNIFY[distance] ?? 0) : 0;
              return (
                <Animated.View
                  key={index}
                  pointerEvents="none"
                  className="absolute h-0.5 rounded-full bg-foreground"
                  style={{
                    right: 21,
                    top: rail.top - railTop + index * DIRECTORY_PITCH - 1,
                    width: [24, 16, 10][distance] ?? 8,
                    opacity:
                      distance === 0
                        ? 1
                        : index === current
                          ? 0.74
                          : distance === 1
                            ? 0.46
                            : distance === 2
                              ? 0.34
                              : 0.23,
                    transform: [{ translateY: shift }],
                    transitionProperty: reduceMotion ? "none" : ["transform", "width", "opacity"],
                    transitionDuration: 100,
                  }}
                />
              );
            })}
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={gt`Next message`}
            disabled={selected === turns.length - 1}
            className="absolute right-1 h-11 w-11 items-center justify-center rounded-xl active:bg-foreground/5 disabled:opacity-25"
            style={{ top: railTop + railHeight }}
            onPress={next}
          >
            <SymbolView name="chevron.down" size={18} tintColorClassName="accent-icon-subtle" />
          </Pressable>
          <Animated.View
            pointerEvents="box-none"
            className="absolute top-0 bottom-0 justify-center"
            style={{
              right: RAIL_WIDTH + 4,
              width: Math.min(320, width - 96),
              transform: [{ translateY: cardY - height / 2 }],
              transitionProperty: reduceMotion ? "none" : "transform",
              transitionDuration: 100,
            }}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={[gt`Go to message`, time, text].filter(Boolean).join(", ")}
              accessibilityLiveRegion="polite"
              className="gap-1.5 rounded-xl border px-3.5 py-3 active:opacity-90"
              style={{
                backgroundColor: palette["island-bg"],
                borderColor: palette["island-border"],
                boxShadow: "0 2px 6px #00000029, 0 14px 32px -10px #00000070",
              }}
              onPress={() => props.onJump(selected)}
            >
              {time ? (
                <AppText
                  className="text-xs tabular-nums"
                  style={{ color: palette["island-fg-muted"] }}
                >
                  {time}
                </AppText>
              ) : null}
              <AppText
                numberOfLines={3}
                className="text-sm leading-5"
                style={{ color: palette["island-fg"] }}
              >
                {text}
              </AppText>
            </Pressable>
          </Animated.View>
        </Animated.View>
      </Animated.View>
    </GestureDetector>
  );
}
