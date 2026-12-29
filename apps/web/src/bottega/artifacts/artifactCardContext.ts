/**
 * [INPUT]: Host Multi-column card overlay insets, focus/hover state, and server-control/guest-hover callbacks for embedded Open Artifact cards.
 * [OUTPUT]: MultiColumnArtifactHeaderInsets, MultiColumnArtifactCardContextValue, and MultiColumnArtifactCardContext.
 * [POS]: Connects MultiColumnCardDeck's merged Open Artifact header overlay to PreviewView without unmounting the preview surface.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { SpaceArtifactToolbarHeaderStage } from "@t3tools/contracts/bottega";
import { createContext } from "react";

export interface MultiColumnArtifactHeaderInsets {
  readonly insetLeft: number;
  readonly insetRight: number;
  readonly toolbarHeight: number;
}

export interface MultiColumnArtifactCardContextValue {
  readonly insets: MultiColumnArtifactHeaderInsets;
  readonly headerStage?: SpaceArtifactToolbarHeaderStage | undefined;
  readonly focused?: boolean | undefined;
  readonly headerHovered?: boolean | undefined;
  readonly hostHoverOnly?: boolean | undefined;
  readonly onServerControlChange?: ((tabId: string, controlled: boolean) => void) | undefined;
  readonly onGuestHeaderHoverChange?: ((hovered: boolean) => void) | undefined;
}

export const MultiColumnArtifactCardContext =
  createContext<MultiColumnArtifactCardContextValue | null>(null);
