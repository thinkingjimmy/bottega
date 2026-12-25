/**
 * [INPUT]: A controlled snooze draft or a delivered letter and visit action.
 * [OUTPUT]: A postcard editor and inline receipt.
 * [POS]: Shared by the mobile snooze sheet and the conversation history.
 * [PROTOCOL]: Update this header when making changes.
 */
import { isIndefiniteSnooze } from "@t3tools/client-runtime/state/thread-settled";
import { MAX_SNOOZE_NOTE_LENGTH, type SnoozeLetter } from "@t3tools/contracts/bottega";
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
import { useGT, useMessages } from "gt-react-native";
import { useId, useState, type ReactNode } from "react";
import Animated, { Keyframe, ReduceMotion } from "react-native-reanimated";
import { Defs, Ellipse, Line, Mask, Path, Rect, Svg, Text as SvgText } from "react-native-svg";
import { Image, Platform, Pressable, StyleSheet, TextInput, View } from "react-native";
import { AppText as Text } from "../../../components/ui/AppText";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { Button } from "../../../components/ui/Button";
import { useFormattingLocale } from "../../../i18n/formattingLocale";
import { useScaledTextRole } from "../../settings/appearance/useScaledTextRole";
import { LetterTimes } from "./LetterTimes";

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
  color = "#f4f4f8",
  compact,
  main,
}: {
  children: ReactNode;
  color?: string;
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
          <Rect width="100%" height="100%" fill={color} mask={`url(#${id})`} />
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
  letter: SnoozeLetter;
  compact?: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const locale = useFormattingLocale();
  const date = new Date(time);
  const sent = new Date(letter.sentAt);
  const indefinite = isIndefiniteSnooze(time);
  const delivery = indefinite
    ? gt`On wake`
    : date.toLocaleDateString(locale, { month: "short", day: "numeric", weekday: "short" });
  const clock = indefinite
    ? gt`Manual`
    : date.toLocaleTimeString(locale, { hour: compact ? "numeric" : "2-digit", minute: "2-digit" });
  const mark = (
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
        compact ? styles.compactSlot : styles.slot,
        { opacity: action.disabled ? 0.45 : pressed ? 0.7 : 1 },
      ]}
    >
      <View
        aria-hidden={!!action.stamp}
        style={[styles.action, compact && styles.compactAction, !!action.stamp && styles.hidden]}
      >
        <SymbolView name="checkmark" size={15} tintColor="#fff" type="monochrome" />
        <Text style={styles.actionText}>{action.label}</Text>
      </View>
      {action.stamp && (
        <View style={styles.seal} pointerEvents="none">
          {action.stamp}
        </View>
      )}
    </Pressable>
  );
  const wide = !compact;
  return (
    <View style={wide && styles.double}>
      <Paper compact={compact} main={wide}>
        <View style={[styles.panel, compact && styles.compactPanel, wide && styles.widePanel]}>
          <View style={[styles.row, styles.heading]}>
            <Text style={compact ? styles.greeting : styles.title}>
              {m(letterTitle(sent, date, locale))}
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
      {wide && (
        <Paper>
          <View style={[styles.panel, styles.stub]}>
            <View>
              <Text style={styles.status}>{gt`Back in your inbox`}</Text>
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

export function MobileSnoozeLetterEditor(props: {
  readonly time: string;
  readonly text: string;
  readonly disabled: boolean;
  readonly onChangeText: (text: string) => void;
  readonly onSend: () => void;
}) {
  const gt = useGT();
  const locale = useFormattingLocale();
  const date = new Date(props.time);
  const delivery = isIndefiniteSnooze(props.time)
    ? gt`On wake`
    : date.toLocaleString(locale, {
        month: "short",
        day: "numeric",
        weekday: "short",
        hour: "numeric",
        minute: "2-digit",
      });
  return (
    <View className="w-full max-w-[480px] gap-4 self-center">
      <Paper color="#fff">
        <View style={[styles.panel, styles.compactPanel]}>
          <Text style={styles.title}>{gt`To my future self`}</Text>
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
              value={props.text}
              onChangeText={props.onChangeText}
            />
          </View>
          <View style={[styles.row, styles.footer]}>
            <Image
              source={require("../../../../../web/src/bottega/sidebar/wordmark.png")}
              resizeMode="contain"
              style={[styles.signature, styles.compactSignature]}
              accessible={false}
            />
            <View style={styles.delivery}>
              <SymbolView name="clock" size={15} tintColor={ink} type="monochrome" />
              <Text style={[styles.deliveryTime, { color: ink }]}>{delivery}</Text>
            </View>
          </View>
        </View>
      </Paper>
      <Button
        label={gt({ context: "verb, mails a snooze letter" })`Send`}
        tone="contrast"
        fullWidth
        icon="paperplane"
        disabled={props.disabled || !props.text.trim()}
        onPress={props.onSend}
      />
    </View>
  );
}

const styles = StyleSheet.create({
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
});
