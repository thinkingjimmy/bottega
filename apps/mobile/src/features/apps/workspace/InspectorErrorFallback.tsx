/**
 * [INPUT]: RenderFailureProps from RenderErrorBoundary and a localized failure title.
 * [OUTPUT]: Inspector error fallback with a far-right close button when hosted in an inline column.
 * [POS]: Ensures a failed inline inspector pane remains dismissible once the middle-column toggle is hidden.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useGT } from "gt-react-native";
import { use } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  RenderFailureView,
  type RenderFailureProps,
} from "../../../components/RenderErrorBoundary";
import { BottomSheetContext } from "../../../components/ui/BottomSheetContext";
import { ControlPill } from "../../../components/ui/ControlPill";
import { InspectorCloseContext } from "../../layout/inspector-bar-store";

export function InspectorErrorFallback(props: RenderFailureProps & { readonly title: string }) {
  const gt = useGT();
  const insets = useSafeAreaInsets();
  const closeInspector = use(InspectorCloseContext);
  const inSheet = use(BottomSheetContext);
  if (closeInspector === null || inSheet) {
    return <RenderFailureView {...props} />;
  }
  return (
    <View className="flex-1 bg-screen">
      <View
        className="flex-row items-center justify-end px-3 pb-1"
        style={{ paddingTop: Math.max(insets.top, 8) }}
      >
        <ControlPill
          accessibilityLabel={gt`Close inspector`}
          icon="xmark"
          onPress={closeInspector}
        />
      </View>
      <RenderFailureView {...props} />
    </View>
  );
}
