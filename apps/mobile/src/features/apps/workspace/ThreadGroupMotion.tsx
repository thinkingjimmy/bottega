/**
 * [INPUT]: A group member selection, the feed viewport, and the destination's scroll readiness.
 * [OUTPUT]: A route-local horizontal slide for two consecutive thread feeds.
 * [POS]: Coordinates the bottom group capsule with the native thread viewport.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { LegendListRef } from "@legendapp/list/react-native";
import {
  createContext,
  use,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  type ReactNode,
  type RefObject,
} from "react";
import { I18nManager } from "react-native";
import {
  defineAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
  type AnimationObject,
  type ExitAnimationsValues,
  type SharedValue,
} from "react-native-reanimated";
import { runOnUISync, scheduleOnUI } from "react-native-worklets";

import { useReduceMotionEnabled } from "../../../lib/appState";
import type { ThreadContentPresentation } from "../../threads/threadContentPresentation";
import { canRevealGroupFeed, resolveGroupSlide, type GroupSlide } from "./threadGroupCapsule.logic";

type Motion = {
  isPending: (key: string) => boolean;
  reveal: (key: string) => void;
  selection: SharedValue<GroupSlide | null>;
  progress: SharedValue<number>;
  begin: (from: string, to: string, direction: -1 | 1) => void;
};

const GroupMotion = createContext<Motion | null>(null);
const SLIDE = { duration: 340, easing: Easing.bezier(0.25, 0.1, 0.25, 1) };
const LEAD = 0.04;
// If the computer is slow, reveal the loading UI instead of holding the old feed indefinitely.
const MAX_HOLD_MS = 1800;

export function ThreadGroupMotion({ children }: { children: ReactNode }) {
  const target = useRef<string | null>(null);
  const selection = useSharedValue<GroupSlide | null>(null);
  const progress = useSharedValue(1);
  const reduceMotion = useReduceMotionEnabled();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- release a native exit if Back unmounts the route and cancels its progress animation
  useLayoutEffect(() => () => selection.set(null), [selection]);
  const motion = useMemo<Motion>(
    () => ({
      selection,
      progress,
      isPending: (key) => target.current === key,
      reveal(key) {
        target.current = null;
        scheduleOnUI(() => {
          "worklet";
          const current = selection.get();
          if (current?.returning && current.from === key) progress.set(1);
          else if (current?.to === key && progress.get() <= LEAD)
            progress.set(withTiming(1, SLIDE));
        });
      },
      begin(from, to, direction) {
        if (reduceMotion) return;
        target.current = to;
        const request = { from, to, direction: I18nManager.isRTL ? -direction : direction };
        // Navigation can unmount the old feed before an asynchronous UI worklet runs.
        runOnUISync(() => {
          "worklet";
          const next = resolveGroupSlide(selection.get(), progress.get(), request);
          const { returning } = next;
          selection.set(next);
          if (!returning) progress.set(0);
          progress.set(
            withSequence(
              withTiming(returning ? 0 : LEAD, { duration: 240, easing: Easing.out(Easing.cubic) }),
              withDelay(MAX_HOLD_MS, withTiming(1, returning ? { duration: 0 } : SLIDE)),
            ),
          );
        });
      },
    }),
    [selection, progress, reduceMotion],
  );
  return <GroupMotion value={motion}>{children}</GroupMotion>;
}

export function useGroupSwitch() {
  return use(GroupMotion)?.begin;
}

export function useGroupFeedMotion(
  threadKey: string,
  width: number,
  presentation: ThreadContentPresentation["kind"],
  listRef: RefObject<LegendListRef | null>,
  bottomInset: number,
) {
  const motion = use(GroupMotion);
  const selection = motion?.selection;
  const progress = motion?.progress;
  const nativeHeight = useRef(0);
  const reveal = useCallback(() => {
    if (width <= 0 || !motion?.isPending(threadKey)) return;
    const list = listRef.current?.getState();
    if (
      canRevealGroupFeed(
        list?.data.length ? list : null,
        nativeHeight.current,
        bottomInset,
        presentation,
      )
    ) {
      motion.reveal(threadKey);
    }
  }, [motion, listRef, width, presentation, bottomInset, threadKey]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- initial scroll and native row measurement can finish in either order
  useLayoutEffect(reveal, [reveal]);
  const onContentSizeChange = useCallback(
    (_width: number, height: number) => {
      nativeHeight.current = height;
      reveal();
    },
    [reveal],
  );
  const style = useAnimatedStyle(() => {
    const next = selection?.get();
    const fraction = progress?.get() ?? 1;
    let translateX = 0;
    if (next && fraction < 1) {
      // On a reversal the retained native view already shows the destination.
      // Keep both live feeds out of its way until that conversation has landed.
      if (next.to === threadKey || (next.returning && next.from === threadKey)) {
        translateX = next.direction * width * (1 - fraction);
      } else if (next.from === threadKey) {
        translateX = -next.direction * width * fraction;
      }
    }
    return { transform: [{ translateX }] };
  });
  const exiting = useMemo(
    () => (values: ExitAnimationsValues) => {
      "worklet";
      const next = selection?.get();
      if (next?.from !== threadKey || !progress || progress.get() >= 1) {
        return { initialValues: {}, animations: {} };
      }
      // Keep only the departing native view, never a second live thread or editor.
      // Both edges follow the same progress even if the next list needs to measure.
      const distance = -next.direction * values.currentWidth;
      const offset = distance * progress.get();
      const translateX = defineAnimation<AnimationObject<number>>(offset, () => ({
        current: offset,
        onStart() {},
        onFrame(animation: AnimationObject<number>) {
          const fraction = progress.get();
          animation.current = distance * fraction;
          return fraction >= 1 || selection?.get()?.from !== threadKey;
        },
      }));
      return {
        initialValues: { transform: [{ translateX: offset }] },
        animations: { transform: [{ translateX: translateX as unknown as number }] },
      };
    },
    [threadKey, selection, progress],
  );
  return { viewport: { style, exiting }, onContentSizeChange };
}
