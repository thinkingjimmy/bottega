/**
 * [INPUT]: Displayed times, the tapped control and any custom date or duration.
 * [OUTPUT]: The next sheet step or a direct snooze decision.
 * [POS]: Keeps selecting a delivery date separate from sending a letter.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  pickSnoozePreset,
  type CustomSnoozeInput,
} from "@t3tools/client-runtime/state/thread-settled";

export type SnoozeAction = "time" | "letter";

export type SnoozeStep =
  | { kind: "times" }
  | { kind: "custom"; action: SnoozeAction; initial?: CustomSnoozeInput }
  | { kind: "letter"; time: string; custom?: CustomSnoozeInput };

export function chooseSnooze(
  input: Parameters<typeof pickSnoozePreset>[0],
  action: SnoozeAction,
): SnoozeStep | { kind: "snooze"; time: string } | { kind: "expired" } {
  if (input.id === "custom") return { kind: "custom", action };
  const time = pickSnoozePreset(input)?.snoozedUntil;
  if (!time) return { kind: "expired" };
  return action === "letter" ? { kind: "letter", time } : { kind: "snooze", time };
}

export function previousSnoozeStep(step: SnoozeStep): SnoozeStep {
  return step.kind === "letter" && step.custom
    ? { kind: "custom", action: "letter", initial: step.custom }
    : { kind: "times" };
}
