import { createContext, use } from "react";

// bottega: Carry the active draft's selected project key so folder `+` matches even an empty composer.
export interface ActiveNewTask {
  readonly pendingKey: string | null;
  readonly projectKey?: string | null;
}

export const ActiveNewTaskContext = createContext<ActiveNewTask | null>(null);

export function useActiveNewTask() {
  return use(ActiveNewTaskContext);
}
