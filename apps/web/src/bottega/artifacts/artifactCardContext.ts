/**
 * [INPUT]: Host Multi-column card overlay insets, server-control reporter, and close callback for embedded Open Artifact cards.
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
  readonly onServerControlChange?: ((tabId: string, controlled: boolean) => void) | undefined;
  readonly onCloseCard?: (() => void) | undefined;
}

export const MultiColumnArtifactCardContext =
  createContext<MultiColumnArtifactCardContextValue | null>(null);
