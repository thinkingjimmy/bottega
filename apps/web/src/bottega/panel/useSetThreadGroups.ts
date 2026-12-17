/**
 * [INPUT]: Requested group edits or a confirmed removal, and all connected thread shells.
 * [OUTPUT]: Guarded group writes, per-change failure lists for dialog retries, the drop result, and a return target if the group dissolves.
 * [POS]: Shared web and desktop commands for the sidebar, workspace and thread menus.
 * [PROTOCOL]: Update this header when making changes.
 */
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import {
  applyThreadGroupChanges,
  type ThreadGroupChange,
  type ThreadGroupUpdate,
} from "@t3tools/client-runtime/state/thread-groups";
import { msg, useMessages } from "gt-react";

import { toastManager } from "~/components/ui/toast";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { environmentThreadShells, threadEnvironment } from "~/state/threads";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";
import { focusRemainingGroupMember } from "./groupWorkspaceFocus";

function useApplyThreadGroupUpdate() {
  const m = useMessages();
  const setGroup = useOrchestrationCommand(threadEnvironment.setGroup, { reportFailure: false });
  return async (update: ThreadGroupUpdate) => {
    const results = await applyThreadGroupChanges(
      update,
      () => appAtomRegistry.get(environmentThreadShells.groupMembershipShellsAtom),
      ({ thread, group }) =>
        setGroup({
          environmentId: thread.environmentId,
          input: { threadId: thread.id, group, expectedGroup: thread.group ?? null },
        }),
      focusRemainingGroupMember,
    );
    const failed = results.find((result) => result._tag === "Failure");
    if (failed) {
      toastManager.add({
        type: "error",
        title:
          results.length === 1
            ? m(msg("Failed to update the thread group"))
            : m(msg("Some threads could not be updated")),
        description:
          thrownErrorMessage(squashAtomCommandFailure(failed), m) ??
          m(msg("Check the connection and try again.")),
      });
    }
    return results;
  };
}

export function useSetThreadGroups() {
  const applyUpdate = useApplyThreadGroupUpdate();
  return async (update: ThreadGroupUpdate) => {
    const results = await applyUpdate(update);
    const failed = results.find((result) => result._tag === "Failure");
    if (!failed) return true;
    // A failed cleanup must not fly a successfully moved card back into the group.
    return !("removedBy" in update) && results.indexOf(failed) >= update.length;
  };
}

export function useSetThreadGroupsWithFailures() {
  const applyUpdate = useApplyThreadGroupUpdate();
  return async (changes: readonly ThreadGroupChange[]): Promise<readonly ThreadGroupChange[]> => {
    const results = await applyUpdate(changes);
    return changes.filter((_, index) => results[index]?._tag === "Failure");
  };
}

// Keep the caller's navigation guard alive until the last membership write settles.
export function useAfterThreadRemoval() {
  const setGroups = useSetThreadGroups();
  return (removal: Extract<ThreadGroupUpdate, { removedBy: string }>) =>
    async <Result extends { readonly _tag: "Success" | "Failure" }>(result: Result) => {
      if (result._tag === "Success" && removal.thread.group) await setGroups(removal);
      return result;
    };
}
