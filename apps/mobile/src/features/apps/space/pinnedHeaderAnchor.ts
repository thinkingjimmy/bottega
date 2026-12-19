/**
 * [INPUT]: Native View refs from the real iOS Threads header brand (`ThreadWorkspaceBrand`) and active column window bounds.
 * [OUTPUT]: Window-coordinate measurements of the real UIKit navigation bar brand so the Pinned second-floor curtain starts and lands on the exact same pixels.
 * [POS]: Bridges the real UIKit Threads header and `useIosThreadsPinnedPull` without adding props to inherited navigation chrome.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ComponentRef } from "react";
import type { View } from "react-native";

import type { IosPinnedHeaderAnchor } from "./pinnedFloor.logic";

type NativeViewNode = ComponentRef<typeof View>;

const registeredBrandNodes = new Set<NativeViewNode>();

export function registerIosThreadsHeaderBrand(node: NativeViewNode | null): () => void {
  if (!node) return () => undefined;
  registeredBrandNodes.add(node);
  return () => {
    registeredBrandNodes.delete(node);
  };
}

export function measureIosThreadsHeaderBrand(options: {
  readonly boundsLeft: number;
  readonly surfaceWidth: number;
  readonly onMeasured: (anchor: IosPinnedHeaderAnchor) => void;
}): void {
  const nodes = Array.from(registeredBrandNodes);
  if (nodes.length === 0) return;
  const maxRight = options.boundsLeft + Math.max(options.surfaceWidth, 200);
  let resolved = false;
  for (const node of nodes) {
    if (typeof node.measureInWindow !== "function") continue;
    node.measureInWindow((x, y, width, height) => {
      if (resolved) return;
      if (
        !Number.isFinite(x) ||
        !Number.isFinite(y) ||
        !Number.isFinite(width) ||
        !Number.isFinite(height) ||
        width <= 0 ||
        height <= 0
      ) {
        return;
      }
      // Reject off-screen retained tabs or parked headers below the top navigation bar.
      if (y < 0 || y > 200) return;
      if (x < options.boundsLeft - 1 || x >= maxRight) return;
      resolved = true;
      options.onMeasured({ x, y, width, height });
    });
  }
}
