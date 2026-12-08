/**
 * [INPUT]: Follow-up send options, trigger renderer, and primary/alternate send callbacks.
 * [OUTPUT]: Cross-platform iOS and Android long-press vertical glass rail overlay for send mode selection.
 * [POS]: Replaces the native long-press menu on ThreadComposer's Send button with a tactile frosted rail.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ActiveTurnComposerAction } from "@t3tools/client-runtime/state/composer-dispatch";
import { BlurView } from "expo-blur";
import * as Haptics from "expo-haptics";
import { useGT } from "gt-react-native";
import { type ComponentProps, useEffectEvent, useRef, useState } from "react";
import {
  I18nManager,
  Platform,
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions,
  type AccessibilityActionEvent,
  type AccessibilityActionInfo,
  type PressableProps,
  type ViewInstance,
  type ViewStyle,
} from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { useKeyboardState } from "react-native-keyboard-controller";
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  ReduceMotion,
  useAnimatedStyle,
  useDerivedValue,
  useReducedMotion,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ComposerActionButton } from "../../../components/ComposerToolbar";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import { GlassSurface } from "../../../components/ui/GlassSurface";
import { OverlayPortal } from "../../../components/ui/OverlayPortal";
import { useAndroidControlSizing } from "../../../components/ui/useAndroidControlSizing";
import { useHardwareBack } from "../../../lib/backHandler";
import { cn } from "../../../lib/cn";
import { useAppearancePreferences } from "../../settings/appearance/AppearancePreferencesProvider";
import {
  AndroidFrostedGlassCapsule,
  type AndroidBlurTargetRef,
} from "./AndroidFrostedGlassCapsule";
import { supportsAndroidHomeDockLiveBlur } from "./androidHomeDock.logic";
import { useAndroidOverlayBlurTarget } from "./AndroidOverlayBlurHost";
import {
  computeSendRailLayout,
  hasSendRailSlideEngaged,
  hitTestSendRailDrag,
  orderSendRailOptions,
  resolveSendRailRelease,
  sendRailActionIcon,
  type SendRailLayout,
  type SendRailOption,
  type SendRailRect,
  type SendRailViewport,
} from "./composerSendModeRail.logic";

const LONG_PRESS_ACTIVATION_MS = 260;
const RAIL_TRANSITION_MS = 160;
const PUCK_ANIMATION_MS = 140;
const OPEN_RAIL_ACTION = "bottega.openSendModeRail";
const VEIL_ENTERING = FadeIn.duration(RAIL_TRANSITION_MS).reduceMotion(ReduceMotion.System);
const VEIL_EXITING = FadeOut.duration(120).reduceMotion(ReduceMotion.System);

interface AnchorSnapshot extends SendRailRect {
  readonly keyboardWasVisible: boolean;
}

interface OverlayFrame extends SendRailRect {}

interface DragTracker {
  session: number;
  active: boolean;
  didDragIntoRail: boolean;
  keyboardWasVisible: boolean;
  originY: number;
  originTranslationY: number;
  minTranslationY: number | null;
  maxTranslationY: number | null;
  latestTranslationY: number | null;
  focusedAction: ActiveTurnComposerAction | null;
  suppressNextPress: boolean;
  layout: SendRailLayout | null;
  pendingRelease: { readonly success: boolean; readonly translationY: number } | null;
}

export interface ComposerSendModeRailProps {
  readonly size?: "regular" | "large";
  readonly icon: ComponentProps<typeof SymbolView>["name"];
  readonly accessibilityLabel: string;
  readonly menuAccessibilityLabel: string;
  readonly options: ReadonlyArray<SendRailOption>;
  readonly onPressPrimary: () => void;
  readonly onSelect: (action: ActiveTurnComposerAction) => void;
}

export function ComposerSendModeRail(props: ComposerSendModeRailProps) {
  const gt = useGT();
  const insets = useSafeAreaInsets();
  const windowDimensions = useWindowDimensions();
  const { scale } = useAndroidControlSizing();
  const { themeAppearance } = useAppearancePreferences();
  const reducedMotion = useReducedMotion();
  const keyboardVisible = useKeyboardState((state) => state.isVisible);
  const androidBlurTarget = useAndroidOverlayBlurTarget();

  // State rather than ref so the measurement callback can be invoked without compiler bailouts.
  const [anchorNode, setAnchorNode] = useState<ViewInstance | null>(null);
  const overlayRef = useRef<ViewInstance>(null);

  const [anchor, setAnchor] = useState<AnchorSnapshot | null>(null);
  const [overlay, setOverlay] = useState<OverlayFrame | null>(null);
  const [focusedAction, setFocusedAction] = useState<ActiveTurnComposerAction | null>(null);
  const [cancelHovered, setCancelHovered] = useState(false);

  const dragRef = useRef<DragTracker>({
    session: 0,
    active: false,
    didDragIntoRail: false,
    keyboardWasVisible: false,
    originY: 0,
    originTranslationY: 0,
    minTranslationY: null,
    maxTranslationY: null,
    latestTranslationY: null,
    focusedAction: null,
    suppressNextPress: false,
    layout: null,
    pendingRelease: null,
  });

  const orderedOptions = orderSendRailOptions(props.options);
  const isAndroid = Platform.OS === "android";
  const androidLiveBlur =
    isAndroid &&
    supportsAndroidHomeDockLiveBlur(Number(Platform.Version)) &&
    androidBlurTarget !== null;
  const isDark = themeAppearance === "dark";
  const isRTL = I18nManager.isRTL;

  const close = () => {
    dragRef.current.session += 1;
    dragRef.current.active = false;
    dragRef.current.didDragIntoRail = false;
    dragRef.current.minTranslationY = null;
    dragRef.current.maxTranslationY = null;
    dragRef.current.latestTranslationY = null;
    dragRef.current.focusedAction = null;
    dragRef.current.layout = null;
    dragRef.current.pendingRelease = null;
    setAnchor(null);
    setOverlay(null);
    setFocusedAction(null);
    setCancelHovered(false);
  };

  // The overlay is anchored to the Send button above the keyboard; dismiss cleanly if the keyboard closes.
  if (anchor?.keyboardWasVisible === true && !keyboardVisible) {
    setAnchor(null);
    setOverlay(null);
    setFocusedAction(null);
    setCancelHovered(false);
  }

  useHardwareBack(anchor !== null, () => {
    close();
    return true;
  });

  const buildLayout = (nextAnchor: SendRailRect, nextOverlay: SendRailViewport): SendRailLayout =>
    computeSendRailLayout({
      anchor: nextAnchor,
      overlay: nextOverlay,
      topInset: insets.top,
      optionCount: orderedOptions.length,
      isRTL,
      isAndroid,
      scale,
    });

  const hitTestTranslation = (
    translationY: number,
    layout: SendRailLayout,
    originY: number,
    originTranslationY: number,
  ): ActiveTurnComposerAction | null => {
    if (
      !hasSendRailSlideEngaged({
        translationY,
        originTranslationY,
        placement: layout.placement,
      })
    ) {
      return null;
    }
    return hitTestSendRailDrag({
      pointerY: layout.anchorTop + originY + (translationY - originTranslationY),
      layout,
      options: orderedOptions,
    });
  };

  const applyDragSample = (
    tracker: DragTracker,
    layout: SendRailLayout,
    translationY: number,
  ): ActiveTurnComposerAction | null => {
    const furthestTranslationY =
      layout.placement === "below" ? tracker.maxTranslationY : tracker.minTranslationY;
    if (
      furthestTranslationY !== null &&
      hitTestTranslation(
        furthestTranslationY,
        layout,
        tracker.originY,
        tracker.originTranslationY,
      ) !== null
    ) {
      tracker.didDragIntoRail = true;
    }
    const action = hitTestTranslation(
      translationY,
      layout,
      tracker.originY,
      tracker.originTranslationY,
    );
    if (action !== null) {
      tracker.didDragIntoRail = true;
    }
    tracker.focusedAction = action;
    return action;
  };

  const finishDrag = useEffectEvent((success: boolean, finalTranslationY: number) => {
    const tracker = dragRef.current;
    if (tracker.layout !== null) {
      applyDragSample(tracker, tracker.layout, finalTranslationY);
    }
    const outcome = resolveSendRailRelease({
      focusedAction: tracker.focusedAction,
      didDragIntoRail: tracker.didDragIntoRail,
      cancelled: !success,
    });
    tracker.active = false;
    tracker.pendingRelease = null;
    if (outcome.kind === "select") {
      close();
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      props.onSelect(outcome.action);
    } else if (outcome.kind === "cancel") {
      close();
    } else {
      setFocusedAction(null);
      setCancelHovered(false);
    }
  });

  const openFromAnchor = useEffectEvent((originY: number | null, originTranslationY: number) => {
    if (anchorNode === null || orderedOptions.length === 0) return;
    const isDrag = originY !== null;
    const tracker = dragRef.current;
    const session = tracker.session + 1;
    tracker.session = session;
    tracker.active = isDrag;
    tracker.didDragIntoRail = false;
    tracker.keyboardWasVisible = keyboardVisible;
    tracker.originY = originY ?? 0;
    tracker.originTranslationY = originTranslationY;
    tracker.minTranslationY = null;
    tracker.maxTranslationY = null;
    tracker.latestTranslationY = null;
    tracker.focusedAction = null;
    tracker.suppressNextPress = isDrag;
    tracker.layout = null;
    tracker.pendingRelease = null;

    anchorNode.measureInWindow((x, y, width, height) => {
      if (dragRef.current.session !== session) return;
      if (width <= 0 || height <= 0) {
        dragRef.current.active = false;
        dragRef.current.pendingRelease = null;
        return;
      }
      const snapshot: AnchorSnapshot = {
        x,
        y,
        width,
        height,
        keyboardWasVisible: dragRef.current.keyboardWasVisible,
      };
      const initialLayout = buildLayout(snapshot, windowDimensions);
      dragRef.current.originY =
        originY === null ? height / 2 : Math.min(height, Math.max(0, originY));
      dragRef.current.layout = initialLayout;

      if (dragRef.current.pendingRelease !== null) {
        const pending = dragRef.current.pendingRelease;
        applyDragSample(dragRef.current, initialLayout, pending.translationY);
        const outcome = resolveSendRailRelease({
          focusedAction: dragRef.current.focusedAction,
          didDragIntoRail: dragRef.current.didDragIntoRail,
          cancelled: !pending.success,
        });
        dragRef.current.active = false;
        dragRef.current.pendingRelease = null;
        if (outcome.kind === "select") {
          close();
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          props.onSelect(outcome.action);
          return;
        }
        if (outcome.kind === "cancel") {
          close();
          return;
        }
        setAnchor(snapshot);
        setOverlay(null);
        setFocusedAction(null);
        setCancelHovered(false);
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        return;
      }

      const initialFocus =
        dragRef.current.latestTranslationY !== null
          ? applyDragSample(dragRef.current, initialLayout, dragRef.current.latestTranslationY)
          : null;
      setAnchor(snapshot);
      setOverlay(null);
      setFocusedAction(initialFocus);
      setCancelHovered(dragRef.current.didDragIntoRail && initialFocus === null);
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    });
  });

  const handleDragStart = useEffectEvent((localY: number, translationY: number) => {
    openFromAnchor(localY, translationY);
  });

  const handleDragUpdate = useEffectEvent((translationY: number) => {
    const tracker = dragRef.current;
    if (!tracker.active || (tracker.keyboardWasVisible && !keyboardVisible)) {
      return;
    }
    tracker.latestTranslationY = translationY;
    tracker.minTranslationY =
      tracker.minTranslationY === null
        ? translationY
        : Math.min(tracker.minTranslationY, translationY);
    tracker.maxTranslationY =
      tracker.maxTranslationY === null
        ? translationY
        : Math.max(tracker.maxTranslationY, translationY);
    if (tracker.layout === null) {
      return;
    }
    const nextAction = hitTestTranslation(
      translationY,
      tracker.layout,
      tracker.originY,
      tracker.originTranslationY,
    );
    if (nextAction !== null) {
      tracker.didDragIntoRail = true;
    }
    if (nextAction !== tracker.focusedAction) {
      tracker.focusedAction = nextAction;
      setFocusedAction(nextAction);
      setCancelHovered(tracker.didDragIntoRail && nextAction === null);
      void Haptics.selectionAsync();
    }
  });

  const handleDragFinalize = useEffectEvent((translationY: number, success: boolean) => {
    const tracker = dragRef.current;
    if (!tracker.active) return;
    if (tracker.keyboardWasVisible && !keyboardVisible) {
      tracker.active = false;
      tracker.pendingRelease = null;
      return;
    }
    tracker.latestTranslationY = translationY;
    tracker.minTranslationY =
      tracker.minTranslationY === null
        ? translationY
        : Math.min(tracker.minTranslationY, translationY);
    tracker.maxTranslationY =
      tracker.maxTranslationY === null
        ? translationY
        : Math.max(tracker.maxTranslationY, translationY);
    if (tracker.layout === null) {
      tracker.pendingRelease = { success, translationY };
      return;
    }
    finishDrag(success, translationY);
  });

  const [longPressPanGesture] = useState(() =>
    Gesture.Pan()
      .activateAfterLongPress(LONG_PRESS_ACTIVATION_MS)
      .maxPointers(1)
      .shouldCancelWhenOutside(false)
      .runOnJS(true)
      .onStart((event) => handleDragStart(event.y, event.translationY))
      .onUpdate((event) => handleDragUpdate(event.translationY))
      .onFinalize((event, success) => handleDragFinalize(event.translationY, success)),
  );

  const handleTouchStart: NonNullable<PressableProps["onTouchStart"]> = () => {
    dragRef.current.suppressNextPress = anchor !== null;
  };

  const handlePrimaryPress: NonNullable<PressableProps["onPress"]> = (event) => {
    // Accessibility clicks lack touch identifiers and must ignore previous touch cancellation.
    const isTouch = typeof event.nativeEvent.identifier === "number";
    if (isTouch ? dragRef.current.suppressNextPress || anchor !== null : anchor !== null) {
      if (isTouch) {
        dragRef.current.suppressNextPress = false;
      }
      return;
    }
    props.onPressPrimary();
  };

  const accessibilityActions: AccessibilityActionInfo[] = [
    ...orderedOptions.map((option) => ({
      name: option.id,
      label: option.title,
    })),
    { name: OPEN_RAIL_ACTION, label: props.menuAccessibilityLabel },
  ];

  const handleAccessibilityAction = (event: AccessibilityActionEvent) => {
    const name = event.nativeEvent.actionName;
    if (name === OPEN_RAIL_ACTION || name === "longpress") {
      openFromAnchor(null, 0);
      return;
    }
    const matched = orderedOptions.find((option) => option.id === name);
    if (matched) {
      props.onSelect(matched.id);
    }
  };

  const measureOverlay = () => {
    if (anchor === null) return;
    overlayRef.current?.measureInWindow((x, y, width, height) => {
      if (width <= 0 || height <= 0) return;
      const measured: OverlayFrame = { x, y, width, height };
      const localAnchor: SendRailRect = {
        x: anchor.x - measured.x,
        y: anchor.y - measured.y,
        width: anchor.width,
        height: anchor.height,
      };
      dragRef.current.layout = buildLayout(localAnchor, measured);
      setOverlay(measured);
    });
  };

  const activeLayout =
    anchor === null
      ? null
      : buildLayout(
          overlay === null
            ? anchor
            : {
                x: anchor.x - overlay.x,
                y: anchor.y - overlay.y,
                width: anchor.width,
                height: anchor.height,
              },
          overlay ?? windowDimensions,
        );

  const veilTint = isAndroid
    ? androidLiveBlur
      ? isDark
        ? "rgba(10, 10, 10, 0.68)"
        : "rgba(255, 255, 255, 0.74)"
      : isDark
        ? "rgba(10, 10, 10, 0.90)"
        : "rgba(255, 255, 255, 0.90)"
    : isDark
      ? "rgba(10, 10, 10, 0.80)"
      : "rgba(255, 255, 255, 0.82)";
  const railFallbackColor = isDark ? "rgba(62, 62, 68, 0.9)" : "rgba(214, 214, 220, 0.88)";
  const railGlassTint = isDark ? "rgba(66, 66, 72, 0.48)" : "rgba(214, 214, 220, 0.52)";
  const railBorderColor = isDark ? "rgba(255, 255, 255, 0.12)" : "rgba(10, 10, 10, 0.06)";
  const closeBg = isDark ? "#2c2c2e" : "#efefef";
  const iosPuckIdleBg = isDark ? "rgba(255, 255, 255, 0.15)" : "rgba(255, 255, 255, 0.92)";
  const iosPuckIdleIcon = isDark ? "#f0f0f0" : "#404040";

  // Android Fabric layout-entering animations inside OverlayPortal can stall BlurView frames.
  const enteringVeil = reducedMotion || isAndroid ? undefined : VEIL_ENTERING;
  const exitingVeil = reducedMotion || isAndroid ? undefined : VEIL_EXITING;

  return (
    <>
      <GestureDetector gesture={longPressPanGesture}>
        <View ref={setAnchorNode} collapsable={false}>
          <ComposerActionButton
            accessibilityLabel={props.accessibilityLabel}
            size={props.size}
            icon={props.icon}
            variant="primary"
            onPress={handlePrimaryPress}
            onTouchStart={handleTouchStart}
            accessibilityActions={accessibilityActions}
            onAccessibilityAction={handleAccessibilityAction}
          />
        </View>
      </GestureDetector>

      {activeLayout === null ? null : (
        <OverlayPortal>
          <Animated.View
            ref={overlayRef}
            collapsable={false}
            accessibilityViewIsModal
            entering={enteringVeil}
            exiting={exitingVeil}
            onLayout={measureOverlay}
            style={StyleSheet.absoluteFill}
          >
            {/* Atmospheric frosted veil matching the screen scheme */}
            {!isAndroid ? (
              <BlurView
                pointerEvents="none"
                intensity={isDark ? 36 : 42}
                tint={isDark ? "dark" : "light"}
                style={StyleSheet.absoluteFill}
              />
            ) : androidLiveBlur ? (
              <BlurView
                pointerEvents="none"
                blurTarget={androidBlurTarget}
                blurMethod="dimezisBlurViewSdk31Plus"
                intensity={isDark ? 36 : 42}
                blurReductionFactor={3}
                tint={isDark ? "dark" : "light"}
                style={StyleSheet.absoluteFill}
              />
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={gt`Cancel`}
              onPress={close}
              style={[StyleSheet.absoluteFill, { backgroundColor: veilTint }]}
            />

            {/* Crisp centered header title */}
            {activeLayout.showHeader ? (
              <View
                pointerEvents="none"
                style={{
                  position: "absolute",
                  top: Math.max(insets.top + 14, 24),
                  left: 24,
                  right: 24,
                  alignItems: "center",
                }}
              >
                <Text
                  accessibilityRole="header"
                  className="text-lg font-t3-semibold text-foreground"
                >
                  {gt`Send mode`}
                </Text>
              </View>
            ) : null}

            {/* Continuous translucent vertical capsule rail */}
            {isAndroid ? (
              <View
                pointerEvents="none"
                style={{
                  position: "absolute",
                  left: activeLayout.railLeft,
                  top: activeLayout.railTop,
                  width: activeLayout.railWidth,
                  height: activeLayout.railHeight,
                }}
              >
                <AndroidFrostedGlassCapsule
                  isDark={isDark}
                  blurTarget={androidBlurTarget}
                  radius={activeLayout.railWidth / 2}
                  style={StyleSheet.absoluteFill}
                />
              </View>
            ) : (
              <View
                pointerEvents="none"
                style={{
                  position: "absolute",
                  left: activeLayout.railLeft,
                  top: activeLayout.railTop,
                  width: activeLayout.railWidth,
                  height: activeLayout.railHeight,
                  borderRadius: activeLayout.railWidth / 2,
                  shadowColor: "#000000",
                  shadowOpacity: isDark ? 0.42 : 0.08,
                  shadowRadius: 24,
                  shadowOffset: { width: 0, height: 10 },
                }}
              >
                <View
                  style={[
                    StyleSheet.absoluteFill,
                    {
                      borderRadius: activeLayout.railWidth / 2,
                      overflow: "hidden",
                      borderWidth: StyleSheet.hairlineWidth,
                      borderColor: railBorderColor,
                    },
                  ]}
                >
                  <GlassSurface
                    chrome="none"
                    glassEffectStyle="regular"
                    tintColor={railGlassTint}
                    fallbackColor={railFallbackColor}
                    style={[StyleSheet.absoluteFill, { borderRadius: activeLayout.railWidth / 2 }]}
                  >
                    {null}
                  </GlassSurface>
                </View>
              </View>
            )}

            {/* Full-row interactive option stops */}
            {orderedOptions.map((option, index) => {
              const stop = activeLayout.stops[index];
              if (!stop) return null;
              const isFocused = focusedAction === option.id;
              return (
                <SendRailOptionRow
                  key={option.id}
                  option={option}
                  stopTop={stop.top}
                  stopHeight={stop.height}
                  layout={activeLayout}
                  isFocused={isFocused}
                  defaultBadgeLabel={gt`Default`}
                  iosPuckIdleBg={iosPuckIdleBg}
                  iosPuckIdleIcon={iosPuckIdleIcon}
                  isDark={isDark}
                  isRTL={isRTL}
                  onPressIn={() => {
                    setFocusedAction(option.id);
                    void Haptics.selectionAsync();
                  }}
                  onPressOut={() => setFocusedAction(null)}
                  onPress={() => {
                    close();
                    props.onSelect(option.id);
                  }}
                />
              );
            })}

            {/* Bottom cancel anchor aligned on the rail's vertical centerline */}
            <SendRailCancelAnchor
              layout={activeLayout}
              cancelHovered={cancelHovered}
              isAndroid={isAndroid}
              isDark={isDark}
              androidBlurTarget={androidBlurTarget}
              closeBg={closeBg}
              cancelLabel={gt`Cancel`}
              hintText={cancelHovered ? gt`Release to cancel` : gt`Slide up or tap to choose`}
              isRTL={isRTL}
              onClose={close}
            />
          </Animated.View>
        </OverlayPortal>
      )}
    </>
  );
}

function SendRailOptionRow(props: {
  readonly option: SendRailOption;
  readonly stopTop: number;
  readonly stopHeight: number;
  readonly layout: SendRailLayout;
  readonly isFocused: boolean;
  readonly defaultBadgeLabel: string;
  readonly iosPuckIdleBg: string;
  readonly iosPuckIdleIcon: string;
  readonly isDark: boolean;
  readonly isRTL: boolean;
  readonly onPressIn: () => void;
  readonly onPressOut: () => void;
  readonly onPress: () => void;
}) {
  const { option, layout, isFocused } = props;
  const reducedMotion = useReducedMotion();
  const focusProgress = useDerivedValue(() => {
    const target = isFocused ? 1 : 0;
    return reducedMotion
      ? target
      : withTiming(target, {
          duration: PUCK_ANIMATION_MS,
          easing: Easing.out(Easing.cubic),
          reduceMotion: ReduceMotion.System,
        });
  });
  const puckAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: 1 + focusProgress.value * 0.12 }],
  }));

  const isAndroid = Platform.OS === "android";
  const basePuckSize = Math.round(layout.railWidth * 0.72);
  const iconSize = Math.round(basePuckSize * 0.45);
  const labelsOnLeft = layout.labelsOnLeft;
  const rowDirection = labelsOnLeft !== props.isRTL ? "row" : "row-reverse";
  const labelAlign = labelsOnLeft !== props.isRTL ? "flex-end" : "flex-start";
  const rowLeft = labelsOnLeft ? layout.horizontalMargin : layout.railLeft;
  const rowRight = labelsOnLeft ? undefined : layout.horizontalMargin;
  const rowWidth = labelsOnLeft
    ? layout.railLeft + layout.railWidth - layout.horizontalMargin
    : undefined;
  const androidTextTrim = isAndroid ? ({ includeFontPadding: false } as const) : undefined;
  const idlePuckStyle: ViewStyle = isAndroid
    ? props.isDark
      ? {
          backgroundColor: "rgba(255, 255, 255, 0.15)",
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: "rgba(255, 255, 255, 0.14)",
          borderTopColor: "rgba(255, 255, 255, 0.24)",
        }
      : {
          backgroundColor: "rgba(15, 23, 42, 0.075)",
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: "rgba(255, 255, 255, 0.58)",
        }
    : { backgroundColor: props.iosPuckIdleBg };

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={
        option.isDefault
          ? `${option.title}, ${props.defaultBadgeLabel}, ${option.subtitle}`
          : `${option.title}, ${option.subtitle}`
      }
      accessibilityState={{ selected: isFocused }}
      onPressIn={props.onPressIn}
      onPressOut={props.onPressOut}
      onPress={props.onPress}
      style={{
        position: "absolute",
        top: props.stopTop,
        left: rowLeft,
        right: rowRight,
        width: rowWidth,
        height: props.stopHeight,
        flexDirection: rowDirection,
        alignItems: "center",
        justifyContent: "flex-end",
        gap: layout.labelRailGap,
      }}
    >
      <View
        style={{
          flex: 1,
          alignItems: labelAlign,
          gap: 2,
        }}
      >
        <View
          style={{
            flexDirection: rowDirection,
            alignItems: "center",
            gap: 6,
          }}
        >
          {option.isDefault ? (
            <View
              className={cn(
                "rounded-full px-2 py-0.5",
                props.isDark ? "bg-white/[0.12]" : "bg-foreground/[0.07]",
              )}
            >
              <Text
                className="text-3xs font-t3-medium text-foreground-muted"
                style={androidTextTrim}
              >
                {props.defaultBadgeLabel}
              </Text>
            </View>
          ) : null}
          <Text
            numberOfLines={1}
            className={cn(
              "text-base text-foreground",
              isFocused ? "font-t3-bold" : "font-t3-semibold",
            )}
            style={androidTextTrim}
          >
            {option.title}
          </Text>
        </View>
        <Text
          numberOfLines={2}
          className="text-xs text-foreground-muted"
          style={[androidTextTrim, { textAlign: labelsOnLeft ? "right" : "left" }]}
        >
          {option.subtitle}
        </Text>
      </View>

      <View
        style={{
          width: layout.railWidth,
          height: props.stopHeight,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Animated.View
          className={isFocused ? "bg-primary" : undefined}
          style={[
            puckAnimatedStyle,
            {
              width: basePuckSize,
              height: basePuckSize,
              borderRadius: basePuckSize / 2,
              alignItems: "center",
              justifyContent: "center",
              shadowColor: "#000000",
              shadowOpacity: isFocused ? (props.isDark ? 0.36 : 0.2) : 0,
              shadowRadius: isFocused ? 12 : 0,
              shadowOffset: { width: 0, height: isFocused ? 4 : 0 },
              elevation: isFocused ? 4 : 0,
            },
            isFocused ? undefined : idlePuckStyle,
          ]}
        >
          <SymbolView
            name={sendRailActionIcon(option.id)}
            size={iconSize}
            weight="semibold"
            tintColorClassName={
              isFocused ? "accent-primary-foreground" : isAndroid ? "accent-foreground" : undefined
            }
            tintColor={isFocused || isAndroid ? undefined : props.iosPuckIdleIcon}
            type="monochrome"
          />
        </Animated.View>
      </View>
    </Pressable>
  );
}

function SendRailCancelAnchor(props: {
  readonly layout: SendRailLayout;
  readonly cancelHovered: boolean;
  readonly isAndroid: boolean;
  readonly isDark: boolean;
  readonly androidBlurTarget: AndroidBlurTargetRef | null;
  readonly closeBg: string;
  readonly cancelLabel: string;
  readonly hintText: string;
  readonly isRTL: boolean;
  readonly onClose: () => void;
}) {
  const { layout, cancelHovered } = props;
  const reducedMotion = useReducedMotion();
  const hoverProgress = useDerivedValue(() => {
    const target = cancelHovered ? 1 : 0;
    return reducedMotion
      ? target
      : withTiming(target, {
          duration: PUCK_ANIMATION_MS,
          easing: Easing.out(Easing.cubic),
          reduceMotion: ReduceMotion.System,
        });
  });
  const circleStyle = useAnimatedStyle(() => ({
    transform: [{ scale: 1 + hoverProgress.value * 0.08 }],
  }));

  const labelsOnLeft = layout.labelsOnLeft;
  const hintAlign = labelsOnLeft !== props.isRTL ? "flex-end" : "flex-start";
  const anchorLeft = layout.anchorCenterX - layout.anchorHitSize / 2;
  const anchorTop = layout.anchorCenterY - layout.anchorHitSize / 2;
  const radius = layout.anchorVisualSize / 2;
  const androidTextTrim = props.isAndroid ? ({ includeFontPadding: false } as const) : undefined;
  const cancelHoverTint = cancelHovered
    ? props.isDark
      ? "rgba(255, 255, 255, 0.12)"
      : "rgba(15, 23, 42, 0.07)"
    : "transparent";

  return (
    <>
      <View
        pointerEvents="none"
        style={{
          position: "absolute",
          top: anchorTop,
          height: layout.anchorHitSize,
          left: labelsOnLeft
            ? layout.horizontalMargin
            : layout.railLeft + layout.railWidth + layout.labelRailGap,
          right: labelsOnLeft ? undefined : layout.horizontalMargin,
          width: labelsOnLeft
            ? Math.max(0, layout.railLeft - layout.labelRailGap - layout.horizontalMargin)
            : undefined,
          justifyContent: "center",
          alignItems: hintAlign,
        }}
      >
        <Text
          numberOfLines={1}
          className={
            cancelHovered
              ? "text-xs font-t3-medium text-foreground"
              : "text-xs text-foreground-muted"
          }
          style={[androidTextTrim, { textAlign: labelsOnLeft ? "right" : "left" }]}
        >
          {props.hintText}
        </Text>
      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={props.cancelLabel}
        onPress={props.onClose}
        style={{
          position: "absolute",
          left: anchorLeft,
          top: anchorTop,
          width: layout.anchorHitSize,
          height: layout.anchorHitSize,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {props.isAndroid ? (
          <Animated.View style={circleStyle}>
            <AndroidFrostedGlassCapsule
              isDark={props.isDark}
              blurTarget={props.androidBlurTarget}
              radius={radius}
              style={{
                width: layout.anchorVisualSize,
                height: layout.anchorVisualSize,
              }}
            >
              <View
                style={{
                  flex: 1,
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: cancelHoverTint,
                }}
              >
                <SymbolView
                  name="xmark"
                  size={16}
                  weight="semibold"
                  tintColorClassName="accent-foreground"
                  type="monochrome"
                />
              </View>
            </AndroidFrostedGlassCapsule>
          </Animated.View>
        ) : (
          <Animated.View
            style={[
              circleStyle,
              {
                width: layout.anchorVisualSize,
                height: layout.anchorVisualSize,
                borderRadius: radius,
                backgroundColor: props.closeBg,
                alignItems: "center",
                justifyContent: "center",
                shadowColor: "#000000",
                shadowOpacity: 0.1,
                shadowRadius: 8,
                shadowOffset: { width: 0, height: 2 },
              },
            ]}
          >
            <SymbolView
              name="xmark"
              size={16}
              weight="semibold"
              tintColorClassName="accent-foreground"
              type="monochrome"
            />
          </Animated.View>
        )}
      </Pressable>
    </>
  );
}
