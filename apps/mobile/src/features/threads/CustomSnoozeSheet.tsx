// bottega: Keep the native picker inside the same sheet as the letter.
import { Button } from "../../components/ui/Button";
import { useCustomSnooze, type CustomSnoozeProps } from "../apps/workspace/useCustomSnooze";
import { DatePicker, Host, HStack, Picker, Text, VStack } from "@expo/ui/swift-ui";
import {
  clipped,
  font,
  datePickerStyle,
  environment,
  foregroundStyle,
  frame,
  labelsHidden,
  padding,
  pickerStyle,
  tag,
} from "@expo/ui/swift-ui/modifiers";
import { msg, useGT, useMessages } from "gt-react-native";
import { View } from "react-native";
import { useFormattingLocale } from "../../i18n/formattingLocale";
import { useAppearancePreferences } from "../settings/appearance/AppearancePreferencesProvider";

const durationAmounts = Array.from({ length: 99 }, (_, index) => index + 1);
const modes = [
  { value: "date", label: msg("Date and time") },
  { value: "duration", label: msg("Duration") },
] as const;
const units = [
  { value: "minutes", label: msg("Minutes") },
  { value: "hours", label: msg("Hours") },
  { value: "days", label: msg("Days") },
] as const;

// bottega: The parent preserves the confirmed value when returning from a letter.
export function CustomSnoozeSheet(props: CustomSnoozeProps) {
  const gt = useGT();
  const m = useMessages();
  const locale = useFormattingLocale();
  const {
    mode,
    setMode,
    date,
    setDate,
    amount,
    setAmount,
    unit,
    setUnit,
    error,
    setError,
    submit,
  } = useCustomSnooze(props);
  const { themeVariables: colors, themeAppearance } = useAppearancePreferences();
  const updateDate = (value: Date) => {
    setDate(value);
    setError(null);
  };

  // bottega: Inline presentation avoids stacking a popover over a form sheet.
  return (
    <View className="w-full max-w-[480px] gap-4 self-center">
      <Host
        matchContents={{ vertical: true }}
        colorScheme={themeAppearance}
        seedColor={colors["--color-primary"]}
        style={{ width: "100%" }}
      >
        <VStack
          spacing={16}
          modifiers={[padding({ vertical: 12 }), foregroundStyle(colors["--color-foreground"])]}
        >
          <Picker
            label={gt`Snooze mode`}
            selection={mode}
            onSelectionChange={(value: typeof mode) => {
              setMode(value);
              setError(null);
            }}
            modifiers={[pickerStyle("segmented")]}
          >
            {modes.map((option) => (
              <Text key={option.value} modifiers={[tag(option.value)]}>
                {m(option.label)}
              </Text>
            ))}
          </Picker>
          {mode === "date" ? (
            <DatePicker
              title={gt`Snooze until`}
              selection={date}
              displayedComponents={["date", "hourAndMinute"]}
              onDateChange={updateDate}
              modifiers={[
                datePickerStyle("wheel"),
                environment({ key: "locale", value: locale }),
                labelsHidden(),
                frame({ maxWidth: Infinity, minHeight: 180, maxHeight: 180 }),
              ]}
            />
          ) : (
            <HStack spacing={0}>
              <Picker
                label={gt`Duration amount`}
                selection={amount}
                onSelectionChange={(value: number) => {
                  setAmount(value);
                  setError(null);
                }}
                modifiers={[
                  pickerStyle("wheel"),
                  labelsHidden(),
                  frame({ minWidth: 0, maxWidth: Infinity, minHeight: 180, maxHeight: 180 }),
                  clipped(),
                ]}
              >
                {durationAmounts.map((value) => (
                  <Text
                    key={value}
                    modifiers={[tag(value), foregroundStyle(colors["--color-foreground"])]}
                  >
                    {String(value)}
                  </Text>
                ))}
              </Picker>
              <Picker
                label={gt`Duration unit`}
                selection={unit}
                onSelectionChange={(value: typeof unit) => {
                  setUnit(value);
                  setError(null);
                }}
                modifiers={[
                  pickerStyle("wheel"),
                  labelsHidden(),
                  frame({ minWidth: 0, maxWidth: Infinity, minHeight: 180, maxHeight: 180 }),
                  clipped(),
                ]}
              >
                {units.map((option) => (
                  <Text
                    key={option.value}
                    modifiers={[tag(option.value), foregroundStyle(colors["--color-foreground"])]}
                  >
                    {m(option.label)}
                  </Text>
                ))}
              </Picker>
            </HStack>
          )}
          {error ? (
            <Text
              modifiers={[
                font({ textStyle: "footnote" }),
                foregroundStyle(colors["--color-danger-foreground"]),
              ]}
            >
              {error}
            </Text>
          ) : null}
        </VStack>
      </Host>
      <Button fullWidth tone="contrast" label={props.submitLabel} onPress={submit} />
    </View>
  );
}
