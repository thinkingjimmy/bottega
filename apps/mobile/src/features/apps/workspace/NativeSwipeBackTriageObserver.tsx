/**
 * [INPUT]: Swipe-back triage action flags, localized labels, appearance mode, and commit callback.
 * [OUTPUT]: No-op fallback on non-iOS platforms where Android hosts its own pan gesture overlay.
 * [POS]: Platform companion for NativeSwipeBackTriageObserver.ios.tsx.
 * [PROTOCOL]: Update this header when making changes.
 */

export interface NativeSwipeBackTriageCommitEvent {
  readonly action: "snooze" | "primary";
  readonly popped: boolean;
}

export interface NativeSwipeBackTriageObserverProps {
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
  readonly onCommit?: (event: NativeSwipeBackTriageCommitEvent) => void;
}

export function NativeSwipeBackTriageObserver(_props: NativeSwipeBackTriageObserverProps) {
  return null;
}
