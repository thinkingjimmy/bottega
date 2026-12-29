/**
 * [INPUT]: The originating thread or group, its snooze settings, and a scheduling callback.
 * [OUTPUT]: A single sheet for picking a time, choosing a custom date and writing a private note.
 * [POS]: Shared by list swipes, context menus and conversation headers on mobile.
 * [PROTOCOL]: Update this header when making changes.
 */
import IconMailPlus from "@tabler/icons-react-native/IconMailPlus";
import {
  resolveSnoozePresets,
  type SnoozePreset,
} from "@t3tools/client-runtime/state/thread-settled";
import { DEFAULT_SNOOZE_PRESETS, type SnoozePresetSetting } from "@t3tools/contracts/settings";
import { useGT, useMessages } from "gt-react-native";
import { useState } from "react";
import { Platform, Pressable, StyleSheet, useWindowDimensions, View } from "react-native";

import { AppText } from "../../../components/ui/AppText";
import { Sheet } from "../../../components/ui/Sheet";
import { SheetScrollView } from "../../../components/ui/SheetScrollView";
import { useControlTheme } from "../../../components/ui/useControlTheme";
import { useFormattingLocale } from "../../../i18n/formattingLocale";
import { CustomSnoozeSheet } from "../../threads/CustomSnoozeSheet";
import { threadListMinute } from "../../threads/threadList";
import { useIosAgentSheetSurface } from "./iosAgentSheetTheme";
import { MobileSnoozeLetterEditor } from "./MobileSnoozeLetter";
import {
  chooseSnooze,
  previousSnoozeStep,
  type SnoozeAction,
  type SnoozeStep,
} from "./mobileSnooze.logic";

export interface SnoozeConfirmContext {
  readonly returnHome: boolean;
}

interface SnoozeOptions {
  readonly group?: boolean;
  readonly presets: readonly SnoozePresetSetting[] | undefined;
  readonly shown?: readonly SnoozePreset[] | undefined;
  readonly shownMinute?: string | undefined;
  readonly onSnooze: (time: string, note?: string, context?: SnoozeConfirmContext) => void;
}

// List cells and headers can switch recipients without unmounting.
export function useMobileSnooze(key: string | null) {
  const [pending, setPending] = useState<{
    readonly owner: string;
    readonly returnHome: boolean;
  } | null>(null);
  if (pending !== null && pending.owner !== key) setPending(null);
  return {
    open: (options?: { readonly returnHome?: boolean }) => {
      if (key === null) return;
      setPending({ owner: key, returnHome: options?.returnHome === true });
    },
    sheet: (options: SnoozeOptions) =>
      pending !== null && pending.owner === key ? (
        <MobileSnoozeSheet
          key={pending.owner}
          {...options}
          onSnooze={(time, note) =>
            options.onSnooze(time, note, { returnHome: pending.returnHome })
          }
          onClose={() => setPending(null)}
        />
      ) : null,
  };
}

export function MobileSnoozeSheet(props: SnoozeOptions & { onClose: () => void }) {
  const gt = useGT();
  const m = useMessages();
  const locale = useFormattingLocale();
  const { height } = useWindowDimensions();
  const [step, setStep] = useState<SnoozeStep>({ kind: "times" });
  const [draft, setDraft] = useState("");
  const [expired, setExpired] = useState(false);
  const [open, setOpen] = useState(true);
  const presets = props.presets ?? DEFAULT_SNOOZE_PRESETS;
  const currentTimes = (now: Date) => resolveSnoozePresets(now, { presets, locale }, m);
  // Unchanged list rows can keep an earlier minute. Refresh once when the sheet opens.
  const [shown, setShown] = useState(() => {
    const now = new Date();
    return props.shown && props.shownMinute === threadListMinute(now.toISOString())
      ? props.shown
      : currentTimes(now);
  });
  // Android shows the full month in place of the compact iOS date wheel.
  const sheetHeight =
    Platform.OS === "android" && step.kind === "custom" ? 810 : 140 + 52 * (shown.length + 1);
  const title = props.group ? gt`Snooze group` : gt({ context: "verb, thread action" })`Snooze`;

  const schedule = (time: string, note?: string) => {
    if (!open) return;
    if (Date.parse(time) <= Date.now()) {
      setExpired(true);
      return;
    }
    setOpen(false);
    props.onSnooze(time, note);
  };
  const back = () => {
    setExpired(false);
    const previous = previousSnoozeStep(step);
    if (previous.kind === "times") setShown(currentTimes(new Date()));
    setStep(previous);
  };
  const pick = (id: string, action: SnoozeAction) => {
    const next = chooseSnooze({ id, shown, presets, now: new Date(), resolve: m, locale }, action);
    if (next.kind === "expired") {
      setExpired(true);
      setShown(currentTimes(new Date()));
    } else if (next.kind === "snooze") {
      schedule(next.time);
    } else {
      setExpired(false);
      setStep(next);
    }
  };
  return (
    <Sheet
      title={
        step.kind === "times"
          ? title
          : step.kind === "custom"
            ? gt`Custom snooze`
            : gt`Write to your future self`
      }
      headerStyle="centered-close"
      surfaceTone="grouped"
      initialDetent={Math.min(0.88, Math.max(0.48, sheetHeight / height))}
      open={open}
      onClose={props.onClose}
      onBack={step.kind === "times" ? undefined : back}
    >
      <SheetScrollView
        key={step.kind}
        className="flex-1"
        contentContainerClassName="px-4 pt-2"
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        nestedScrollEnabled
      >
        {expired && (
          <AppText textRole="footnote" className="mb-2 text-danger-foreground">
            {gt`That snooze time has passed. Choose another time.`}
          </AppText>
        )}
        {step.kind === "times" ? (
          <SnoozeTimes shown={shown} pick={pick} />
        ) : step.kind === "custom" ? (
          <CustomSnoozeSheet
            initial={step.initial}
            submitLabel={step.action === "letter" ? gt`Write a letter` : title}
            onSnooze={(time, custom) => {
              if (step.action === "letter") setStep({ kind: "letter", time, custom });
              else schedule(time);
            }}
          />
        ) : (
          <MobileSnoozeLetterEditor
            time={step.time}
            text={draft}
            onChangeText={setDraft}
            disabled={!open || expired}
            onSend={() => schedule(step.time, draft.trim())}
          />
        )}
      </SheetScrollView>
    </Sheet>
  );
}

function SnoozeTimes({
  shown,
  pick,
}: {
  shown: readonly SnoozePreset[];
  pick: (id: string, action: SnoozeAction) => void;
}) {
  const gt = useGT();
  const surface = useIosAgentSheetSurface();
  const { colors } = useControlTheme();
  const rows = [
    ...shown,
    { id: "custom", label: gt({ context: "custom snooze time" })`Custom…`, whenLabel: "" },
  ];
  return (
    <View
      className="w-full max-w-[540px] self-center overflow-hidden rounded-[20px]"
      style={{ backgroundColor: surface.cardBg }}
    >
      {rows.map(({ id, label, whenLabel }, index) => {
        const time = [label, whenLabel].filter(Boolean).join(" · ");
        return (
          <View key={id}>
            {index > 0 && (
              <View
                className="mx-4"
                style={{
                  height: StyleSheet.hairlineWidth,
                  backgroundColor: surface.separatorColor,
                }}
              />
            )}
            <View className="min-h-[52px] flex-row items-stretch">
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={time}
                onPress={() => pick(id, "time")}
                className="flex-1 flex-row items-center gap-2 py-3 pl-4 pr-3"
                style={({ pressed }) => pressed && { backgroundColor: surface.pressedBg }}
              >
                <AppText textRole="body" className="flex-1">
                  {label}
                </AppText>
                {!!whenLabel && (
                  <AppText
                    textRole="footnote"
                    className="max-w-[52%] text-right tabular-nums text-foreground-muted"
                  >
                    {whenLabel}
                  </AppText>
                )}
              </Pressable>
              <View
                className="h-5 self-center"
                style={{
                  width: StyleSheet.hairlineWidth,
                  backgroundColor: surface.separatorColor,
                }}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={gt`Write a letter · ${{ time }}`}
                onPress={() => pick(id, "letter")}
                className="w-[56px] items-center justify-center"
                style={({ pressed }) => pressed && { backgroundColor: surface.pressedBg }}
              >
                <IconMailPlus
                  size={22}
                  strokeWidth={1.65}
                  color={colors["--color-foreground-secondary"]}
                />
              </Pressable>
            </View>
          </View>
        );
      })}
    </View>
  );
}
