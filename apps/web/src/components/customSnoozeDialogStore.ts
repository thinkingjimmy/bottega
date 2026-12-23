import { create } from "zustand";

// bottega: A note belongs to the same request as its wake time.
export type SnoozeChoice = { readonly snoozedUntil: string; readonly snoozeNote?: string };
type LetterRequest = {
  readonly timestampFormat: import("@t3tools/contracts/settings").TimestampFormat;
  readonly snoozedUntil?: string;
};
// bottega: Key each custom snooze request so a replacement from another window remounts DialogWindow and ignores stale completions.
export type CustomSnoozeRequest = {
  readonly id: number;
  // bottega: Without a preset, choose the date before writing.
  readonly letter?: LetterRequest;
  readonly resolve: (choice: SnoozeChoice | null) => void;
};
let nextRequestId = 0;

export const useCustomSnoozeRequest = create<{ request: CustomSnoozeRequest | null }>(() => ({
  request: null,
}));

// bottega: The same root dialog coordinates plain, custom and preset letter requests.
export function requestCustomSnooze(letter?: LetterRequest): Promise<SnoozeChoice | null> {
  useCustomSnoozeRequest.getState().request?.resolve(null);
  const id = ++nextRequestId;
  // bottega: Keep the pending time in the request, never the unfinished text.
  return new Promise((resolve) =>
    useCustomSnoozeRequest.setState({ request: { id, resolve, ...(letter ? { letter } : {}) } }),
  );
}

export function finishCustomSnooze(choice: SnoozeChoice | null, expected?: CustomSnoozeRequest) {
  const request = useCustomSnoozeRequest.getState().request;
  if (!request || (expected !== undefined && request !== expected)) return;
  useCustomSnoozeRequest.setState({ request: null });
  request.resolve(choice);
}
