/**
 * [INPUT]: The last confirmed custom date or duration and a delivery callback.
 * [OUTPUT]: Editable picker values, validation and submission for a custom snooze.
 * [POS]: Shared state for the native iOS and Android pickers inside the snooze sheet.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  localSnoozeDate,
  localSnoozeTime,
  resolveCustomSnooze,
  type CustomSnoozeInput,
} from "@t3tools/client-runtime/state/thread-settled";
import { useGT } from "gt-react-native";
import { useState } from "react";

export interface CustomSnoozeProps {
  readonly initial: CustomSnoozeInput | undefined;
  readonly submitLabel: string;
  readonly onSnooze: (time: string, input: CustomSnoozeInput) => void;
}

export function useCustomSnooze({ initial, onSnooze }: CustomSnoozeProps) {
  const gt = useGT();
  const [mode, setMode] = useState<CustomSnoozeInput["mode"]>(initial?.mode ?? "date");
  const [date, setDate] = useState(() =>
    initial?.mode === "date"
      ? new Date(`${initial.date}T${initial.time}:00`)
      : new Date(Date.now() + 3_600_000),
  );
  const [amount, setAmount] = useState(initial?.mode === "duration" ? Number(initial.amount) : 2);
  const [unit, setUnit] = useState(initial?.mode === "duration" ? initial.unit : "hours");
  const [error, setError] = useState<string | null>(null);

  const submit = () => {
    const input: CustomSnoozeInput =
      mode === "date"
        ? { mode, date: localSnoozeDate(date), time: localSnoozeTime(date) }
        : { mode, amount: String(amount), unit };
    const time = resolveCustomSnooze(input, new Date());
    if (!time) {
      setError(
        mode === "date"
          ? gt`Choose a date and time in the future.`
          : gt`Enter a positive duration.`,
      );
      return;
    }
    onSnooze(time, input);
  };

  return {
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
  };
}
