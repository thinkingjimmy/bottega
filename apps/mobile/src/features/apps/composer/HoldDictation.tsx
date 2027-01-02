/**
 * [INPUT]: A composer, its existing voice controller and the empty space beside its text.
 * [OUTPUT]: Tap to edit, hold to dictate, release into the draft or slide up to discard.
 * [POS]: Shared between mobile chat drafts and issue comments. The native editor stays mounted.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useIsFocused } from "@react-navigation/native";
import * as Haptics from "expo-haptics";
import { useGT } from "gt-react-native";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from "react";
import {
  AccessibilityInfo,
  Pressable,
  ScrollView,
  View,
  type ScrollViewInstance,
} from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  Easing,
  FadeIn,
  ReduceMotion,
  useAnimatedStyle,
  withTiming,
} from "react-native-reanimated";

import { AppActivityIndicator } from "../../../components/ui/AppActivityIndicator";
import { AppText as Text } from "../../../components/ui/AppText";
import { SymbolView } from "../../../components/ui/AppSymbol";
import type {
  ComposerEditorHandle,
  ComposerEditorSelection,
} from "../../../native/T3ComposerEditor.types";
import { VoiceWaveform } from "../../voice-input/ComposerDictationControl";
import type { useVoiceInputController } from "../../voice-input/useVoiceInputController";
import { shouldDiscardDictation } from "./dictation.logic";

type VoiceInput = ReturnType<typeof useVoiceInputController>;
const ENTER = FadeIn.duration(160).reduceMotion(ReduceMotion.System);
const TIMING = {
  duration: 220,
  easing: Easing.bezier(0.32, 0.72, 0, 1),
  reduceMotion: ReduceMotion.System,
} as const;

interface HoldInput {
  readonly voice: VoiceInput;
  readonly ownerKey: string;
  readonly disabled: boolean;
  readonly editor: RefObject<ComposerEditorHandle | null>;
  readonly onSelectionChange: (selection: ComposerEditorSelection) => void;
  readonly text: string;
  readonly hideCue?: boolean | undefined;
  readonly statusLabel: string | null;
  readonly start: () => void;
}

export function useHoldDictation(input: HoldInput) {
  const { voice, ownerKey } = input;
  const focused = useIsFocused();
  const [screenReader, setScreenReader] = useState(false);
  const inToolbar = useRef(false);
  const [heldInToolbar, setHeldInToolbar] = useState<boolean | null>(null);
  const [active, setActive] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const contact = useRef<{
    release: (discard: boolean) => void;
    discard: boolean;
  } | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- VoiceOver and TalkBack need the existing tap-to-start control.
  useEffect(() => {
    let active = true;
    const subscription = AccessibilityInfo.addEventListener("screenReaderChanged", setScreenReader);
    void AccessibilityInfo.isScreenReaderEnabled().then((enabled) => {
      if (active) setScreenReader(enabled);
    });
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);

  const available = voice.isAvailable && !input.disabled && focused && !screenReader;
  const failed = voice.state.phase === "error" && voice.state.errorCode !== "no-speech";
  const visible = active && available && voice.isBusy;
  const enabled = available && !failed && (!voice.isBusy || visible);

  const detach = useCallback(() => {
    contact.current?.release(true);
    contact.current = null;
    setHeldInToolbar(null);
  }, []);
  const attach = useCallback(
    (toolbar: boolean) => {
      inToolbar.current = toolbar;
      return detach;
    },
    [detach],
  );

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- A navigation or permission interruption can take the touch away before release.
  useEffect(() => {
    if (!visible || !ownerKey) return;
    return () => {
      detach();
      setActive(false);
      setDiscarding(false);
    };
  }, [visible, ownerKey, detach]);

  // A suggestion can arrive before the long press activates, even during an ordinary tap.
  const pinTarget = useEffectEvent(() => setHeldInToolbar(inToolbar.current));
  const begin = useEffectEvent(() => {
    if (!enabled || voice.isBusy || contact.current) return;
    const release = voice.beginHold(input.start);
    if (!release) return;
    contact.current = { release, discard: false };
    setActive(true);
    setDiscarding(false);
    void Haptics.selectionAsync();
  });
  const move = useEffectEvent((dy: number) => {
    const touch = contact.current;
    if (!touch) return;
    const discard = shouldDiscardDictation(-dy, touch.discard);
    if (discard !== touch.discard) {
      touch.discard = discard;
      setDiscarding(discard);
      void Haptics.selectionAsync();
    }
  });
  const finish = useEffectEvent((dy: number, success: boolean) => {
    setHeldInToolbar(null);
    const touch = contact.current;
    if (!touch) return;
    contact.current = null;
    setDiscarding(false);
    touch.release(!success || shouldDiscardDictation(-dy, touch.discard));
  });
  const focus = useEffectEvent(() => {
    if (voice.isBusy) return;
    const editor = input.editor.current;
    editor?.focus();
    const end = input.text.length;
    if (end && !inToolbar.current) {
      // A programmatic caret move does not emit a native selection event.
      const caret = { start: end, end };
      editor?.setSelection(caret);
      input.onSelectionChange(caret);
    }
  });

  // The detector keeps its identity as the panel grows and words arrive.
  const [gesture] = useState(() =>
    Gesture.Race(
      Gesture.Pan()
        .activateAfterLongPress(340)
        .maxPointers(1)
        .shouldCancelWhenOutside(false)
        .runOnJS(true)
        .onTouchesDown(() => pinTarget())
        .onStart(() => begin())
        .onUpdate((event) => move(event.translationY))
        .onFinalize((event, success) => finish(event.translationY, success)),
      Gesture.Tap()
        .maxDistance(14)
        .runOnJS(true)
        .onEnd((_, success) => {
          if (success) focus();
        }),
    ),
  );

  return {
    voice,
    gesture,
    attach,
    start: input.start,
    toolbar: heldInToolbar,
    enabled,
    cue: enabled && !input.text && !input.hideCue,
    trailingSpace: enabled && input.text ? 52 : 0,
    showButton: screenReader || failed || (voice.isBusy && !visible),
    visible,
    discarding,
    statusLabel: input.statusLabel,
  };
}

type Hold = ReturnType<typeof useHoldDictation>;

export function DictationTarget({
  hold,
  inset = 0,
  toolbar = false,
}: {
  readonly hold: Hold;
  readonly inset?: number;
  readonly toolbar?: boolean;
}) {
  const gt = useGT();
  const { attach, enabled } = hold;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- A detached native gesture detector can no longer deliver release, so cancel its held recording.
  useLayoutEffect(() => (enabled ? attach(toolbar) : undefined), [attach, enabled, toolbar]);
  if (!enabled) return null;
  const startLabel = gt`Start dictation`;
  return (
    <GestureDetector gesture={hold.gesture}>
      <View
        collapsable={false}
        accessible
        accessibilityRole="button"
        accessibilityLabel={startLabel}
        accessibilityActions={[{ name: "activate", label: startLabel }]}
        onAccessibilityTap={hold.start}
        onAccessibilityAction={({ nativeEvent }) => {
          if (nativeEvent.actionName === "activate") hold.start();
        }}
        className={
          toolbar
            ? "h-11 min-w-0 flex-1 justify-center"
            : "absolute inset-y-0 right-0 justify-center"
        }
        style={toolbar ? undefined : { left: inset }}
        hitSlop={toolbar ? undefined : { top: 5, bottom: 5 }}
      >
        {hold.cue ? (
          <View pointerEvents="none" className="flex-row items-center gap-1.5 pl-1.5">
            <View className="flex-row items-center gap-0.5">
              {[4, 9, 14, 8, 5].map((height) => (
                <View
                  key={height}
                  className="w-0.5 rounded-full bg-placeholder"
                  style={{ height }}
                />
              ))}
            </View>
            <Text
              numberOfLines={1}
              className="flex-1 text-base text-placeholder"
            >{gt`Hold to speak`}</Text>
          </View>
        ) : null}
      </View>
    </GestureDetector>
  );
}

export function DictationSurface({
  hold,
  padding,
  children,
}: {
  readonly hold: Hold;
  readonly padding: number;
  readonly children: ReactNode;
}) {
  const active = hold.visible;
  const style = useAnimatedStyle(() => ({
    minHeight: withTiming(active ? 166 - padding * 2 : 0, TIMING),
  }));
  return (
    <Animated.View style={style} className="justify-end">
      {/* Keep the same native parent when hiding the editor. Reparenting cancels the touch on iOS. */}
      <View
        collapsable={false}
        importantForAccessibility={active ? "no-hide-descendants" : "auto"}
        accessibilityElementsHidden={active}
        style={{ opacity: active ? 0 : 1 }}
      >
        {children}
      </View>
      {active ? <DictationPanel hold={hold} /> : null}
    </Animated.View>
  );
}

function DictationPanel({ hold }: { readonly hold: Hold }) {
  const gt = useGT();
  const { voice, discarding } = hold;
  const preview = useSyncExternalStore(voice.preview.subscribe, voice.preview.getSnapshot);
  const scroll = useRef<ScrollViewInstance>(null);
  const recording = voice.state.phase === "recording";
  const finishing = voice.state.phase === "transcribing" || voice.state.phase === "post-processing";
  const timer = voice.elapsedSeconds;
  const dim = useAnimatedStyle(() => ({
    opacity: withTiming(discarding ? 0.26 : 0.8, TIMING),
    transform: [{ scaleY: withTiming(discarding ? 0.34 : 0.78, TIMING) }],
  }));
  return (
    <Animated.View
      entering={ENTER}
      className="absolute inset-0 overflow-hidden px-[18px] pb-2"
      onStartShouldSetResponder={() => true}
    >
      {finishing ? (
        <View className="h-11 flex-row items-center gap-2">
          <AppActivityIndicator size="small" colorClassName="accent-icon-muted" />
          <Text className="flex-1 text-[13px] text-foreground-muted" numberOfLines={1}>
            {hold.statusLabel}
          </Text>
          <Pressable
            accessibilityLabel={gt`Cancel dictation`}
            accessibilityRole="button"
            className="-mr-3.5 size-11 items-center justify-center active:opacity-50"
            onPress={voice.discard}
          >
            <SymbolView
              name="xmark"
              size={15}
              tintColorClassName="accent-icon-muted"
              type="monochrome"
            />
          </Pressable>
        </View>
      ) : (
        <View className="h-11 flex-row items-center justify-between gap-2">
          <View className="shrink-0 flex-row items-center gap-2">
            <View className="size-1.5 rounded-full bg-danger-foreground" />
            <Text
              className="font-mono text-xs text-foreground-muted"
              style={{ fontVariant: ["tabular-nums"] }}
            >
              {String(Math.floor(timer / 60)).padStart(2, "0")}:
              {String(timer % 60).padStart(2, "0")}
            </Text>
          </View>
          <View className="min-w-0 shrink flex-row items-center gap-1">
            <SymbolView
              name={discarding ? "xmark" : "chevron.up"}
              size={12}
              tintColorClassName={discarding ? "accent-danger-foreground" : "accent-icon-muted"}
              type="monochrome"
            />
            <Text
              numberOfLines={1}
              className={
                discarding
                  ? "shrink text-[13px] text-danger-foreground"
                  : "shrink text-[13px] text-foreground-muted"
              }
            >
              {discarding
                ? gt({ context: "release a held touch to cancel dictation" })`Release to cancel`
                : gt`Slide up to cancel`}
            </Text>
          </View>
        </View>
      )}
      <View className="h-[58px]" pointerEvents="none" style={{ opacity: discarding ? 0.45 : 1 }}>
        <ScrollView
          ref={scroll}
          scrollEnabled={false}
          showsVerticalScrollIndicator={false}
          onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })}
        >
          <Text style={{ fontSize: 19, lineHeight: 29 }}>
            {preview?.stable}
            <Text className="text-foreground-muted">
              {preview?.pending ?? (recording || finishing ? "" : hold.statusLabel)}
            </Text>
            {!finishing ? <Text className="text-foreground-muted">│</Text> : null}
          </Text>
        </ScrollView>
      </View>
      <Animated.View style={dim} className="flex-1 flex-row items-center" pointerEvents="none">
        <VoiceWaveform audioLevels={voice.audioLevels} />
      </Animated.View>
    </Animated.View>
  );
}
