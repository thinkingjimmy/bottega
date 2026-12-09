/**
 * [INPUT]: Floating thread control state, backdrop handle, and content on non-Android platforms.
 * [OUTPUT]: Shared height/gap constants, platform offset helper, prop contract, and no-op stub so iOS keeps Liquid Glass untouched.
 * [POS]: Pairs with AndroidFloatingWorkingControl.android.tsx for Android Liquid Glass floating thread controls.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ReactNode } from "react";

import type { AndroidGlassBackdropHandle } from "./AndroidLiquidGlass";

export const ANDROID_FLOATING_CONTROL_HEIGHT = 44;

export function resolveFloatingControlMetrics(ios: {
  readonly height: number;
  readonly gap: number;
  readonly composerInset: number;
}) {
  const overlayOffset = ios.height + ios.gap - ios.composerInset;
  return {
    overlayOffset,
    coverage: overlayOffset + ios.gap,
  };
}

export interface AndroidFloatingWorkingRowProps {
  readonly colorScheme: "light" | "dark";
  readonly backdrop: AndroidGlassBackdropHandle | null;
  readonly hasCapsule: boolean;
  readonly capsuleInteractive: boolean;
  readonly capsuleContent: ReactNode;
  readonly showScrollToEnd: boolean;
  readonly scrollLabel: string;
  readonly onScrollToEnd: () => void;
}

export function AndroidFloatingWorkingRow(_props: AndroidFloatingWorkingRowProps) {
  return null;
}
