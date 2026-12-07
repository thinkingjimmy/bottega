import { create } from "zustand";

export type SnoozeChoice = { readonly snoozedUntil: string };
// bottega: Key each custom snooze request so a replacement from another window remounts DialogWindow and ignores stale completions.
export type CustomSnoozeRequest = {
  readonly id: number;
  readonly resolve: (choice: SnoozeChoice | null) => void;
};
let nextRequestId = 0;

export const useCustomSnoozeRequest = create<{ request: CustomSnoozeRequest | null }>(() => ({
  request: null,
}));

export function requestCustomSnooze(): Promise<SnoozeChoice | null> {
  useCustomSnoozeRequest.getState().request?.resolve(null);
  const id = ++nextRequestId;
  return new Promise((resolve) => useCustomSnoozeRequest.setState({ request: { id, resolve } }));
}

export function finishCustomSnooze(choice: SnoozeChoice | null, expected?: CustomSnoozeRequest) {
  const request = useCustomSnoozeRequest.getState().request;
  if (!request || (expected !== undefined && request !== expected)) return;
  useCustomSnoozeRequest.setState({ request: null });
  request.resolve(choice);
}
