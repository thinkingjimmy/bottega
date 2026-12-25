// bottega: App editing starts a normal thread with a targeted built-in skill; grouped drafts preserve their target ThreadGroup.
import type { ThreadGroup } from "@t3tools/contracts/orchestrationV2";
import type { AppEditIntent } from "../apps/composerSkills";

export type NewTaskDraftRouteParams = {
  readonly requestId?: string;
  readonly environmentId?: string | string[];
  readonly projectId?: string | string[];
  readonly branch?: string | null;
  readonly worktreePath?: string | null;
  readonly title?: string | string[];
  readonly cloning?: string | string[];
  readonly draftId?: string | string[];
  readonly incomingShareId?: string | string[];
  readonly appEdit?: AppEditIntent | undefined;
  /** The group the new thread joins, when the draft starts from a group heading. */
  readonly group?: ThreadGroup | undefined;
};

export function isDraftThreadRoute(
  route:
    | {
        readonly name: string;
        readonly params?: object;
      }
    | undefined,
) {
  return (
    route?.name === "Thread" && Boolean((route.params as { draft?: unknown } | undefined)?.draft)
  );
}

export function submittedThreadParams(environmentId: string, threadId: string) {
  return { draft: undefined, environmentId, threadId };
}

export function draftRouteIdentity(draft: NewTaskDraftRouteParams): string {
  const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);
  return JSON.stringify([
    draft.requestId,
    first(draft.draftId),
    first(draft.environmentId),
    first(draft.projectId),
    draft.branch ?? null,
    draft.worktreePath ?? null,
    first(draft.incomingShareId),
    // bottega: Distinguish drafts started inside different thread groups.
    ...(draft.group ? [draft.group.id] : []),
  ]);
}
