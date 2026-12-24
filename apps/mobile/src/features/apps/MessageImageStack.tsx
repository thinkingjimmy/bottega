/**
 * [INPUT]: Ordered message images, the disclosure state and the thread feed anchor.
 * [OUTPUT]: A touchable stack, its preview dimensions and its scroll anchor.
 * [POS]: Presents multi-image messages in the native thread feed.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { LegendListRef } from "@legendapp/list/react-native";
import { MESSAGE_IMAGE_STACK as imageStack } from "@t3tools/contracts/bottega";
import { useGT } from "gt-react-native";
import {
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Pressable, View } from "react-native";
import Animated, {
  Easing,
  ReduceMotion,
  runOnJS,
  runOnUI,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { AppText as Text } from "../../components/ui/AppText";
import { useReduceMotionEnabled } from "../../lib/appState";
import { USER_MESSAGE_BUBBLE } from "../../lib/designTokens";

type Size = { width: number; height: number };
const easing = Easing.bezier(...imageStack.easing);
const fade = { easing: Easing.bezier(0.25, 0.1, 0.25, 1), reduceMotion: ReduceMotion.Never };
const depth = imageStack.layers.length;
const maxHeight = 216;
const ImageStackWidth = createContext<number | null>(null);

// The stack animates its own height. Translating the entire feed row would overshoot the cover.
export function anchorImageStack(list: LegendListRef | null, rowId: string, anchorKey: string) {
  if (!rowId.startsWith("images:")) return false;
  list?.cancelScroll();
  list?.anchorVisibleContent({ key: anchorKey });
  return true;
}

export function useStackImageSize(size: Size | null) {
  const maxWidth = useContext(ImageStackWidth);
  if (maxWidth === null) return null;
  // A panorama or a long screenshot still needs a usable touch target.
  const ratio = size && size.height > 0 && size.width > 0 ? size.width / size.height : 1.3;
  const aspectRatio = Math.max(1 / 3, Math.min(256 / 72, ratio));
  const width = Math.min(maxWidth, 256, maxHeight * aspectRatio);
  return { width, height: width / aspectRatio };
}

const border = (
  <View pointerEvents="none" className="absolute inset-0 rounded-lg border border-border" />
);

// Only the row and the clipping frame change size. The photo always keeps its natural layout.
function StackRow({
  children,
  index,
  canPreview,
  cover,
  progress,
  gap,
  inset,
}: {
  children: ReactNode;
  index: number;
  canPreview: boolean;
  cover: Size;
  progress: SharedValue<number>;
  gap: number;
  inset: number;
}) {
  const layer = imageStack.layers[index];
  const size = useSharedValue<Size>({ width: 0, height: 0 });
  const measured = useRef<Size | null>(null);
  const row = useAnimatedStyle(() => ({
    height: (size.get().height + (layer ? gap : 0)) * progress.get(),
  }));
  const frame = useAnimatedStyle(() => {
    if (!layer) return {};
    const { width, height } = size.get();
    const folded = 1 - progress.get();
    return {
      maxWidth: width - folded * Math.max(0, width - cover.width * layer.width),
      maxHeight: height - folded * Math.max(0, height - cover.height * layer.height),
      transform: [
        { translateX: folded * (layer.offset - inset) },
        { translateY: (gap - folded * (gap + cover.height)) / 2 },
        { rotate: `${folded * layer.angle}deg` },
      ],
    };
  });
  return (
    <Animated.View
      pointerEvents={canPreview ? "auto" : "none"}
      accessibilityElementsHidden={!canPreview}
      importantForAccessibility={canPreview ? "auto" : "no-hide-descendants"}
      className={layer ? "items-end justify-center" : "items-end overflow-hidden"}
      style={[row, { zIndex: depth - index }]}
    >
      <Animated.View
        className={
          layer
            ? "shrink-0 items-end justify-center overflow-hidden rounded-lg bg-subtle-strong"
            : "shrink-0 items-end"
        }
        style={[frame, { transformOrigin: "right center" }]}
      >
        <View
          className="shrink-0 items-end"
          style={layer ? undefined : { paddingTop: gap, gap }}
          onLayout={({
            nativeEvent: {
              layout: { width, height },
            },
          }) => {
            // Changes to the clipping frame also move this view without resizing the photo.
            if (measured.current?.width === width && measured.current.height === height) return;
            measured.current = { width, height };
            size.set(measured.current);
          }}
        >
          {children}
        </View>
        {layer && border}
      </Animated.View>
    </Animated.View>
  );
}

export function MessageImageStack({
  images,
  expanded,
  onToggle,
  bubbleWidth,
}: {
  images: readonly { content: ReactNode }[];
  expanded: boolean;
  onToggle: () => void;
  bubbleWidth: number;
}) {
  const gt = useGT();
  const count = images.length;
  const reduceMotion = useReduceMotionEnabled();
  const [disclosureWidth, setDisclosureWidth] = useState(0);
  const maxWidth = Math.max(1, bubbleWidth / USER_MESSAGE_BUBBLE.widthRatio - disclosureWidth);
  const [cover, setCover] = useState<Size>({ width: 0, height: 0 });
  const [moving, setMoving] = useState(false);
  const canPreview = expanded && !moving;
  const { gap, fadeOutMs: fadeOut, fadeInMs: fadeIn } = imageStack;
  const inset = count === 2 ? imageStack.pairInset : imageStack.groupInset;
  const duration = expanded ? imageStack.expandMs : imageStack.collapseMs;
  const progress = useSharedValue(expanded ? 1 : 0);
  const previous = useRef(expanded);
  // Negative shows Expand, positive shows Collapse. Neither label moves with the photos.
  const labelOpacity = useSharedValue(expanded ? 1 : -1);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- One UI-thread timeline drives the photos and the feed height, including reversals.
  useLayoutEffect(() => {
    const target = expanded ? 1 : 0;
    const label = expanded ? 1 : -1;
    const changed = previous.current !== expanded;
    previous.current = expanded;
    if (!changed && !reduceMotion) return;
    runOnUI(() => {
      "worklet";
      if (!changed) {
        // The system switched to reduced motion during a transition.
        progress.set(target);
        labelOpacity.set(label);
        runOnJS(setMoving)(false);
        return;
      }
      const reveal = (finished?: boolean) => {
        if (!finished) return;
        labelOpacity.set(withTiming(label, { ...fade, duration: fadeIn }));
        runOnJS(setMoving)(false);
      };
      labelOpacity.set(
        withTiming(0, { ...fade, duration: fadeOut }, reduceMotion ? reveal : undefined),
      );
      if (reduceMotion) {
        progress.set(target);
        return;
      }
      // Match CSS reversals by timing only the distance left to travel.
      const remaining = Math.abs(target - progress.get());
      progress.set(
        withTiming(target, { duration: Math.max(fadeOut, duration * remaining), easing }, reveal),
      );
    })();
  }, [expanded, previous, reduceMotion, progress, labelOpacity, fadeOut, fadeIn, duration]);

  const coverStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: (progress.get() - 1) * inset }],
  }));

  const toggle = () => {
    setMoving(true);
    onToggle();
  };

  // Overlap both labels so a change of text never changes the available image width.
  const expandStyle = useAnimatedStyle(() => ({ opacity: Math.max(0, -labelOpacity.get()) }));
  const collapseStyle = useAnimatedStyle(() => ({ opacity: Math.max(0, labelOpacity.get()) }));
  const label = (open: boolean, text: string) => (
    <Animated.View
      pointerEvents="none"
      style={[
        open ? collapseStyle : expandStyle,
        {
          transform: [{ translateY: open ? "-50%" : "50%" }, { translateX: open ? inset : 0 }],
        },
      ]}
    >
      <View className="rounded-full bg-subtle px-3 py-1">
        <Text className="font-t3-medium text-xs text-foreground-muted">{text}</Text>
      </View>
    </Animated.View>
  );

  const rowProps = { canPreview, cover, progress, gap, inset };
  return (
    <ImageStackWidth value={maxWidth}>
      <View className="w-full items-end overflow-hidden">
        <View className="z-10 w-full flex-row items-center justify-end">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={expanded ? gt`Collapse images` : gt`Expand images (${{ count }})`}
            accessibilityState={{ expanded }}
            className="min-h-11 min-w-11 items-end justify-center active:opacity-70"
            style={{ paddingRight: inset + 10 }}
            onLayout={(event) => setDisclosureWidth(event.nativeEvent.layout.width)}
            onPress={toggle}
          >
            {label(false, gt`Expand ${{ count }}`)}
            {label(true, gt`Collapse`)}
          </Pressable>
          <Animated.View
            className="items-end overflow-hidden rounded-lg bg-subtle-strong"
            pointerEvents={canPreview ? "auto" : "none"}
            accessibilityElementsHidden={!canPreview}
            importantForAccessibility={canPreview ? "auto" : "no-hide-descendants"}
            style={coverStyle}
            onLayout={({ nativeEvent: { layout } }) =>
              setCover({ width: layout.width, height: layout.height })
            }
          >
            {images[0]?.content}
            {border}
          </Animated.View>
          {!expanded && (
            <Pressable
              accessible={false}
              className="absolute inset-y-0 right-0"
              style={{ width: cover.width + inset }}
              onPress={toggle}
            />
          )}
        </View>
        {images.slice(1, depth).map((image, index) => (
          // oxlint-disable-next-line react/no-array-index-key -- delivery re-ids images, but their position is stable
          <StackRow key={index} index={index + 1} {...rowProps}>
            {image.content}
          </StackRow>
        ))}
        {(expanded || moving) && count > depth && (
          <StackRow index={depth} {...rowProps}>
            {images.slice(depth).map((image, index) => (
              // oxlint-disable-next-line react/no-array-index-key -- the attachment position survives delivery
              <View key={index} className="items-end justify-center" style={{ height: maxHeight }}>
                <View className="overflow-hidden rounded-lg bg-subtle-strong">
                  {image.content}
                  {border}
                </View>
              </View>
            ))}
          </StackRow>
        )}
      </View>
    </ImageStackWidth>
  );
}
