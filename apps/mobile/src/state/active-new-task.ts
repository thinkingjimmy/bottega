import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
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

// Its own context, so a reader of the id alone skips the new-task flow's other changes.
export const ActiveNewTaskEnvironmentContext = createContext<EnvironmentId | null>(null);

/** The machine the active new-task draft would start on, or null with no active draft. */
export function useActiveNewTaskEnvironmentId() {
  return use(ActiveNewTaskEnvironmentContext);
}
