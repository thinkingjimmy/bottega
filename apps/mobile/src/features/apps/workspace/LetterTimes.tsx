/**
 * [INPUT]: The mailing, delivery and optional receipt dates and the visible time mark.
 * [OUTPUT]: A tappable postmark with the local date and time of each event.
 * [POS]: Time details on the single postcard and the tablet delivery stub.
 * [PROTOCOL]: Update this header when making changes.
 */
import { letterTimes } from "@t3tools/client-runtime/bottega/snooze-timeline";
import { useGT, useMessages } from "gt-react-native";
import { use, useRef, useState, type ReactNode } from "react";
import { Pressable, ScrollView, View, type ViewInstance } from "react-native";
import { useKeyboardState } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText as Text } from "../../../components/ui/AppText";
import { OverlayPortal } from "../../../components/ui/OverlayPortal";
import { useFormattingLocale } from "../../../i18n/formattingLocale";
import { useHardwareBack } from "../../../lib/backHandler";
import {
  deriveMenuHorizontalPlacement,
  deriveMenuVerticalPlacement,
} from "../../../lib/menu-placement";
import { WindowHingeContext } from "../../../native/window-hinge-context";

type Anchor = { x: number; y: number; width: number; height: number };

export function LetterTimes(props: {
  sent: Date;
  delivered: Date;
  receivedAt: string | null;
  children: ReactNode;
}) {
  const gt = useGT();
  const trigger = useRef<ViewInstance>(null);
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  return (
    <Pressable
      ref={trigger}
      accessibilityRole="button"
      accessibilityLabel={gt`View mailing and delivery times`}
      accessibilityState={{ expanded: !!anchor }}
      hitSlop={{ top: 15, bottom: 9, left: 4, right: 4 }}
      className="shrink active:opacity-70"
      onPress={() =>
        trigger.current?.measureInWindow((x, y, width, height) =>
          setAnchor({ x, y, width, height }),
        )
      }
    >
      {props.children}
      {anchor && <Details {...props} anchor={anchor} close={() => setAnchor(null)} />}
    </Pressable>
  );
}

function Details({
  sent,
  delivered,
  receivedAt,
  anchor,
  close,
}: {
  sent: Date;
  delivered: Date;
  receivedAt: string | null;
  anchor: Anchor;
  close: () => void;
}) {
  const m = useMessages();
  const gt = useGT();
  const locale = useFormattingLocale();
  const insets = useSafeAreaInsets();
  const hinge = use(WindowHingeContext);
  const keyboard = useKeyboardState((state) => state.height);
  const root = useRef<ViewInstance>(null);
  const [frame, setFrame] = useState<Anchor | null>(null);
  useHardwareBack(true, () => {
    close();
    return true;
  });
  const position = frame && {
    ...deriveMenuHorizontalPlacement({
      anchorX: anchor.x - frame.x,
      anchorWidth: anchor.width,
      overlayWidth: frame.width,
      desiredWidth: 252,
      margin: 12,
      hinge: hinge ? { x: hinge.x - frame.x, width: hinge.width } : null,
    }),
    ...deriveMenuVerticalPlacement({
      anchorY: anchor.y - frame.y,
      anchorHeight: anchor.height,
      overlayHeight: frame.height,
      keyboardInset: keyboard,
      gap: 6,
      margin: Math.max(12, insets.top, insets.bottom),
      minHeight: 100,
    }),
  };
  return (
    <OverlayPortal>
      <View
        ref={root}
        className="absolute inset-0"
        accessibilityViewIsModal
        onAccessibilityEscape={close}
        onLayout={() => {
          if (frame) return close();
          root.current?.measureInWindow((x, y, width, height) => setFrame({ x, y, width, height }));
        }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={gt`Close`}
          className="absolute inset-0"
          onPress={close}
        />
        {position && (
          <View
            className="absolute rounded-xl border border-border bg-sheet shadow-md"
            style={position}
          >
            <ScrollView contentContainerStyle={{ gap: 6, padding: 12 }}>
              {letterTimes(sent, delivered, receivedAt, locale, m).map(({ label, time }) => (
                <View
                  key={label}
                  className="flex-row flex-wrap items-center justify-between gap-x-3"
                >
                  <Text className="text-xs text-foreground-muted">{label}</Text>
                  <Text className="text-xs tabular-nums">{time}</Text>
                </View>
              ))}
            </ScrollView>
          </View>
        )}
      </View>
    </OverlayPortal>
  );
}
