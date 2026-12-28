/**
 * [INPUT]: Thread screen outlet children.
 * [OUTPUT]: Pass-through wrapper on iOS where UIKit's native interactive pop owns swipe-back.
 * [POS]: Non-Android companion for AndroidThreadSwipeBackTriageHost.android.tsx.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ReactNode } from "react";

export function AndroidThreadSwipeBackTriageHost(props: { readonly children: ReactNode }) {
  return props.children;
}
