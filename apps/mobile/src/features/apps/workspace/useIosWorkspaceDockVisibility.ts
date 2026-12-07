/**
 * [INPUT]: Active detail routes, presented overlay routes, phone layout, and root native appearance events.
 * [OUTPUT]: Helper to locate the covering route and hook reporting whether the workspace dock is hidden.
 * [POS]: Coordinates the floating iOS dock with the workspace card stack and full-screen modals.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useState } from "react";

export type WorkspaceRootVisibilityChange = (
  visible: boolean,
  phase: "transitionStart" | "transitionEnd",
) => void;

export function iosWorkspaceDockCoverKey(
  detail: readonly { readonly key: string }[],
  overlays: readonly { readonly key: string }[],
  descriptors: Readonly<
    Record<string, { readonly options?: { readonly presentation?: string } } | undefined>
  >,
): string | undefined {
  for (let index = overlays.length - 1; index >= 0; index -= 1) {
    const route = overlays[index]!;
    if (descriptors[route.key]?.options?.presentation === "fullScreenModal") {
      return route.key;
    }
  }
  return detail.at(-1)?.key;
}

export function useIosWorkspaceDockVisibility(
  coveringKey: string | undefined,
  compactPhone: boolean,
) {
  const hasCover = coveringKey !== undefined;
  const [rootVisible, setRootVisible] = useState(!hasCover);
  const [previousCoveringKey, setPreviousCoveringKey] = useState(coveringKey);
  // A push or full-screen modal must hide the controls in the router commit, before UIKit sends appearance events.
  if (previousCoveringKey !== coveringKey) {
    setPreviousCoveringKey(coveringKey);
    if (hasCover) setRootVisible(false);
  }
  const onRootVisibilityChange: WorkspaceRootVisibilityChange = (visible, phase) => {
    if (!compactPhone || phase === "transitionEnd" || (!visible && hasCover)) {
      setRootVisible(visible);
    }
  };
  // The router can pop or dismiss before UIKit (Back/Close button) or after it (edge swipe).
  const hidden = compactPhone ? hasCover || !rootVisible : hasCover && !rootVisible;
  return { hidden, onRootVisibilityChange };
}
