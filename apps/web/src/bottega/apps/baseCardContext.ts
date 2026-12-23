/**
 * [INPUT]: Host Multi-column card overlay insets for embedded Base cards.
 * [OUTPUT]: MultiColumnBaseCardContext sharing active Base header insets from MultiColumnCardFrame to AppPage.
 * [POS]: Connects MultiColumnCardDeck's merged Base header overlay to AppPage without remounting the Base iframe.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { BaseHeaderInsets } from "@t3tools/contracts/bottega";
import { createContext } from "react";

export const MultiColumnBaseCardContext = createContext<BaseHeaderInsets | null>(null);
