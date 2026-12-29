/**
 * [INPUT]: Draft screen dimensions, keyboard/composer animation shared values, estimated overlay height, settle window, and thread reset key.
 * [OUTPUT]: Shared draft hero visibility flag, UI-thread animated bottom style, and height-change callbacks that settle composer and compact-fallback measurements atomically.
 * [POS]: Owns new-thread draft hero viewport state, settlement scheduling, and animated inset calculation outside inherited ThreadDetailScreen.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useEffect, useRef, useState } from "react";
import type { ViewStyle } from "react-native";
import { useAnimatedStyle, type SharedValue } from "react-native-reanimated";

import { useStableCallback } from "../../../lib/useStableCallback";
import { resolveDraftHeroBottomInset, resolveDraftHeroViewport } from "./draftHeroViewport.logic";

export interface UseDraftHeroViewportOptions {
  readonly enabled: boolean;
  readonly screenAreaHeight: number;
  readonly navigationHeaderHeight: number;
  readonly keyboardHeight: number;
  readonly keyboardStickyEnabled: boolean;
  readonly composerKeyboardOffset: number;
  readonly controlBottomInset: number;
  readonly estimatedOverlayHeight: number;
  readonly liveComposerHeight: SharedValue<number>;
  readonly keyboardTranslation: SharedValue<number>;
  readonly keyboardProgress: SharedValue<number>;
  readonly settleMs: number;
  readonly resetKey: string;
}

interface SettledDraftLayout {
  readonly composerHeight: number | null;
  readonly inlineFallbackHeight: number;
}

export function useDraftHeroViewport(options: UseDraftHeroViewportOptions) {
  const {
    enabled,
    screenAreaHeight,
    navigationHeaderHeight,
    keyboardHeight,
    keyboardStickyEnabled,
    composerKeyboardOffset,
    controlBottomInset,
    estimatedOverlayHeight,
    liveComposerHeight,
    keyboardTranslation,
    keyboardProgress,
    settleMs,
    resetKey,
  } = options;

  const [settledLayout, setSettledLayout] = useState<SettledDraftLayout>({
    composerHeight: null,
    inlineFallbackHeight: 0,
  });
  const pendingComposerHeightRef = useRef<number | null>(null);
  const pendingFallbackHeightRef = useRef(0);
  const settleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeScopeRef = useRef(resetKey);

  const scheduleCommit = useStableCallback(() => {
    const scheduledScope = activeScopeRef.current;
    if (settleTimerRef.current !== null) clearTimeout(settleTimerRef.current);
    settleTimerRef.current = setTimeout(() => {
      settleTimerRef.current = null;
      if (activeScopeRef.current !== scheduledScope) return;
      const nextComposerHeight =
        pendingComposerHeightRef.current ??
        (liveComposerHeight.value > 0 ? liveComposerHeight.value : null);
      const nextFallbackHeight = pendingFallbackHeightRef.current;
      setSettledLayout((current) =>
        current.composerHeight === nextComposerHeight &&
        current.inlineFallbackHeight === nextFallbackHeight
          ? current
          : {
              composerHeight: nextComposerHeight,
              inlineFallbackHeight: nextFallbackHeight,
            },
      );
    }, settleMs);
  });

  const onComposerHeightChange = useStableCallback((height: number) => {
    if (!enabled) return;
    pendingComposerHeightRef.current = height;
    setSettledLayout((current) =>
      current.composerHeight === null
        ? {
            composerHeight: height,
            inlineFallbackHeight: pendingFallbackHeightRef.current,
          }
        : current,
    );
    scheduleCommit();
  });

  const onFallbackHeightChange = useStableCallback((height: number) => {
    if (!enabled) return;
    const normalized = Math.max(0, height);
    if (pendingFallbackHeightRef.current === normalized) return;
    pendingFallbackHeightRef.current = normalized;
    scheduleCommit();
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- binds the settle timer to the active draft thread and clears it on thread switch, exit, or unmount
  useEffect(() => {
    activeScopeRef.current = resetKey;
    if (!enabled) {
      if (settleTimerRef.current !== null) {
        clearTimeout(settleTimerRef.current);
        settleTimerRef.current = null;
      }
      return;
    }
    return () => {
      if (settleTimerRef.current !== null) {
        clearTimeout(settleTimerRef.current);
        settleTimerRef.current = null;
      }
    };
  }, [enabled, resetKey]);

  const viewport = enabled
    ? resolveDraftHeroViewport({
        screenAreaHeight,
        navigationHeaderHeight,
        keyboardHeight,
        keyboardStickyEnabled,
        composerKeyboardOffset,
        controlBottomInset,
        composerHeight: settledLayout.composerHeight ?? estimatedOverlayHeight,
        inlineFallbackHeight: settledLayout.inlineFallbackHeight,
      })
    : null;

  const bottomStyle = useAnimatedStyle<ViewStyle>(() => {
    if (!enabled) return {};
    const keyboardLift = keyboardStickyEnabled
      ? Math.max(0, -(keyboardTranslation.value + keyboardProgress.value * composerKeyboardOffset))
      : 0;
    const composer =
      liveComposerHeight.value > 0 ? liveComposerHeight.value : estimatedOverlayHeight;
    return {
      bottom: resolveDraftHeroBottomInset({
        keyboardLift,
        controlBottomInset,
        composerHeight: composer,
      }),
    };
  });

  return {
    showsHero: viewport?.showsHero ?? false,
    bottomStyle,
    onComposerHeightChange,
    onFallbackHeightChange,
  };
}
