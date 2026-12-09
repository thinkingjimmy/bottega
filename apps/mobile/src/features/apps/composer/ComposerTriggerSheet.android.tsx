/**
 * [INPUT]: Sheet title, search query/placeholder/clear-label/change handler, close callback, and sheet body renderer.
 * [OUTPUT]: Android native grouped Sheet (50% -> 90% detent) with a top pill search bar visible at half detent and above the soft keyboard.
 * [POS]: Hosts the expanded `@`, `/`, and `$` directory on Android by reusing the shared `Sheet` chrome.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useRef, type ReactNode } from "react";
import { View, type TextInputInstance } from "react-native";

import { READABLE_WIDTH_STYLE } from "../../../components/ui/listMetrics";
import { SearchField } from "../../../components/ui/SearchField";
import { Sheet } from "../../../components/ui/Sheet";
import { useIosAgentSheetSurface } from "../workspace/iosAgentSheetTheme";

export interface ComposerTriggerSheetProps {
  readonly title: string;
  readonly searchQuery: string;
  readonly searchPlaceholder: string;
  readonly clearSearchAccessibilityLabel: string;
  readonly onChangeSearchQuery: (query: string) => void;
  readonly onClose: () => void;
  readonly renderContent: (options: { readonly bottomContentInset: number }) => ReactNode;
}

export function ComposerTriggerSheet(props: ComposerTriggerSheetProps) {
  const surface = useIosAgentSheetSurface();
  const searchInputRef = useRef<TextInputInstance>(null);

  return (
    <Sheet
      title={props.title}
      headerStyle="centered-close"
      surfaceTone="grouped"
      onClose={props.onClose}
    >
      <View className="flex-1">
        <View className="px-4 pb-2" style={{ backgroundColor: surface.sheetBg }}>
          <View style={READABLE_WIDTH_STYLE} className="flex-row items-center">
            <SearchField
              autoFocus={false}
              inputRef={searchInputRef}
              accessibilityLabel={props.searchPlaceholder}
              clearAccessibilityLabel={props.clearSearchAccessibilityLabel}
              placeholder={props.searchPlaceholder}
              value={props.searchQuery}
              onChangeText={props.onChangeSearchQuery}
            />
          </View>
        </View>
        <View className="flex-1">{props.renderContent({ bottomContentInset: 0 })}</View>
      </View>
    </Sheet>
  );
}
