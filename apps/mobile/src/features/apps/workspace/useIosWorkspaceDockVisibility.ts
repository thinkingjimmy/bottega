/**
 * [INPUT]: The top detail route, phone layout, and active card's native appearance events.
 * [OUTPUT]: Whether the workspace dock is hidden during navigation.
 * [POS]: Coordinates the floating iOS dock with the workspace card stack.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useState } from "react";

export type WorkspaceRootVisibilityChange = (
  visible: boolean,
  phase: "transitionStart" | "transitionEnd",
) => void;

export function useIosWorkspaceDockVisibility(
  detailKey: string | undefined,
  compactPhone: boolean,
) {
  const hasDetail = detailKey !== undefined;
  const [rootVisible, setRootVisible] = useState(!hasDetail);
  const [previousDetailKey, setPreviousDetailKey] = useState(detailKey);
  // A push must hide the controls in the router commit, before UIKit sends appearance events.
  if (previousDetailKey !== detailKey) {
    setPreviousDetailKey(detailKey);
    if (hasDetail) setRootVisible(false);
  }
  const onRootVisibilityChange: WorkspaceRootVisibilityChange = (visible, phase) => {
    if (!compactPhone || phase === "transitionEnd" || (!visible && hasDetail)) {
      setRootVisible(visible);
    }
  };
  // The router can pop before UIKit (Back button) or after it (edge swipe).
  const hidden = compactPhone ? hasDetail || !rootVisible : hasDetail && !rootVisible;
  return { hidden, onRootVisibilityChange };
}
