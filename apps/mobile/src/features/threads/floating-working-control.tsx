/**
 * [INPUT]: Thread activity, queue and preview state, and whether the feed is at its end.
 * [OUTPUT]: Floating thread actions and a platform-adapted scroll-to-end button.
 * [POS]: Places the controls above the composer without changing the feed height.
 * [PROTOCOL]: Update this header when making changes.
 */
import { GlassContainer, GlassView } from "expo-glass-effect";
import { useGT, plural, part } from "gt-react-native";
import { Fragment, type ReactNode, useEffect, useRef, useState } from "react";
import {
  type LayoutChangeEvent,
  Platform,
  Pressable,
  useWindowDimensions,
  View,
} from "react-native";
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  ReduceMotion,
  type SharedValue,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { withUniwind } from "uniwind";

import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { AppText as Text } from "../../components/ui/AppText";
import { SymbolView } from "../../components/ui/AppSymbol";
import { ControlPill } from "../../components/ui/ControlPill";
import { NATIVE_LIQUID_GLASS_SUPPORTED } from "../../native/native-glass";
// bottega: Android renders matching 44dp Liquid Glass capsules with an icon-only scroll button and proportional spacing.
import {
  ANDROID_FLOATING_CONTROL_HEIGHT,
  AndroidFloatingWorkingRow,
  resolveFloatingControlMetrics,
} from "../apps/workspace/AndroidFloatingWorkingControl";
import type { AndroidGlassBackdropHandle } from "../apps/workspace/AndroidLiquidGlass";
// bottega: Merge thread-group switcher and side chats into one shared Liquid Glass floating control capsule segment.
import {
  FloatingGroupWorkspaceButton,
  type FloatingGroupWorkspaceControlProps,
} from "../apps/workspace/ThreadGroupCapsule";
import {
  FloatingSideChatsButton,
  type FloatingSideChatsControlProps,
} from "../apps/workspace/ThreadSideChatsCapsule";
import { resolveFloatingSideChatsMetrics } from "../apps/workspace/threadSideChatsCapsule.logic";
import { BrowserPreviewButton } from "../browser/browser-preview-button";
import { DevicePreviewButton } from "../devices/device-preview-button";
import type { FloatingStatusAction, FloatingWorkingStatus } from "./floating-working-status";
import { ShimmeringWorkContent } from "./thread-work-log";

const CONTROL_HEIGHT = 44;
const CONTROL_GAP = 10;
const COMPOSER_CAPSULE_INSET = 6;
const GLASS_MERGE_SPACING = 12;
const CONTROL_ENTERING = FadeIn.duration(180).reduceMotion(ReduceMotion.System);
const CONTROL_EXITING = FadeOut.duration(120).reduceMotion(ReduceMotion.System);
const CONTROL_TIMING = {
  duration: 240,
  easing: Easing.out(Easing.cubic),
  reduceMotion: ReduceMotion.System,
} as const;
const SCROLL_BUTTON_WIDTH = 44;
const CONTROL_ROW_GAP = 16;
const CONTROL_SEPARATION = (CONTROL_ROW_GAP + SCROLL_BUTTON_WIDTH) / 2;
const LABEL_ENTERING = FadeIn.duration(160).delay(80).reduceMotion(ReduceMotion.System);
const LABEL_EXITING = FadeOut.duration(100).reduceMotion(ReduceMotion.System);

// Expo reapplies glass after layout or reattachment, restoring material UIKit can lose behind visible labels.
const UniwindGlassView = withUniwind(GlassView, {
  style: { fromClassName: "className" },
});
const UniwindGlassContainer = withUniwind(GlassContainer, {
  style: { fromClassName: "className" },
});
const AnimatedGlassView = Animated.createAnimatedComponent(UniwindGlassView);

// Segment widths feed back into labelWidth; ignore sub-point changes to avoid rounding-driven ellipsis loops.
function settleWidth(next: number) {
  return (current: number) => (Math.abs(current - next) < 1 ? current : next);
}

// bottega: Account for Android's taller 44dp floating capsules so clearance above the composer matches iOS.
const FLOATING_CONTROL_METRICS = resolveFloatingControlMetrics({
  height: CONTROL_HEIGHT,
  gap: CONTROL_GAP,
  composerInset: COMPOSER_CAPSULE_INSET,
});
const CONTROL_OVERLAY_OFFSET = FLOATING_CONTROL_METRICS.overlayOffset;
export const FLOATING_WORKING_CONTROL_COVERAGE = FLOATING_CONTROL_METRICS.coverage;

export function FloatingWorkingControl(props: {
  readonly colorScheme: "light" | "dark";
  readonly status: FloatingWorkingStatus | null;
  readonly extensionStatus?: { readonly label: string; readonly onPress: () => void } | null;
  readonly devicePreview: { readonly count: number; readonly onPress: () => void } | null;
  readonly browserPreview: { readonly count: number; readonly onPress: () => void } | null;
  readonly showScrollToEnd: boolean;
  readonly onScrollToEnd: () => void;
  readonly queuedCount: number;
  readonly onOpenQueue: () => void;
  // bottega: Side chats or a unified thread-group switcher share one slot in the floating capsule.
  readonly sideChats?: FloatingSideChatsControlProps | null;
  readonly groupCapsule?: FloatingGroupWorkspaceControlProps | null;
  readonly lift?: SharedValue<number>;
  // bottega: Sibling Android backdrop handle so floating controls render live Liquid Glass on API 33+ and BlurView on API 31-32.
  readonly androidBackdrop?: AndroidGlassBackdropHandle | null;
}) {
  const gt = useGT();
  const android = Platform.OS === "android";
  const { width: windowWidth } = useWindowDimensions();
  const reducedMotion = useReducedMotion();
  const [overlayWidth, setOverlayWidth] = useState(windowWidth);
  const [queueWidth, setQueueWidth] = useState(0);
  const [actionWidth, setActionWidth] = useState(0);
  const [extensionWidth, setExtensionWidth] = useState(0);
  const extensionStatus = props.extensionStatus ?? null;
  const extensionOnly = props.status?.kind === "extension";
  const useGlass = NATIVE_LIQUID_GLASS_SUPPORTED && !extensionOnly;
  const actions: ReadonlyArray<FloatingStatusAction> =
    props.status?.kind === "goal"
      ? props.status.actions
      : props.status?.kind === "stop" && props.status.action !== null
        ? [props.status.action]
        : [];
  const hasQueue = props.queuedCount > 0;
  const hasPreview = props.devicePreview !== null || props.browserPreview !== null;
  // bottega: Account for the unified group switcher or side chats sharing one floating capsule slot.
  const groupCapsuleCount =
    props.groupCapsule != null
      ? props.groupCapsule.otherActiveMembers.length +
        props.groupCapsule.otherSettledMembers.length +
        props.groupCapsule.sideChats.length
      : 0;
  const hasGroupCapsule =
    props.groupCapsule != null &&
    props.groupCapsule.otherActiveMembers.length + props.groupCapsule.otherSettledMembers.length >
      0;
  const hasSideChats =
    !hasGroupCapsule && props.sideChats != null && props.sideChats.items.length > 0;
  const hasWorkspaceSegment = hasGroupCapsule || hasSideChats;
  const workspaceSegmentCount = hasGroupCapsule
    ? groupCapsuleCount
    : (props.sideChats?.items.length ?? 0);
  const [previewWidth, setPreviewWidth] = useState(0);
  // bottega: Measure the group/side-chats segment so status labels yield space without clipping.
  const [sideChatsWidth, setSideChatsWidth] = useState(0);
  const rowWidth = Math.min(overlayWidth, windowWidth);
  // bottega: Include the group/side-chats segment width in accessory space reserved from status labels.
  const accessoryWidth =
    (actions.length > 0 ? actionWidth : 0) +
    (hasQueue ? queueWidth : 0) +
    (hasPreview ? previewWidth : 0) +
    (hasWorkspaceSegment ? sideChatsWidth : 0);
  // bottega: Android uses a 44dp circular icon-only scroll button matching the capsule height.
  const scrollControlWidth = android ? ANDROID_FLOATING_CONTROL_HEIGHT : CONTROL_HEIGHT;
  const reservedWidth = props.showScrollToEnd ? scrollControlWidth + 32 : 16;
  const availableLabelWidth = Math.max(0, rowWidth - reservedWidth - accessoryWidth);
  const labelWidth = Math.max(
    0,
    availableLabelWidth - (extensionStatus === null ? 0 : extensionWidth),
  );
  const separationProgress = useSharedValue(props.showScrollToEnd ? 1 : 0);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- animates the Reanimated separation value when scroll-to-end visibility changes
  useEffect(() => {
    separationProgress.set(withTiming(props.showScrollToEnd ? 1 : 0, CONTROL_TIMING));
  }, [props.showScrollToEnd, separationProgress]);

  const lift = props.lift;
  const liftStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: -(lift?.value ?? 0) }],
  }));
  const arrowTransformStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: -CONTROL_SEPARATION * (1 - separationProgress.value) }],
  }));
  const arrowContentStyle = useAnimatedStyle(() => ({
    opacity: separationProgress.value,
  }));

  // Animate an in-flow sizer for native glass layout. Measure labels at fixed width to avoid repeated animation retargeting.
  const capsuleWidth = useSharedValue<number | null>(null);
  const measuredWidthRef = useRef<number | null>(null);
  const handleLabelLayout = (event: LayoutChangeEvent) => {
    const width = event.nativeEvent.layout.width;
    if (width === measuredWidthRef.current) {
      return;
    }
    const first = measuredWidthRef.current === null;
    measuredWidthRef.current = width;
    capsuleWidth.set(first ? width : withTiming(width, CONTROL_TIMING));
  };
  const hasStatus = props.status !== null;
  // bottega: Keep the capsule visible whenever a group switcher or side chats are present.
  const hasCapsule = hasStatus || hasQueue || hasPreview || hasWorkspaceSegment;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- clears the Reanimated capsule width value and measured width when the status goes away
  useEffect(() => {
    if (!hasStatus) {
      measuredWidthRef.current = null;
      capsuleWidth.set(null);
    }
  }, [capsuleWidth, hasStatus]);
  const capsuleStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: CONTROL_SEPARATION * (1 - separationProgress.value) }],
  }));
  const capsuleSizerStyle = useAnimatedStyle(() => ({
    width: capsuleWidth.value ?? 0,
  }));

  // Pressing "Scroll to end" hides it, so it must act on release, not press-in: React Native's
  // responder stays on a view removed mid-touch, and the next tap (often Send) is lost.
  if (!hasCapsule && !props.showScrollToEnd) {
    return null;
  }

  // bottega: Delegate group/side-chat sizing, preview compaction, and dividers to the Bottega workspace module.
  const sideChatsMetrics = resolveFloatingSideChatsMetrics({
    sideChatCount: workspaceSegmentCount,
    hasStatus,
    hasExtensionStatus: extensionStatus !== null,
    hasActions: actions.length > 0,
    hasQueue,
    hasDevicePreview: props.devicePreview !== null,
    hasBrowserPreview: props.browserPreview !== null,
    controlHeight: CONTROL_HEIGHT,
    rowWidth,
    reservedWidth,
    previewWidth,
    queueWidth,
  });
  const previewCompact = sideChatsMetrics.previewCompact;
  const statusInteractive =
    props.status?.kind === "connection" ||
    props.status?.kind === "extension" ||
    props.status?.kind === "child-input" ||
    props.status?.kind === "goal";
  // bottega: Keep the capsule interactive when side chats are shown inside it.
  const capsuleInteractive =
    statusInteractive ||
    extensionStatus !== null ||
    actions.length > 0 ||
    sideChatsMetrics.hasSideChats ||
    hasQueue ||
    hasPreview;
  const statusContent =
    props.status !== null ? (
      <View
        pointerEvents={statusInteractive ? "box-none" : "none"}
        className="h-11 items-center justify-center overflow-hidden"
      >
        <Animated.View className="h-11" style={capsuleSizerStyle} />
        <View
          pointerEvents={statusInteractive ? "box-none" : "none"}
          className="absolute h-11 items-center justify-center"
          style={{ width: labelWidth }}
        >
          <FloatingStatusLabel
            key={
              props.status.kind === "extension"
                ? props.status.kind
                : `${props.status.kind}:${props.status.label}`
            }
            status={props.status}
            onLayout={handleLabelLayout}
          />
        </View>
      </View>
    ) : null;

  const capsuleContent = (
    <View className="flex-row items-center">
      {statusContent}
      {extensionStatus !== null ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={extensionStatus.label}
          accessibilityHint={gt`Shows the full Pi status`}
          onPress={extensionStatus.onPress}
          onLayout={(event) => setExtensionWidth(settleWidth(event.nativeEvent.layout.width))}
          style={{ maxWidth: availableLabelWidth * 0.5 }}
          className="h-11 flex-row items-center px-3 active:opacity-70"
        >
          {hasStatus ? <View className="absolute left-0 h-4 w-px bg-border" /> : null}
          <Text className="shrink font-t3-medium text-xs text-foreground" numberOfLines={1}>
            {extensionStatus.label}
          </Text>
        </Pressable>
      ) : null}
      {actions.length > 0 ? (
        <View
          onLayout={(event) => setActionWidth(settleWidth(event.nativeEvent.layout.width))}
          className="h-11 flex-row items-center"
        >
          {actions.map((action) => (
            <Fragment key={action.label}>
              <View className="h-4 w-px bg-border" />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={action.accessibilityLabel}
                accessibilityState={{ disabled: action.disabled }}
                disabled={action.disabled}
                onPress={action.onPress}
                className={`h-11 items-center justify-center px-3 active:opacity-70 ${action.disabled ? "opacity-50" : ""}`}
              >
                <Text className="font-t3-medium text-xs text-foreground" numberOfLines={1}>
                  {action.label}
                </Text>
              </Pressable>
            </Fragment>
          ))}
        </View>
      ) : null}
      {/* bottega: Render the unified group switcher or side chats as one native segment inside the floating Liquid Glass capsule. */}
      {sideChatsMetrics.hasSideChats &&
      ((hasGroupCapsule && props.groupCapsule != null) || props.sideChats != null) ? (
        <View
          className="h-11 flex-row items-center"
          onLayout={(event) => setSideChatsWidth(settleWidth(event.nativeEvent.layout.width))}
        >
          {sideChatsMetrics.dividerBeforeSideChats ? <View className="h-4 w-px bg-border" /> : null}
          {hasGroupCapsule && props.groupCapsule != null ? (
            <FloatingGroupWorkspaceButton
              {...props.groupCapsule}
              crowded={sideChatsMetrics.crowded}
              availableWidth={sideChatsMetrics.availableWidth}
            />
          ) : props.sideChats != null ? (
            <FloatingSideChatsButton
              {...props.sideChats}
              crowded={sideChatsMetrics.crowded}
              availableWidth={sideChatsMetrics.availableWidth}
            />
          ) : null}
        </View>
      ) : null}
      {hasPreview ? (
        <View
          className="h-11 flex-row items-center"
          onLayout={(event) => setPreviewWidth(settleWidth(event.nativeEvent.layout.width))}
        >
          {/* bottega: Separate previews from leading status or side-chat segments. */}
          {sideChatsMetrics.dividerBeforePreview ? <View className="h-4 w-px bg-border" /> : null}
          {props.devicePreview !== null ? (
            <DevicePreviewButton {...props.devicePreview} compact={previewCompact} />
          ) : null}
          {props.browserPreview !== null ? (
            <BrowserPreviewButton {...props.browserPreview} compact={previewCompact} />
          ) : null}
        </View>
      ) : null}
      {hasQueue ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={gt`${plural({ count: props.queuedCount }, { one: part`Open queue, ${{ count: props.queuedCount }} message`, other: part`Open queue, ${{ count: props.queuedCount }} messages` })}`}
          accessibilityHint={gt`Opens queued messages to send now, edit, or remove`}
          onPress={props.onOpenQueue}
          onLayout={(event) => setQueueWidth(settleWidth(event.nativeEvent.layout.width))}
          style={{ maxWidth: Math.min(overlayWidth, windowWidth) * 0.45 }}
          className="h-11 flex-row items-center gap-2 px-3 active:opacity-70"
        >
          {/* bottega: Separate the queue segment from leading status, side chats, or previews. */}
          {sideChatsMetrics.dividerBeforeQueue ? (
            <View className="absolute left-0 h-4 w-px bg-border" />
          ) : null}
          <SymbolView name="list.number" size={13} tintColorClassName="accent-foreground" />
          <Text className="shrink font-t3-medium text-xs tabular-nums" numberOfLines={1}>
            {gt`${plural({ count: props.queuedCount }, { other: part`${{ count: props.queuedCount }} queued` })}`}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );

  return (
    <Animated.View
      pointerEvents="box-none"
      className="absolute left-0 right-0 z-20 items-center"
      style={[{ top: -CONTROL_OVERLAY_OFFSET }, liftStyle]}
      onLayout={(event) => setOverlayWidth(event.nativeEvent.layout.width)}
      entering={useGlass || extensionOnly || reducedMotion ? undefined : CONTROL_ENTERING}
      exiting={useGlass || extensionOnly || reducedMotion ? undefined : CONTROL_EXITING}
    >
      {/* bottega: Render Android floating controls as matching 44dp Liquid Glass capsules with an icon-only scroll button. */}
      {android ? (
        <AndroidFloatingWorkingRow
          colorScheme={props.colorScheme}
          backdrop={props.androidBackdrop ?? null}
          hasCapsule={hasCapsule}
          capsuleInteractive={capsuleInteractive}
          capsuleContent={capsuleContent}
          showScrollToEnd={props.showScrollToEnd}
          scrollLabel={gt`Scroll to end`}
          onScrollToEnd={props.onScrollToEnd}
        />
      ) : hasCapsule && useGlass ? (
        <UniwindGlassContainer
          spacing={GLASS_MERGE_SPACING}
          pointerEvents="box-none"
          className="flex-row items-center gap-4"
        >
          {/* No overflow-hidden on interactive GlassView: clipsToBounds clips UIKit's interactive glass highlight inside the expanding rim. */}
          <AnimatedGlassView
            colorScheme={props.colorScheme}
            glassEffectStyle="regular"
            isInteractive={capsuleInteractive}
            pointerEvents={capsuleInteractive ? "box-none" : "none"}
            className="h-11 items-center justify-center rounded-full"
            style={capsuleStyle}
          >
            {capsuleContent}
          </AnimatedGlassView>

          <AnimatedGlassView
            colorScheme={props.colorScheme}
            glassEffectStyle={{ style: props.showScrollToEnd ? "regular" : "none", animate: true }}
            isInteractive
            pointerEvents={props.showScrollToEnd ? "auto" : "none"}
            accessibilityElementsHidden={!props.showScrollToEnd}
            importantForAccessibility={props.showScrollToEnd ? "auto" : "no-hide-descendants"}
            className="h-11 w-11 items-center justify-center rounded-full"
            style={arrowTransformStyle}
          >
            <Animated.View style={arrowContentStyle}>
              <ScrollToEndButton disabled={!props.showScrollToEnd} onPress={props.onScrollToEnd} />
            </Animated.View>
          </AnimatedGlassView>
        </UniwindGlassContainer>
      ) : hasCapsule ? (
        // bottega: Android rendering moved to AndroidFloatingWorkingRow above, so this fallback stays non-Android only.
        <View pointerEvents="box-none" className="flex-row items-center gap-4">
          <Animated.View
            pointerEvents={capsuleInteractive ? "box-none" : "none"}
            className="h-11 items-center justify-center overflow-hidden rounded-full border border-border bg-glass-fallback shadow-md shadow-black/10"
            style={capsuleStyle}
          >
            {capsuleContent}
          </Animated.View>

          <Animated.View
            pointerEvents={props.showScrollToEnd ? "auto" : "none"}
            accessibilityElementsHidden={!props.showScrollToEnd}
            importantForAccessibility={props.showScrollToEnd ? "auto" : "no-hide-descendants"}
            style={[arrowTransformStyle, arrowContentStyle]}
          >
            <ScrollToEndButton
              raised
              disabled={!props.showScrollToEnd}
              onPress={props.onScrollToEnd}
            />
          </Animated.View>
        </View>
      ) : NATIVE_LIQUID_GLASS_SUPPORTED ? (
        <UniwindGlassView
          colorScheme={props.colorScheme}
          glassEffectStyle="regular"
          isInteractive
          className="h-11 w-11 items-center justify-center rounded-full"
        >
          <ScrollToEndButton onPress={props.onScrollToEnd} />
        </UniwindGlassView>
      ) : (
        <ScrollToEndButton raised onPress={props.onScrollToEnd} />
      )}
    </Animated.View>
  );
}

function FloatingStatusLabel(props: {
  readonly status: FloatingWorkingStatus;
  readonly onLayout: (event: LayoutChangeEvent) => void;
}) {
  const gt = useGT();
  if (props.status.kind === "extension") {
    return (
      <StatusLabelRow
        accessibilityLabel={props.status.label}
        accessibilityRole="button"
        onPress={props.status.onPress}
        onLayout={props.onLayout}
        className="gap-1.5"
        animated={false}
      >
        <Text className="shrink font-t3-medium text-xs text-foreground" numberOfLines={1}>
          {props.status.label}
        </Text>
        <SymbolView name="chevron.down" size={10} tintColorClassName="accent-foreground" />
      </StatusLabelRow>
    );
  }
  if (props.status.kind === "child-input") {
    return (
      <StatusLabelRow
        key="child-input"
        accessibilityLabel={props.status.accessibilityLabel}
        accessibilityRole="button"
        className="gap-2"
        onLayout={props.onLayout}
        onPress={props.status.onPress}
      >
        <SymbolView name="text.bubble" size={13} tintColorClassName="accent-foreground" />
        <Text className="shrink font-t3-medium text-xs text-foreground" numberOfLines={1}>
          {props.status.label}
        </Text>
      </StatusLabelRow>
    );
  }
  if (props.status.kind === "connection") {
    return (
      <StatusLabelRow
        key="connection"
        accessibilityLabel={props.status.label}
        accessibilityRole="button"
        className="gap-2"
        onLayout={props.onLayout}
        onPress={props.status.onPress}
      >
        <View className="h-2 w-2 rounded-full bg-red-500" />
        <Text
          className="max-w-[260px] shrink font-t3-medium text-xs text-foreground"
          numberOfLines={1}
        >
          {props.status.label}
        </Text>
      </StatusLabelRow>
    );
  }
  if (props.status.kind === "stop") {
    return (
      <StatusLabelRow
        key="stop"
        accessibilityLabel={props.status.label}
        className="gap-2"
        onLayout={props.onLayout}
      >
        {props.status.unresponsive ? (
          <SymbolView
            name="exclamationmark.triangle"
            size={13}
            tintColorClassName="accent-warning-foreground"
            type="monochrome"
          />
        ) : (
          <AppActivityIndicator size="small" colorClassName="accent-icon-muted" />
        )}
        <Text className="shrink font-t3-medium text-xs text-foreground" numberOfLines={1}>
          {props.status.label}
        </Text>
      </StatusLabelRow>
    );
  }
  if (props.status.kind === "goal") {
    const inlineObjective = props.status.objective.replace(/\s+/gu, " ").trim();
    return (
      <StatusLabelRow
        key="goal"
        accessibilityLabel={props.status.accessibilityLabel}
        accessibilityHint={gt`Shows the goal objective and usage`}
        accessibilityRole="button"
        className="gap-2"
        onLayout={props.onLayout}
        onPress={props.status.onPress}
      >
        <SymbolView
          name="target"
          size={13}
          tintColorClassName="accent-foreground"
          type="monochrome"
        />
        <Text
          className="shrink font-t3-medium text-xs text-foreground tabular-nums"
          numberOfLines={1}
        >
          {props.status.label}
          {props.status.usage !== null ? (
            <Text className="font-t3-medium text-xs text-foreground-muted">
              {` · ${props.status.usage}`}
            </Text>
          ) : null}
          {inlineObjective.length > 0 ? (
            <Text className="font-t3-regular text-xs text-foreground-muted">
              {` · ${inlineObjective}`}
            </Text>
          ) : null}
        </Text>
      </StatusLabelRow>
    );
  }
  return (
    <StatusLabelRow
      key="preparing"
      accessibilityLabel={props.status.label}
      className="gap-1.5"
      onLayout={props.onLayout}
    >
      <SymbolView
        name="arrow.triangle.branch"
        size={13}
        tintColorClassName="accent-foreground"
        type="monochrome"
      />
      <ShimmeringWorkContent
        className="flex-none"
        textClassName="font-t3-medium"
        compact
        icon="arrow.triangle.branch"
        iconSubtleColor="transparent"
        label={props.status.label}
        showIcon={false}
      />
    </StatusLabelRow>
  );
}

function StatusLabelRow(props: {
  readonly animated?: boolean;
  readonly accessibilityLabel?: string;
  readonly accessibilityHint?: string;
  readonly accessibilityRole?: "button";
  readonly className?: string;
  readonly children: ReactNode;
  readonly onLayout: (event: LayoutChangeEvent) => void;
  readonly onPress?: () => void;
}) {
  const reducedMotion = useReducedMotion();
  const rowClassName = `h-11 flex-row items-center px-4 ${props.className ?? ""}`;
  return (
    <Animated.View
      className="absolute max-w-full"
      entering={props.animated === false || reducedMotion ? undefined : LABEL_ENTERING}
      exiting={props.animated === false || reducedMotion ? undefined : LABEL_EXITING}
      onLayout={props.onLayout}
    >
      {props.onPress ? (
        <Pressable
          accessibilityLabel={props.accessibilityLabel}
          accessibilityHint={props.accessibilityHint}
          accessibilityRole={props.accessibilityRole}
          className={`${rowClassName} active:opacity-70`}
          onPress={props.onPress}
        >
          {props.children}
        </Pressable>
      ) : (
        <View accessible accessibilityLabel={props.accessibilityLabel} className={rowClassName}>
          {props.children}
        </View>
      )}
    </Animated.View>
  );
}

// bottega: Android uses AndroidFloatingWorkingRow's circular frosted-glass button, leaving this helper for iOS.
function ScrollToEndButton(props: {
  readonly disabled?: boolean;
  readonly raised?: boolean;
  readonly onPress: () => void;
}) {
  const gt = useGT();
  const label = gt`Scroll to end`;
  return (
    <ControlPill
      accessibilityLabel={label}
      className={
        props.raised
          ? "h-11 w-11 border border-border bg-glass-fallback shadow-md shadow-black/10"
          : "h-11 w-11 bg-transparent"
      }
      disabled={props.disabled}
      icon="chevron.down"
      onPress={props.onPress}
    />
  );
}
