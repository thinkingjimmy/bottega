/**
 * [INPUT]: The thread's composer state, editor, and native layout dimensions.
 * [OUTPUT]: The bottom dock for the editable and settled thread states.
 * [POS]: Keeps both states in the same position above the keyboard and home indicator.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useGT, useMessages } from "gt-react-native";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Platform, View } from "react-native";
import Animated from "react-native-reanimated";

import { COMPOSER_BOTTOM_GUTTER, ComposerSurface } from "../../../components/ComposerSurface";
import { ComposerEdgeFade } from "./AndroidComposerGlassSurface";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText } from "../../../components/ui/AppText";
import { Button } from "../../../components/ui/Button";
import { formatCompactRelativeTime } from "@t3tools/client-runtime/relative-time";

interface ComposerChrome {
  readonly borderRadius: number;
  readonly paddingVertical: number;
}

export interface SettledComposerState {
  readonly settledAt: string | null;
  readonly now: string;
  readonly canUnsettle: boolean;
  readonly onUnsettle: () => Promise<boolean>;
}

export function ThreadComposerSurface(props: {
  readonly chrome: ComposerChrome;
  readonly renderContent?: (children: ReactNode) => ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <ComposerSurface
      animateLayout={false}
      style={{
        borderRadius: props.chrome.borderRadius,
        borderCurve: "circular",
        overflow: "hidden",
        paddingVertical: props.chrome.paddingVertical,
      }}
    >
      {props.renderContent ? props.renderContent(props.children) : props.children}
    </ComposerSurface>
  );
}

// Android Material buttons enforce a 48dp minHeight vs the 44dp composer control row.
const ANDROID_SETTLED_ROW_PADDING_OFFSET = 2;

export function ThreadComposerDock(props: {
  readonly settled: SettledComposerState | null;
  readonly chrome: ComposerChrome;
  readonly children: ReactNode;
  readonly bottomInset?: number;
  readonly contentMaxWidth?: number;
  readonly onHeightChange?: (height: number) => void;
  readonly onFocusEditor: () => void;
}) {
  const { settled, onFocusEditor } = props;
  const editable = settled === null;
  const [confirmedReopens, setConfirmedReopens] = useState(0);
  const lastFocusedReopen = useRef(0);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- focus the mounted editor once per successful local reopen, whichever update arrives first.
  useLayoutEffect(() => {
    if (editable && lastFocusedReopen.current !== confirmedReopens) {
      lastFocusedReopen.current = confirmedReopens;
      onFocusEditor();
    }
  }, [editable, confirmedReopens, onFocusEditor]);

  const settledChrome: ComposerChrome =
    Platform.OS === "android"
      ? {
          borderRadius: props.chrome.borderRadius,
          paddingVertical: Math.max(
            0,
            props.chrome.paddingVertical - ANDROID_SETTLED_ROW_PADDING_OFFSET,
          ),
        }
      : props.chrome;

  return (
    <Animated.View
      onLayout={(event) => props.onHeightChange?.(event.nativeEvent.layout.height)}
      className="px-[12px]"
      style={{
        paddingTop: COMPOSER_BOTTOM_GUTTER,
        paddingBottom: (props.bottomInset ?? 0) + COMPOSER_BOTTOM_GUTTER,
      }}
    >
      <ComposerEdgeFade surface="thread-canvas" />
      {settled ? (
        <View className="w-full self-center" style={{ maxWidth: props.contentMaxWidth }}>
          <ThreadComposerSurface chrome={settledChrome}>
            <SettledThreadControls
              state={settled}
              onReopened={() => setConfirmedReopens((count) => count + 1)}
            />
          </ThreadComposerSurface>
        </View>
      ) : (
        props.children
      )}
    </Animated.View>
  );
}

function SettledThreadControls(props: {
  readonly state: SettledComposerState;
  readonly onReopened: () => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const settled = props.state;
  const [pending, setPending] = useState(false);
  const handleUnsettle = async () => {
    if (!settled.canUnsettle || pending) return;
    setPending(true);
    if (await settled.onUnsettle()) props.onReopened();
    else setPending(false);
  };
  const label = settled.settledAt
    ? gt`Settled ${{ time: formatCompactRelativeTime(settled.settledAt, messages, Date.parse(settled.now)) }} ago`
    : gt({ context: "thread state" })`Settled`;
  return (
    <View className="min-h-[44px] flex-row items-center gap-2 ps-4 pe-1.5">
      <View
        accessible
        accessibilityLabel={label}
        className="min-w-0 flex-1 flex-row items-center gap-2"
      >
        <SymbolView
          name="checkmark.circle"
          size={18}
          type="monochrome"
          tintColorClassName="accent-foreground-muted"
        />
        <AppText numberOfLines={2} className="shrink text-sm text-foreground-secondary">
          {label}
        </AppText>
      </View>
      <View className="max-w-[60%]">
        <Button
          label={!pending ? gt({ context: "verb, thread action" })`Un-settle` : gt`Un-settling...`}
          disabled={!settled.canUnsettle}
          loading={pending}
          onPress={() => void handleUnsettle()}
        />
      </View>
    </View>
  );
}
