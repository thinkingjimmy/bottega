/**
 * [INPUT]: Mobile thread shell, row variant, host availability issue, and environment/thread atoms.
 * [OUTPUT]: Hooks resolving unified sync presentation for thread rows and host indicators for draft/unsent rows.
 * [POS]: Keeps Bottega's sync-state atom subscriptions and rules out of inherited thread-list-items.tsx.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import {
  normalizeConnectionRowStatus,
  type EnvironmentListIssue,
} from "@t3tools/client-runtime/bottega/environment-availability";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";

import { environmentPresentations } from "../../../state/presentation";
import { staleThreadRowEnvironmentIdsAtom, threadEnvironment } from "../../../state/threads";
import { resolveThreadListRowStatus } from "../../threads/threadList";
import type { MobileRowHostIndicator } from "./ThreadRowConnectionIndicator";
import {
  resolvePendingRowEnvironmentIndicator,
  resolveThreadRowSyncPresentation,
  type ThreadRowSyncPresentation,
} from "./threadRowSyncState.logic";

export interface ThreadRowSyncState extends ThreadRowSyncPresentation {
  readonly pendingSync: boolean;
}

export function usePendingRowEnvironmentIndicator(
  environmentId: EnvironmentId,
  environmentAvailability?: EnvironmentListIssue | undefined,
): MobileRowHostIndicator | null {
  const awaitingApproval = useAtomValue(
    environmentPresentations.presentationAtom(environmentId),
    (presentation) => presentation?.connection.awaitingApproval === true,
  );
  return resolvePendingRowEnvironmentIndicator({
    environmentAvailability,
    awaitingApproval,
  });
}

export function useThreadRowSyncPresentation(input: {
  readonly thread: EnvironmentThreadShell;
  readonly variant: "card" | "slim";
  readonly environmentAvailability?: EnvironmentListIssue | undefined;
}): ThreadRowSyncState {
  const baseStatus = normalizeConnectionRowStatus(
    resolveThreadListRowStatus(input.thread),
    input.environmentAvailability,
  );
  const staleEnvironment = useAtomValue(staleThreadRowEnvironmentIdsAtom, (ids) =>
    ids.has(input.thread.environmentId),
  );
  const awaitingApproval = useAtomValue(
    environmentPresentations.presentationAtom(input.thread.environmentId),
    (presentation) => presentation?.connection.awaitingApproval === true,
  );
  const pendingSync = useAtomValue(
    threadEnvironment.pendingSyncAtom(input.thread.environmentId),
    (threads) => threads.has(input.thread.id),
  );
  return {
    ...resolveThreadRowSyncPresentation({
      variant: input.variant,
      baseStatus,
      environmentAvailability: input.environmentAvailability,
      awaitingApproval,
      staleEnvironment,
      pendingSync,
    }),
    pendingSync,
  };
}
