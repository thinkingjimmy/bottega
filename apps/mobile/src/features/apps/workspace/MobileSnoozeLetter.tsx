/**
 * [INPUT]: A row's snooze settings or a delivered letter and visit action.
 * [OUTPUT]: A native delivery-time chooser, postcard composer and inline receipt.
 * [POS]: Shared by phone and tablet rows and the conversation history.
 * [PROTOCOL]: Update this header when making changes.
 */
import { isIndefiniteSnooze } from "@t3tools/client-runtime/state/thread-settled";
import { MAX_SNOOZE_NOTE_LENGTH, type SnoozeLetter } from "@t3tools/contracts/bottega";
import { DEFAULT_SNOOZE_PRESETS, type SnoozePresetSetting } from "@t3tools/contracts/settings";
import {
  acknowledgeLetterLabel,
  collapseNoteLabel,
  letterDeliveryLabel,
  letterTitle,
  postcardWaves,
  POSTCARD_STUB_MIN_WIDTH,
  showLetterLabel,
  shortenLetterLabel,
  expandNoteLabel,
  postalMark,
  receiptDate,
  receivedLabel,
} from "@t3tools/client-runtime/bottega/snooze-timeline";
import { msg, useGT, useMessages } from "gt-react-native";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import Animated, { Keyframe, ReduceMotion } from "react-native-reanimated";
import { Defs, Ellipse, Line, Mask, Path, Rect, Svg, Text as SvgText } from "react-native-svg";
import {
  Image,
  KeyboardAvoidingView,
  BackHandler,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { AppText as Text } from "../../../components/ui/AppText";
import { SymbolView } from "../../../components/ui/AppSymbol";
import * as Dialog from "../../../components/ui/Dialog";
import { OverlayPortal } from "../../../components/ui/OverlayPortal";
import { useFormattingLocale } from "../../../i18n/formattingLocale";
import type { MessageResolver } from "../../../i18n/messages";
import { useScaledTextRole } from "../../settings/appearance/useScaledTextRole";
import { LetterTimes } from "./LetterTimes";
import { CustomSnoozeSheet } from "../../threads/CustomSnoozeSheet";
import { threadTitleSnoozes } from "../../threads/threadList";

export const LETTER_ACTION = "snooze:letter";
export function chooseLetterTime(
  settings: ReadonlyArray<SnoozePresetSetting> | undefined,
  resolve: MessageResolver,
  choose: (time: string) => void,
) {
  const presets = threadTitleSnoozes(new Date(), settings ?? DEFAULT_SNOOZE_PRESETS, resolve);
  Dialog.choose(resolve(msg("Snooze until")), [
    ...presets.map((preset) => ({
      text: [preset.title, preset.subtitle].filter(Boolean).join(" · "),
      onPress: () => {
        const until = preset.pick();
        if (until) choose(until);
        else
          Dialog.alert(
            resolve(msg("Could not snooze thread")),
            resolve(msg("That snooze time has passed. Choose another time.")),
          );
      },
    })),
    {
      text: resolve(msg({ context: "custom snooze time" })`Custom…`),
      onPress: () => choose("custom"),
    },
  ]);
}

/** Bind the time picker to the thread or group that opened it. */
export function useHeaderLetter(
  key: string | null,
  settings: ReadonlyArray<SnoozePresetSetting> | undefined,
  resolve: MessageResolver,
) {
  const [draft, setDraft] = useState<{ key: string; time: string } | null>(null);
  if (draft && draft.key !== key) setDraft(null);
  return {
    item: {
      id: LETTER_ACTION,
      title: resolve(msg("Write to your future self")),
      icon: "envelope",
      onPress: () => {
        if (key) chooseLetterTime(settings, resolve, (time) => setDraft({ key, time }));
      },
    },
    sheet: (onSend: (time: string, note: string) => void) =>
      draft && key === draft.key ? (
        <MobileSnoozeLetterSheet time={draft.time} onClose={() => setDraft(null)} onSend={onSend} />
      ) : null,
  };
}

type LetterAction = {
  readonly onPress: () => void;
  readonly disabled: boolean;
  readonly label: string;
};

const ink = "#11699f";
const pressStamp = new Keyframe({
  0: { opacity: 0, transform: [{ scale: 1.38 }] },
  65: { opacity: 1, transform: [{ scale: 0.94 }] },
  100: { opacity: 1, transform: [{ scale: 1 }] },
})
  .duration(205)
  .reduceMotion(ReduceMotion.System);

function ReceiptStamp({ at, animate, width }: { at: string; animate: boolean; width: number }) {
  const compact = width < POSTCARD_STUB_MIN_WIDTH;
  const m = useMessages();
  const label = m(receivedLabel).toUpperCase();
  return (
    <Animated.View pointerEvents="none" entering={animate ? pressStamp : undefined}>
      {compact && width >= 270 && (
        <Svg width={45} height={21} viewBox="0 0 48 22" style={styles.waves}>
          <Path d={postcardWaves} fill="none" stroke={ink} strokeWidth={1.2} />
        </Svg>
      )}
      <Svg
        width={compact ? 101 : 116}
        height={compact ? 52 : 62}
        viewBox="0 0 180 92"
        style={{ transform: [{ rotate: "-9deg" }] }}
      >
        <Ellipse cx={90} cy={46} rx={86} ry={41} stroke={ink} strokeWidth={3} fill="none" />
        <Ellipse cx={90} cy={46} rx={81} ry={37} stroke={ink} fill="none" />
        <Path d="M39 29H141 M39 63H141" stroke={ink} strokeWidth={1.5} />
        <SvgText
          x={90}
          y={24}
          fontSize={10}
          letterSpacing={1.3}
          fontWeight="bold"
          textAnchor="middle"
          fill={ink}
        >
          {postalMark}
        </SvgText>
        <SvgText
          x={90}
          y={54}
          fontSize={label.length > 6 ? 19 : 23}
          fontWeight="bold"
          textAnchor="middle"
          fill={ink}
        >
          {label}
        </SvgText>
        <SvgText
          x={90}
          y={76}
          fontSize={10}
          letterSpacing={1}
          fontWeight="bold"
          textAnchor="middle"
          fill={ink}
        >
          {receiptDate(at)}
        </SvgText>
        <Path
          fill={ink}
          d="M22 39l2 5 5 .5-4 3.5 1 5-4-3-4 3 1-5-4-3.5 5-.5Z M158 39l2 5 5 .5-4 3.5 1 5-4-3-4 3 1-5-4-3.5 5-.5Z"
        />
      </Svg>
    </Animated.View>
  );
}

function Paper({
  children,
  compact,
  main,
}: {
  children: ReactNode;
  compact?: boolean;
  main?: boolean;
}) {
  const id = useId().replace(/:/g, "");
  // Android caches the percentage-based SVG mask at its first size, even as text reflows.
  const [maskSize, setMaskSize] = useState("");
  const holes = {
    stroke: "black",
    strokeWidth: compact ? 6.4 : 8,
    strokeDasharray: compact ? "0.1 12.9" : "0.1 14.9",
    strokeDashoffset: compact ? 6.5 : 7.5,
    strokeLinecap: "round" as const,
  };
  return (
    <View style={[styles.paper, compact && styles.compactPaper, main && styles.main]}>
      <View
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
        onLayout={
          Platform.OS === "android"
            ? ({ nativeEvent: { layout } }) => setMaskSize(`${layout.width}x${layout.height}`)
            : undefined
        }
      >
        <Svg key={maskSize} width="100%" height="100%">
          <Defs>
            <Mask id={id} x="0" y="0" width="100%" height="100%">
              <Rect width="100%" height="100%" fill="white" />
              <Line x1="0" x2="100%" y1="0" y2="0" {...holes} />
              <Line x1="0" x2="100%" y1="100%" y2="100%" {...holes} />
              <Line x1="0" x2="0" y1="0" y2="100%" {...holes} />
              <Line x1="100%" x2="100%" y1="0" y2="100%" {...holes} />
            </Mask>
          </Defs>
          <Rect width="100%" height="100%" fill="#f4f4f8" mask={`url(#${id})`} />
        </Svg>
      </View>
      {children}
    </View>
  );
}

function Card({
  children,
  time,
  action,
  letter,
  compact = false,
}: {
  children: ReactNode;
  time: string;
  action: LetterAction & { stamp?: ReactNode; receivedAt?: string };
  letter?: SnoozeLetter;
  compact?: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const locale = useFormattingLocale();
  const date = new Date(time);
  const sent = letter && new Date(letter.sentAt);
  const indefinite = isIndefiniteSnooze(time);
  const delivery = indefinite
    ? gt`On wake`
    : date.toLocaleDateString(locale, { month: "short", day: "numeric", weekday: "short" });
  const clock = indefinite
    ? gt`Manual`
    : date.toLocaleTimeString(locale, { hour: compact ? "numeric" : "2-digit", minute: "2-digit" });
  const mark = sent && (
    <LetterTimes sent={sent} delivered={date} receivedAt={action.receivedAt ?? null}>
      {compact ? (
        <View style={styles.delivery}>
          <SymbolView name="alarm" size={15} tintColor={ink} type="monochrome" />
          <Text style={styles.deliveryTime}>{m(letterDeliveryLabel(clock))}</Text>
        </View>
      ) : (
        <Text style={styles.stamp}>
          {sent.toLocaleString(locale, {
            month: "short",
            day: "numeric",
            hour: "2-digit",
            minute: "2-digit",
          })}
        </Text>
      )}
    </LetterTimes>
  );
  const button = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={action.label}
      accessibilityValue={action.stamp ? { text: m(receivedLabel) } : undefined}
      disabled={action.disabled}
      accessibilityState={{ disabled: action.disabled }}
      onPress={action.onPress}
      style={({ pressed }) => [
        letter && (compact ? styles.compactSlot : styles.slot),
        { opacity: action.disabled ? 0.45 : pressed ? 0.7 : 1 },
      ]}
    >
      <View
        aria-hidden={!!action.stamp}
        style={[styles.action, compact && styles.compactAction, !!action.stamp && styles.hidden]}
      >
        {letter ? (
          <SymbolView name="checkmark" size={15} tintColor="#fff" type="monochrome" />
        ) : (
          <Svg width={15} height={15} viewBox="0 0 24 24">
            <Path
              d="M22 2 8 16M22 2l-7 20-4-9-9-4Z"
              fill="none"
              stroke="#fff"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </Svg>
        )}
        <Text style={styles.actionText}>{letter ? m(acknowledgeLetterLabel) : action.label}</Text>
      </View>
      {action.stamp && (
        <View style={styles.seal} pointerEvents="none">
          {action.stamp}
        </View>
      )}
    </Pressable>
  );
  const wide = !!sent && !compact;
  return (
    <View style={wide && styles.double}>
      <Paper compact={compact} main={wide}>
        <View style={[styles.panel, compact && styles.compactPanel, wide && styles.widePanel]}>
          <View style={[styles.row, styles.heading]}>
            <Text style={compact ? styles.greeting : styles.title}>
              {sent ? m(letterTitle(sent, date, locale)) : gt`To my future self`}
            </Text>
            {compact && mark}
          </View>
          {children}
          <View style={[styles.row, compact && styles.footer]}>
            <Image
              source={require("../../../../../web/src/bottega/sidebar/wordmark.png")}
              resizeMode="contain"
              style={[styles.signature, compact && styles.compactSignature]}
              accessible={false}
            />
            {compact ? button : mark}
          </View>
        </View>
      </Paper>
      {!compact && (
        <Paper>
          <View style={[styles.panel, wide ? styles.stub : styles.row]}>
            <View style={!wide && { flexShrink: 1 }}>
              {wide && <Text style={styles.status}>{gt`Back in your inbox`}</Text>}
              <Text style={styles.date}>{delivery}</Text>
              <View style={styles.moment}>
                <Text style={styles.clock}>{clock}</Text>
                <SymbolView name="alarm" size={20} tintColor="#096da9" type="monochrome" />
              </View>
            </View>
            {button}
          </View>
        </Paper>
      )}
    </View>
  );
}

type Postcard = {
  letter: SnoozeLetter;
  time: string;
  width: number;
  expanded: boolean;
  onToggle: () => void;
} & ({ action: LetterAction } | { receivedAt: string; openOnReceipt: boolean });

export function MobileSnoozeLetterNotice(props: Postcard) {
  const { letter, time, width, expanded, onToggle } = props;
  const compact = width < POSTCARD_STUB_MIN_WIDTH;
  const limit = compact ? 3 : 4;
  const m = useMessages();
  const { fontSize } = useScaledTextRole("body");
  const body = { fontSize, lineHeight: Math.round(fontSize * 1.5) };
  const [lines, setLines] = useState(0);
  const [folded, setFolded] = useState<boolean | null>(null);
  if ("receivedAt" in props && (folded ?? !props.openOnReceipt)) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={m(expandNoteLabel)}
        accessibilityState={{ expanded: false }}
        onPress={() => setFolded(false)}
        className="mb-3 min-h-11 flex-row items-center gap-2 px-1 active:opacity-70"
      >
        <Svg width={15} height={15} viewBox="0 0 24 24">
          <Path
            d="M2 9 12 2 22 9V21H2ZM2 9l10 6 10-6"
            stroke="#888892"
            strokeWidth={1.8}
            strokeLinejoin="round"
            fill="none"
          />
        </Svg>
        <Text className="flex-1 text-xs text-foreground-muted" numberOfLines={1}>
          {letter.text}
        </Text>
        <Text style={styles.received}>{m(receivedLabel).toUpperCase()}</Text>
        <SymbolView name="chevron.down" size={12} tintColor="#888892" type="monochrome" />
      </Pressable>
    );
  }
  const action =
    "action" in props
      ? { ...props.action, label: m(acknowledgeLetterLabel) }
      : {
          label: m(collapseNoteLabel),
          disabled: false,
          onPress: () => setFolded(true),
          receivedAt: props.receivedAt,
          stamp: (
            <ReceiptStamp
              width={width}
              at={props.receivedAt}
              animate={props.openOnReceipt && folded === null}
            />
          ),
        };
  return (
    <View style={{ marginBottom: 12 }}>
      <Card letter={letter} time={time} action={action} compact={compact}>
        <View>
          {/* A clamped Text only reports the visible lines on iOS. Measure full text at the same width. */}
          <Text
            accessible={false}
            importantForAccessibility="no-hide-descendants"
            pointerEvents="none"
            style={[styles.body, body, styles.measure]}
            onTextLayout={(event) => setLines(event.nativeEvent.lines.length)}
          >
            {letter.text}
          </Text>
          <Text selectable style={[styles.body, body]} numberOfLines={expanded ? undefined : limit}>
            {letter.text}
          </Text>
          {lines > limit && (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded }}
              hitSlop={8}
              onPress={onToggle}
              style={styles.more}
            >
              <Text style={styles.moreText}>
                {m(expanded ? shortenLetterLabel : showLetterLabel)}
              </Text>
              <SymbolView
                name={expanded ? "chevron.up" : "chevron.down"}
                size={12}
                tintColor={ink}
                type="monochrome"
              />
            </Pressable>
          )}
        </View>
      </Card>
    </View>
  );
}

export function MobileSnoozeLetterSheet({
  time,
  onClose,
  onSend,
}: {
  time: string;
  onClose: () => void;
  onSend: (time: string, text: string) => void;
}) {
  const gt = useGT();
  const [customTime, setCustomTime] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [expired, setExpired] = useState(false);
  const selected = useRef(false);
  const delivery = customTime ?? time;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Android Back closes the in-window composer before leaving the thread list.
  useEffect(() => {
    if (delivery === "custom") return;
    const listener = BackHandler.addEventListener("hardwareBackPress", () => {
      onClose();
      return true;
    });
    return () => listener.remove();
  }, [delivery, onClose]);
  if (delivery === "custom")
    return (
      <CustomSnoozeSheet
        submitLabel={gt`Write a letter`}
        onSnooze={(value) => {
          selected.current = true;
          setCustomTime(value);
        }}
        onClose={() => {
          // The picker closes after both confirmation and cancellation.
          if (!selected.current) onClose();
        }}
      />
    );
  const send = () => {
    if (Date.parse(delivery) <= Date.now()) {
      setExpired(true);
      return;
    }
    if (text.trim()) {
      onSend(delivery, text.trim());
      onClose();
    }
  };
  // A native modal competes with the dismissing iOS date picker for its presenter.
  return (
    <OverlayPortal>
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior="padding"
        accessibilityViewIsModal
        onAccessibilityEscape={onClose}
      >
        <ScrollView
          contentContainerStyle={styles.container}
          keyboardShouldPersistTaps="handled"
          pointerEvents="box-none"
        >
          <Pressable style={StyleSheet.absoluteFill} accessible={false} onPress={onClose} />
          <View style={{ width: "100%", maxWidth: 480 }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={gt`Close`}
              hitSlop={8}
              style={styles.close}
              onPress={onClose}
            >
              <SymbolView name="xmark" size={15} tintColor="#333338" type="monochrome" />
            </Pressable>
            <Card
              time={delivery}
              action={{
                label: gt({ context: "verb, mails a snooze letter" })`Send`,
                disabled: expired || !text.trim(),
                onPress: send,
              }}
            >
              <View>
                <View pointerEvents="none" style={StyleSheet.absoluteFill}>
                  {[1, 2, 3].map((n) => (
                    <View key={n} style={styles.rule} />
                  ))}
                </View>
                <TextInput
                  multiline
                  autoFocus
                  maxLength={MAX_SNOOZE_NOTE_LENGTH}
                  placeholder={gt`Write a note to yourself…`}
                  placeholderTextColor="#777780"
                  style={[styles.body, styles.input]}
                  value={text}
                  onChangeText={setText}
                />
              </View>
              {expired ? (
                <Text
                  style={{ color: "#a52723" }}
                >{gt`That snooze time has passed. Choose another time.`}</Text>
              ) : null}
            </Card>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </OverlayPortal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: "#15182170" },
  container: { flexGrow: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  paper: { padding: 10 },
  compactPaper: { padding: 9 },
  main: { flex: 1 },
  double: { flexDirection: "row" },
  widePanel: { flexGrow: 1, justifyContent: "space-between" },
  stub: {
    width: 158,
    flexGrow: 1,
    justifyContent: "space-between",
    gap: 18,
    paddingHorizontal: 12,
  },
  moment: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 },
  status: { color: "#1a1a1c", fontSize: 13, fontWeight: "500", marginBottom: 4 },
  compactPanel: {
    borderWidth: 1,
    borderColor: "#a6a6b0",
    borderRadius: 6,
    paddingTop: 12,
    paddingHorizontal: 13,
    paddingBottom: 9,
    gap: 8,
  },
  heading: { columnGap: 9, rowGap: 2 },
  greeting: { fontSize: 14, lineHeight: 20, fontWeight: "600", color: "#1a1a1c" },
  delivery: { flexDirection: "row", alignItems: "center", gap: 4 },
  deliveryTime: {
    fontSize: 12,
    lineHeight: 20,
    color: "#5a5a60",
    flexShrink: 1,
    fontVariant: ["tabular-nums"],
  },
  footer: { marginTop: 2, paddingRight: 3 },
  compactSignature: { width: 61, height: 24 },
  more: {
    flexDirection: "row",
    gap: 4,
    alignItems: "center",
    alignSelf: "flex-start",
    minHeight: 28,
    marginTop: 3,
  },
  moreText: { fontSize: 13, fontWeight: "500", color: ink },
  measure: { position: "absolute", top: 0, left: 0, right: 0, opacity: 0 },
  hidden: { opacity: 0 },
  actionText: { fontSize: 14, fontWeight: "600", color: "#fff", flexShrink: 1 },
  slot: { minHeight: 49, alignItems: "center", justifyContent: "center" },
  compactSlot: {
    minHeight: 49,
    minWidth: 101,
    alignItems: "center",
    justifyContent: "center",
    maxWidth: "100%",
  },
  compactAction: { minHeight: 36, minWidth: 85, paddingHorizontal: 12 },
  waves: {
    position: "absolute",
    right: 104,
    top: 17,
    opacity: 0.48,
    transform: [{ rotate: "-8deg" }],
  },
  panel: { borderWidth: 1.5, borderColor: "#9c9ca2", borderRadius: 7, padding: 14, gap: 10 },
  rule: { height: 29, borderBottomColor: "#c6c6ce", borderBottomWidth: StyleSheet.hairlineWidth },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 8,
  },
  title: { fontSize: 17, fontWeight: "600", color: "#1a1a1c" },
  body: { color: "#1a1a1c" },
  input: {
    fontSize: 16,
    height: 87,
    lineHeight: 29,
    padding: 0,
    textAlignVertical: "top",
  },
  signature: { width: 72, height: 28, tintColor: "#1a1a1c" },
  stamp: {
    color: "#52525b",
    borderWidth: 1,
    borderColor: "#585860",
    borderRadius: 11,
    paddingHorizontal: 8,
    paddingVertical: 4,
    fontSize: 11,
    transform: [{ rotate: "-5deg" }],
  },
  clock: { fontSize: 22, fontWeight: "700", color: "#1a1a1c" },
  date: { fontSize: 13, color: "#56565c" },
  seal: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center" },
  received: {
    fontSize: 10,
    fontWeight: "700",
    color: "#247db1",
    borderColor: "#247db1",
    borderWidth: 1,
    borderRadius: 3,
    paddingHorizontal: 5,
    paddingVertical: 1,
    transform: [{ rotate: "-6deg" }],
  },
  action: {
    backgroundColor: "#1a1a1c",
    flexDirection: "row",
    gap: 6,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 40,
    minWidth: 96,
    borderRadius: 25,
    paddingHorizontal: 16,
  },
  close: {
    alignSelf: "flex-end",
    marginRight: -10,
    marginBottom: 12,
    width: 30,
    height: 30,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#fafafa",
    borderRadius: 15,
  },
});
