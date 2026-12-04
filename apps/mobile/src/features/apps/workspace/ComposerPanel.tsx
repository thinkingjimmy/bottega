/**
 * [INPUT]: The trigger frame, the panel's preferred size, and its contents.
 * [OUTPUT]: ComposerPanel: a sheet on phones and a popover anchored to its trigger in split view.
 * [POS]: Hosts composer panels outside the route stack, so they open over the draft.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ReactNode } from "react";
import { Modal } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { AndroidPickerOverlay, type AndroidPickerAnchor } from "./AndroidPickerOverlay";

export function ComposerPanel(props: {
  readonly anchor?: AndroidPickerAnchor | undefined;
  readonly height: number;
  readonly width?: number;
  readonly onClose: () => void;
  readonly children: ReactNode;
}) {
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
          <AndroidPickerOverlay
            anchor={props.anchor}
            height={props.height}
            {...(props.width === undefined ? {} : { width: props.width })}
            onClose={props.onClose}
          >
            {props.children}
          </AndroidPickerOverlay>
        </SafeAreaProvider>
      </GestureHandlerRootView>
    </Modal>
  );
}
