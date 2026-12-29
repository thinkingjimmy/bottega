/**
 * [INPUT]: The measured thread pane, grouped conversation, history controls and LegendList reference.
 * [OUTPUT]: An edge swipe, prompt previews, stable message jumps and a way back to the reading position.
 * [POS]: Hosts the directory beside the native feed so dragging never re-renders its message rows.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { LegendListRef } from "@legendapp/list/react-native";
import { useFocusEffect } from "@react-navigation/native";
import * as Haptics from "expo-haptics";
import { useGT } from "gt-react-native";
import {
  createContext,
  use,
  useCallback,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { BackHandler, Pressable, StyleSheet, View, type ViewStyle } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import { useKeyboardState } from "react-native-keyboard-controller";
import Animated, { FadeIn, FadeOut, useSharedValue, withTiming } from "react-native-reanimated";

import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText } from "../../../components/ui/AppText";
import { useDeadlinePassed } from "../../../lib/clock";
import { USER_MESSAGE_BUBBLE } from "../../../lib/designTokens";
import { useStableCallback } from "../../../lib/useStableCallback";
import type { ThreadFeedRow } from "../../threads/pending-thread-feed";
import type { ThreadFeedHistoryControls } from "../../threads/ThreadFeed";
import { useRegisterDirectory } from "./ThreadDirectoryMenu";
import { DirectoryPreview } from "./ThreadDirectoryPreview";
import {
  directoryDestination,
  directoryReturnTarget,
  directoryTurns,
  hasDirectory,
  moveDirectoryPull,
  readingTurn,
  releaseDirectoryPull,
  shouldOfferReturn,
  type DirectoryPull,
} from "./threadDirectory.logic";

type Anchor = NonNullable<ReturnType<LegendListRef["anchorVisibleContent"]>>;
type Turns = ReturnType<typeof directoryTurns>;
type Preview = {
  active: string;
  selected: string;
  origin: Anchor;
  held: boolean;
  snapshot?: Turns;
  finger?: { x: number; y: number };
};
const Highlight = createContext<string | null>(null);

export function DirectoryHighlight({ rowId }: { rowId: string }) {
  if (use(Highlight) !== rowId) return null;
  return (
    <Animated.View
      pointerEvents="none"
      exiting={FadeOut.duration(180)}
      className="border-2 border-foreground/25"
      style={[StyleSheet.absoluteFill, { borderRadius: USER_MESSAGE_BUBBLE.radius }]}
    />
  );
}

export function ThreadDirectory(props: {
  children: ReactNode;
  style: ViewStyle | undefined;
  enabled: boolean;
  rows: readonly ThreadFeedRow[];
  listRef: RefObject<LegendListRef | null>;
  headerSize: RefObject<number>;
  openingId: string | undefined;
  history: ThreadFeedHistoryControls | undefined;
  formatTime: (timestamp: string) => string;
  width: number;
  height: number;
  top: number;
  nativeInset: number;
  right: number;
  bottom: number;
  keyboardOffset: number;
}) {
  const gt = useGT();
  const keyboard = useKeyboardState((state) => state.height);
  const bottom = props.bottom + Math.max(0, keyboard - props.keyboardOffset);
  const height = props.height - props.top - bottom;
  const enabled =
    props.enabled &&
    height >= 140 &&
    hasDirectory(props.rows, props.openingId, !!props.history?.hasMoreHistory);
  const [preview, setPreview] = useState<Preview | null>(null);
  const snapshot = preview?.snapshot;
  const isOpen = preview !== null;
  const turns = useMemo(
    () => snapshot ?? (isOpen ? directoryTurns(props.rows, props.openingId) : []),
    [snapshot, isOpen, props.rows, props.openingId],
  );
  const [jump, setJump] = useState<{
    origin: Anchor | null;
    active: string;
    target: string;
    at: number;
  } | null>(null);
  const expired = useDeadlinePassed(jump ? jump.at + 7000 : null);
  const highlightExpired = useDeadlinePassed(jump ? jump.at + 900 : null);
  const progress = useSharedValue(0);
  // Keep gesture identity independent of streaming, history prepends and JS render timing.
  const startX = useRef(0);
  const edge = useRef<{ pull: DirectoryPull; preview: Preview & { snapshot: Turns } } | null>(null);
  const selected = preview ? turns.findIndex((turn) => turn.id === preview.selected) : -1;
  const visible = enabled && selected >= 0;
  if (preview && !visible) setPreview(null);

  const close = useCallback(() => {
    edge.current = null;
    setPreview(null);
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (!visible) return;
      const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
        close();
        return true;
      });
      return () => subscription.remove();
    }, [close, visible]),
  );

  // Loading the final page removes the history control. Native lists don't
  // compensate for a shrinking header, so leave room for it above the prompt.
  const readingTop = () => {
    if (!props.history?.hasMoreHistory) return props.top;
    const header = props.headerSize.current + props.nativeInset;
    return Math.max(props.top, Math.min(props.top + height / 4, header));
  };
  const open = (fromEdge: boolean) => {
    const list = props.listRef.current;
    if (!enabled || !list) return;
    const origin = list.anchorVisibleContent({ hold: false });
    if (!origin) return;
    const prompts = directoryTurns(props.rows, props.openingId);
    const anchor = readingTurn(prompts, list.getState(), origin, readingTop());
    const active = prompts[anchor]!.id;
    const initial = { active, selected: active, origin, held: false };
    if (!fromEdge) {
      progress.set(withTiming(1, { duration: 150 }));
      setPreview(initial);
    } else {
      const x = startX.current;
      edge.current = {
        preview: { ...initial, snapshot: prompts },
        pull: {
          startX: x,
          minX: x,
          anchor,
          selected: anchor,
          count: prompts.length,
          origin: null,
          scrubbing: false,
          cancel: false,
        },
      };
      progress.set(0);
      setPreview(edge.current.preview);
    }
  };
  const openFromMenu = useStableCallback(() => open(false));
  useRegisterDirectory(enabled ? openFromMenu : null);

  const goTo = (target: string, { origin, active }: Preview) => {
    close();
    const list = props.listRef.current;
    if (!enabled || !list) return;
    const state = list.getState();
    if (state.indexByKey(target) === undefined) return;
    const top = readingTop();
    const moved = shouldOfferReturn(state, origin, target, top);
    void list.scrollToKey(directoryDestination(target, top, props.nativeInset));
    setJump({ origin: moved ? origin : null, active, target, at: Date.now() });
    void Haptics.selectionAsync();
  };
  const undo = () => {
    const list = props.listRef.current;
    if (!jump?.origin || !list) return;
    const target = directoryReturnTarget(list.getState(), jump.origin, jump.active);
    void list.scrollToKey(directoryDestination(target, readingTop(), props.nativeInset));
    setJump(null);
  };

  const move = ({ x, y }: { x: number; y: number }) => {
    const drag = edge.current;
    if (!drag) return;
    const previous = drag.pull;
    const position = y - props.top;
    const pull = moveDirectoryPull(previous, x, position, height);
    drag.pull = pull;
    if (!pull.scrubbing) {
      progress.set(Math.max(0, Math.min(1, (pull.startX - x) / 42)));
      return;
    }
    if (!previous.scrubbing || previous.cancel !== pull.cancel) {
      progress.set(withTiming(pull.cancel ? 0.14 : 1, { duration: 80 }));
    }
    if (pull.selected !== previous.selected || !previous.scrubbing) {
      setPreview({
        ...drag.preview,
        selected: drag.preview.snapshot[pull.selected]!.id,
        held: true,
        finger: { x: props.width - props.right - x, y: position },
      });
    }
  };

  const gesture = usePanGesture({
    enabled,
    runOnJS: true,
    maxPointers: 1,
    hitSlop: { right: -props.right, width: 62, top: -props.top, bottom: -bottom },
    activeOffsetX: -12,
    failOffsetX: 10,
    failOffsetY: [-10, 10],
    onBegin: (event) => {
      startX.current = event.x;
    },
    onActivate: (event) => {
      open(true);
      move(event);
    },
    onUpdate: move,
    onDeactivate: (event) => {
      const drag = edge.current;
      if (!drag || event.canceled) return close();
      move(event);
      edge.current = null;
      const { pull } = drag;
      const action = releaseDirectoryPull(pull, event.x);
      if (action === "close") return close();
      if (action === "jump") return goTo(drag.preview.snapshot[pull.selected]!.id, drag.preview);
      const { active, origin } = drag.preview;
      setPreview({ active, selected: active, origin, held: false });
      progress.set(withTiming(1, { duration: 130 }));
    },
  });

  return (
    <>
      <GestureDetector gesture={gesture}>
        <View
          className="flex-1"
          style={props.style}
          accessibilityElementsHidden={visible}
          importantForAccessibility={visible ? "no-hide-descendants" : "auto"}
        >
          <Highlight value={jump && !highlightExpired ? jump.target : null}>
            {props.children}
          </Highlight>
        </View>
      </GestureDetector>
      {visible && preview ? (
        <DirectoryPreview
          turns={turns}
          selected={selected}
          active={turns.findIndex((turn) => turn.id === preview.active)}
          held={preview.held}
          finger={preview.finger}
          progress={progress}
          height={height}
          top={props.top}
          right={props.right}
          width={props.width - props.right}
          history={props.history}
          formatTime={props.formatTime}
          onClose={close}
          onSelect={(index, held) =>
            setPreview({
              active: preview.active,
              origin: preview.origin,
              selected: turns[index]!.id,
              held,
              ...(held ? { snapshot: turns } : {}),
            })
          }
          onJump={(index) => goTo(turns[index]!.id, preview)}
        />
      ) : jump?.origin && !expired && props.enabled && height >= 120 ? (
        <Animated.View
          entering={FadeIn.duration(140)}
          exiting={FadeOut.duration(130)}
          className="absolute self-center"
          style={{ bottom: bottom + 52 }}
        >
          <Pressable
            accessibilityRole="button"
            onPress={undo}
            className="min-h-11 flex-row items-center gap-2 rounded-full border border-border-subtle bg-glass-fallback px-4 shadow-md shadow-black/10 active:opacity-70"
          >
            <SymbolView name="arrow.uturn.backward" size={16} tintColorClassName="accent-icon" />
            <AppText className="font-t3-medium text-sm">{gt`Back to previous position`}</AppText>
          </Pressable>
        </Animated.View>
      ) : null}
    </>
  );
}
