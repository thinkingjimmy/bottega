import type { ReactNode } from "react";

export interface SheetProps {
  readonly title: string;
  readonly children: ReactNode;
  readonly onClose: () => void;
  /** Starts the Android dismissal animation when set to false. */
  readonly androidOpen?: boolean;
  // bottega: Allow iOS and Android callers to dismiss natively before opening another sheet or route.
  readonly open?: boolean;
  // bottega: Allow grouped sheets to pick a tuned initial detent height.
  readonly initialDetent?: number;
  /** Blocks the close button and the swipe, such as while a submit is in flight. */
  readonly dismissDisabled?: boolean;
  // bottega: Opt-in header chrome for Android sheets that mirror iOS centered-title + trailing-close sheets.
  readonly headerStyle?: "default" | "centered-close";
  // bottega: Opt-in iOS Inset Grouped canvas tone so elevated white cards sit on a subtle grouped sheet background across iOS and Android.
  readonly surfaceTone?: "default" | "grouped";
}
