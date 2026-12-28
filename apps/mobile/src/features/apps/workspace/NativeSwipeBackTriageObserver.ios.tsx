/**
 * [INPUT]: Swipe-back triage action flags, localized labels, appearance mode, and commit callback.
 * [OUTPUT]: Zero-size native UIKit observer view that shows bottom-trailing Liquid Glass pills during interactive pop.
 * [POS]: Connects ThreadSwipeBackTriage to BottegaSwipeBackTriageObserverView in T3NativeControls on iOS.
 * [PROTOCOL]: Update this header when making changes.
 */

import { requireNativeView, requireOptionalNativeModule } from "expo";
import type { NativeSyntheticEvent, ViewProps } from "react-native";

import type {
  NativeSwipeBackTriageCommitEvent,
  NativeSwipeBackTriageObserverProps,
} from "./NativeSwipeBackTriageObserver";

interface NativeObserverViewProps extends ViewProps {
  readonly enabled: boolean;
  readonly snoozeEnabled: boolean;
  readonly snoozeLabel: string;
  readonly snoozeArmedLabel: string;
  readonly primaryEnabled: boolean;
  readonly primaryLabel: string;
  readonly primaryArmedLabel: string;
  readonly primarySymbol: string;
  readonly primaryTone: "settle" | "unsettle" | "unsnooze";
  readonly appearance: "light" | "dark";
  readonly onCommit?: (event: NativeSyntheticEvent<NativeSwipeBackTriageCommitEvent>) => void;
}

function resolveObserver() {
  try {
    const module = requireOptionalNativeModule<{
      readonly ViewPrototypes?: { readonly T3NativeControls_SwipeBackTriageObserver?: unknown };
    }>("T3NativeControls");
    if (!module?.ViewPrototypes?.T3NativeControls_SwipeBackTriageObserver) return null;
    return requireNativeView<NativeObserverViewProps>(
      "T3NativeControls",
      "SwipeBackTriageObserver",
    );
  } catch {
    return null;
  }
}

const Observer = resolveObserver();

export function NativeSwipeBackTriageObserver(props: NativeSwipeBackTriageObserverProps) {
  return Observer ? (
    <Observer
      collapsable={false}
      pointerEvents="none"
      enabled={props.enabled}
      snoozeEnabled={props.snoozeEnabled}
      snoozeLabel={props.snoozeLabel}
      snoozeArmedLabel={props.snoozeArmedLabel}
      primaryEnabled={props.primaryEnabled}
      primaryLabel={props.primaryLabel}
      primaryArmedLabel={props.primaryArmedLabel}
      primarySymbol={props.primarySymbol}
      primaryTone={props.primaryTone}
      appearance={props.appearance}
      onCommit={props.onCommit ? (event) => props.onCommit?.(event.nativeEvent) : undefined}
      style={{ position: "absolute", width: 0, height: 0 }}
    />
  ) : null;
}
