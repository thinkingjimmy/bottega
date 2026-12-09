/**
 * [INPUT]: InspectorCloseContext and BottomSheetContext.
 * [OUTPUT]: Hooks for inline third-column detection and close-handler routing.
 * [POS]: Keeps Bottega's inline inspector host detection outside inherited browser files.
 * [PROTOCOL]: Update this header when making changes.
 */

import { use } from "react";

import { BottomSheetContext } from "../../../components/ui/BottomSheetContext";
import { InspectorCloseContext } from "../../layout/inspector-bar-store";
import { resolveInlineInspectorClose } from "./inspectorChrome.logic";

export function useIsInlineInspector(): boolean {
  const closeInspector = use(InspectorCloseContext);
  const inSheet = use(BottomSheetContext);
  return closeInspector !== null && !inSheet;
}

export function useInlineInspectorClose(fallbackClose: () => void): () => void {
  const closeInspector = use(InspectorCloseContext);
  const inSheet = use(BottomSheetContext);
  return resolveInlineInspectorClose({ closeInspector, inSheet, fallbackClose });
}
