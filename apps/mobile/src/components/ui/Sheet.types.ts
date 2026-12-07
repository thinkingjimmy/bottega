import type { ReactNode } from "react";

export interface SheetProps {
  readonly title: string;
  readonly children: ReactNode;
  readonly onClose: () => void;
  /** Starts the Android dismissal animation when set to false. */
  readonly androidOpen?: boolean;
  /** Blocks the close button and the swipe, such as while a submit is in flight. */
  readonly dismissDisabled?: boolean;
  // bottega: Opt-in header chrome for Android sheets that mirror iOS centered-title + trailing-close sheets.
  readonly headerStyle?: "default" | "centered-close";
}
