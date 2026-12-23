import type { ReactNode } from "react";

import type { AppBarConfirm } from "./AppBar.types";

/** A page pushed over a sheet's content, with its own title and a back button. */
export interface SheetPage {
  readonly title: string;
  readonly children: ReactNode;
  readonly onBack: () => void;
}

export interface SheetProps {
  readonly title: string;
  readonly children: ReactNode;
  /** Runs once the sheet has finished leaving. iOS drops a sheet presented any sooner. */
  readonly onClose: () => void;
  // bottega: Step back within a centered sheet without dismissing it.
  readonly onBack?: (() => void) | undefined;
  /** Starts the Android dismissal animation when set to false. */
  readonly androidOpen?: boolean;
  // bottega: Allow iOS and Android callers to dismiss natively before opening another sheet or route.
  /** Set to false to close it from code; unmounting it instead skips the wait for `onClose`. */
  readonly open?: boolean;
  /** Runs once the sheet is on screen. */
  readonly onShown?: (() => void) | undefined;
  // bottega: Allow grouped sheets to pick a tuned initial detent height.
  readonly initialDetent?: number;
  /** Blocks the close button and the swipe, such as while a submit is in flight. */
  readonly dismissDisabled?: boolean;
  // bottega: Opt-in header chrome for Android sheets that mirror iOS centered-title + trailing-close sheets.
  readonly headerStyle?: "default" | "centered-close";
  // bottega: Opt-in iOS Inset Grouped canvas tone so elevated white cards sit on a subtle grouped sheet background across iOS and Android.
  readonly surfaceTone?: "default" | "grouped";
  /** The trailing action of a form, such as Save. The close button then leads and cancels. */
  readonly confirm?: AppBarConfirm;
  /** Opens at full height, for a long form. */
  readonly fullHeight?: boolean;
  readonly page?: SheetPage | undefined;
}
