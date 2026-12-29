/**
 * [INPUT]: Host Multi-column card overlay insets, close callback, and guest header hover callback for embedded Base cards.
 * [OUTPUT]: MultiColumnBaseCardContext, MultiColumnBaseCardCloseContext, and MultiColumnBaseCardHeaderHoverContext connecting MultiColumnCardDeck to AppPage.
 * [POS]: Connects MultiColumnCardDeck's merged Base header overlay to AppPage without remounting the Base iframe.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { BaseHeaderInsets } from "@t3tools/contracts/bottega";
import { createContext } from "react";

export const MultiColumnBaseCardContext = createContext<BaseHeaderInsets | null>(null);
export const MultiColumnBaseCardCloseContext = createContext<(() => void) | null>(null);
export const MultiColumnBaseCardHeaderHoverContext = createContext<
  ((hovered: boolean) => void) | null
>(null);
