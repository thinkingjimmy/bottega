/**
 * [INPUT]: A row's snooze settings or a delivered letter and visit action.
 * [OUTPUT]: A native delivery-time chooser, postcard composer and inline receipt.
 * [POS]: Shared by phone and tablet rows and the conversation footer.
 * [PROTOCOL]: Update this header when making changes.
 */
import { isIndefiniteSnooze } from "@t3tools/client-runtime/state/thread-settled";
import { MAX_SNOOZE_NOTE_LENGTH, type SnoozeLetter } from "@t3tools/contracts/bottega";
import { DEFAULT_SNOOZE_PRESETS, type SnoozePresetSetting } from "@t3tools/contracts/settings";
import { msg, useGT } from "gt-react-native";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Defs, Line, Mask, Path, Rect, Svg } from "react-native-svg";
import {
  Image,
  KeyboardAvoidingView,
  BackHandler,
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
function Paper({ children }: { children: ReactNode }) {
  const id = useId().replace(/:/g, "");
  const holes = {
    stroke: "black",
    strokeWidth: 8,
    strokeDasharray: "0.1 14.9",
    strokeDashoffset: 7.5,
    strokeLinecap: "round" as const,
  };
  return (
    <View style={styles.paper}>
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        <Svg width="100%" height="100%">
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
}: {
  children: ReactNode;
  time: string;
  action: LetterAction;
  letter?: SnoozeLetter;
}) {
  const gt = useGT();
  const locale = useFormattingLocale();
  const date = new Date(time);
  const indefinite = isIndefiniteSnooze(time);
  const delivery = indefinite
    ? gt`On wake`
    : date.toLocaleDateString(locale, { month: "short", day: "numeric", weekday: "short" });
  const clock = indefinite
    ? gt`Manual`
    : date.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
  return (
    <View>
      <Paper>
        <View style={styles.panel}>
          <Text style={styles.title}>
            {letter ? gt`Back in your inbox` : gt`To my future self`}
          </Text>
          {children}
          <View style={styles.row}>
            <Image
              source={require("../../../../../web/src/bottega/sidebar/wordmark.png")}
              resizeMode="contain"
              style={styles.signature}
              accessible={false}
            />
            {letter ? (
              <Text style={styles.stamp}>
                {new Date(letter.sentAt).toLocaleString(locale, {
                  month: "short",
                  day: "numeric",
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </Text>
            ) : null}
          </View>
        </View>
      </Paper>
      <Paper>
        <View style={[styles.panel, styles.row]}>
          <View style={{ flexShrink: 1 }}>
            <Text style={styles.date}>{delivery}</Text>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Text style={styles.clock}>{clock}</Text>
              <SymbolView name="alarm" size={20} tintColor="#096da9" type="monochrome" />
            </View>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={action.label}
            disabled={action.disabled}
            accessibilityState={{ disabled: action.disabled }}
            onPress={action.onPress}
            style={({ pressed }) => [
              styles.action,
              { opacity: action.disabled ? 0.45 : pressed ? 0.7 : 1 },
            ]}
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
            <Text style={{ fontWeight: "600", color: "#fff" }}>{action.label}</Text>
          </Pressable>
        </View>
      </Paper>
    </View>
  );
}

export function MobileSnoozeLetterNotice({
  letter,
  time,
  action,
}: {
  letter: SnoozeLetter;
  time: string;
  action: LetterAction;
}) {
  const gt = useGT();
  const [expanded, setExpanded] = useState(false);
  const [long, setLong] = useState(false);
  return (
    <View style={{ marginBottom: 12 }}>
      <Card letter={letter} time={time} action={{ ...action, label: gt`Got it` }}>
        <View style={!expanded ? { maxHeight: 96, overflow: "hidden" } : undefined}>
          <Text
            selectable
            style={styles.body}
            onTextLayout={(event) => setLong(event.nativeEvent.lines.length > 4)}
          >
            {letter.text}
          </Text>
        </View>
        {long ? (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded }}
            hitSlop={8}
            onPress={() => setExpanded(!expanded)}
          >
            <Text style={styles.date}>{expanded ? gt`Show less` : gt`Show more`}</Text>
          </Pressable>
        ) : null}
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
  body: { color: "#1a1a1c", fontSize: 16, lineHeight: 24 },
  input: {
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
