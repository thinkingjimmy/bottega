import type { ThreadListStatus } from "./threadList";

export function shouldRecedeThreadRow(_input: {
  readonly status: ThreadListStatus;
  readonly selected: boolean;
}): boolean {
  // bottega: Keep running single threads at full title contrast to match group rows.
  return false;
}
