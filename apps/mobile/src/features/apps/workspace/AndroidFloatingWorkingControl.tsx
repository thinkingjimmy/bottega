/**
 * [INPUT]: Floating thread control state, blur target ref, and content on non-Android platforms.
 * [OUTPUT]: Shared height constant, prop contract, and no-op stub so iOS keeps Liquid Glass untouched.
 * [POS]: Pairs with AndroidFloatingWorkingControl.android.tsx for Android frosted-glass floating thread controls.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ReactNode } from "react";

import type { AndroidBlurTargetRef } from "./AndroidFrostedGlassCapsule";

export const ANDROID_FLOATING_CONTROL_HEIGHT = 44;

export interface AndroidFloatingWorkingRowProps {
  readonly colorScheme: "light" | "dark";
  readonly blurTarget: AndroidBlurTargetRef | null;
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
