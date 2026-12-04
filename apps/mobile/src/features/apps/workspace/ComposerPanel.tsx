/**
 * [INPUT]: The trigger frame, the panel's preferred size, and its contents.
 * [OUTPUT]: ComposerPanel: a sheet on phones, a popover anchored to its trigger in split view, or a centered dialog.
 * [POS]: Hosts composer panels outside the route stack, so they open over the draft.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useGT } from "gt-react-native";
import type { ReactNode } from "react";
import { Modal, Pressable, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { AndroidPickerOverlay, type AndroidPickerAnchor } from "./AndroidPickerOverlay";

export function ComposerPanel(props: {
  readonly anchor?: AndroidPickerAnchor | undefined;
  readonly height: number;
  readonly width?: number;
  readonly onClose: () => void;
  /** A dialog sits in the middle of the screen whatever the layout. */
  readonly dialog?: boolean;
  readonly children: ReactNode;
}) {
  const gt = useGT();
  return (
    <Modal
      visible
      transparent
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={props.onClose}
    >
      {/* A Modal is its own native hierarchy, so it measures its own safe area. */}
      <GestureHandlerRootView style={{ flex: 1 }}>
        <SafeAreaProvider style={{ flex: 1 }}>
          {props.dialog ? (
            <View className="flex-1 items-center justify-center px-5">
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={gt`Close`}
                className="absolute inset-0 bg-black/35"
                onPress={props.onClose}
              />
              <View
                className="w-full overflow-hidden rounded-3xl bg-sheet shadow-md"
                style={{ maxWidth: props.width ?? 420, maxHeight: props.height }}
              >
                {props.children}
              </View>
            </View>
          ) : (
            <AndroidPickerOverlay
              anchor={props.anchor}
              height={props.height}
              {...(props.width === undefined ? {} : { width: props.width })}
              onClose={props.onClose}
            >
              {props.children}
            </AndroidPickerOverlay>
          )}
        </SafeAreaProvider>
      </GestureHandlerRootView>
    </Modal>
  );
}
