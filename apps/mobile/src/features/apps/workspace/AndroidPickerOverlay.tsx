/**
 * [INPUT]: The trigger frame and the contents of an existing Android picker route.
 * [OUTPUT]: Adaptive picker overlays and selection after native sheet dismissal.
 * [POS]: Shared by the Android destination, model, and composer pickers.
 * [PROTOCOL]: Update this header when making changes.
 */

import { use, useRef, useState, type ReactNode } from "react";
import { Pressable, View, useWindowDimensions, type ViewInstance } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { SafeAreaInsetsContext, useSafeAreaInsets } from "react-native-safe-area-context";
import { useGT } from "gt-react-native";
import {
  deriveMenuHorizontalPlacement,
  deriveMenuVerticalPlacement,
} from "../../../lib/menu-placement";
import type { AppScreenOptions } from "../../../native/glass-header-options";
import { WindowHingeContext } from "../../../native/window-hinge-context";
import { useAdaptiveWorkspaceLayout } from "../../layout/adaptive-workspace-context";

export interface AndroidPickerAnchor {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export const androidPickerRoute = {
  presentation: "transparentModal",
  headerShown: false,
  contentStyle: { backgroundColor: "transparent" },
  animation: "fade",
} satisfies AppScreenOptions;

export function measurePickerAnchor(
  view: ViewInstance | null,
  open: (anchor?: AndroidPickerAnchor) => void,
) {
  if (view === null) {
    open();
    return;
  }
  view.measureInWindow((x, y, width, height) =>
    open(width > 0 && height > 0 ? { x, y, width, height } : undefined),
  );
}

// Actions may open another sheet or route, so wait for the native dismissal.
export function useAndroidSheetSelection(onSelect: (id: string) => void, onClose: () => void) {
  const action = useRef<string | null>(null);
  const [open, setOpen] = useState(true);
  return {
    open,
    select: (id: string) => {
      if (action.current !== null) return;
      action.current = id;
      setOpen(false);
    },
    finish: () => {
      const id = action.current;
      action.current = null;
      onClose();
      if (id !== null) onSelect(id);
    },
  };
}

export function AndroidPickerOverlay(props: {
  readonly anchor?: AndroidPickerAnchor | undefined;
  readonly width?: number;
  readonly height?: number;
  readonly onClose: () => void;
  readonly children: ReactNode;
}) {
  const gt = useGT();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const { layout } = useAdaptiveWorkspaceLayout();
  const hinge = use(WindowHingeContext);
  const root = useRef<ViewInstance>(null);
  const [frame, setFrame] = useState<AndroidPickerAnchor | null>(null);
  const anchored = layout.usesSplitView && props.anchor !== undefined;
  const targetHeight = props.height ?? 448;
  const anchor = props.anchor;
  const placement =
    anchored && anchor && frame
      ? {
          ...deriveMenuHorizontalPlacement({
            anchorX: anchor.x - frame.x,
            anchorWidth: anchor.width,
            overlayWidth: frame.width,
            desiredWidth: props.width ?? 368,
            margin: 10,
            hinge: hinge ? { x: hinge.x - frame.x, width: hinge.width } : null,
          }),
          ...deriveMenuVerticalPlacement({
            anchorY: anchor.y - frame.y,
            anchorHeight: anchor.height,
            overlayHeight: frame.height,
            keyboardInset: 0,
            gap: 6,
            margin: Math.max(insets.top, 10),
            minHeight: Math.min(300, targetHeight),
          }),
          height: targetHeight,
        }
      : undefined;
  const surface = (
    <SafeAreaInsetsContext value={{ ...insets, top: 0, bottom: anchored ? 0 : insets.bottom }}>
      {props.children}
    </SafeAreaInsetsContext>
  );

  return (
    <KeyboardAvoidingView automaticOffset behavior="padding" className="flex-1">
      <View
        className="flex-1 justify-end"
        ref={root}
        collapsable={false}
        onLayout={(event) => {
          const { width, height } = event.nativeEvent.layout;
          root.current?.measureInWindow((x, y) => {
            setFrame((current) =>
              current?.x === x &&
              current.y === y &&
              current.width === width &&
              current.height === height
                ? current
                : { x, y, width, height },
            );
          });
        }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={gt("Close")}
          className={anchored ? "absolute inset-0" : "absolute inset-0 bg-black/25"}
          onPress={props.onClose}
        />
        {anchored ? (
          placement ? (
            <View
              accessibilityViewIsModal
              className="absolute overflow-hidden rounded-xl bg-sheet shadow-md"
              style={placement}
            >
              {surface}
            </View>
          ) : null
        ) : (
          <View
            accessibilityViewIsModal
            className="overflow-hidden rounded-t-2xl bg-sheet"
            style={{
              height: Math.min(
                targetHeight + insets.bottom,
                (frame?.height ?? windowHeight) * 0.88,
              ),
            }}
          >
            {surface}
            <View
              pointerEvents="none"
              className="absolute top-1 h-1 w-8 self-center rounded-full bg-foreground/30"
            />
          </View>
        )}
      </View>
    </KeyboardAvoidingView>
  );
}
