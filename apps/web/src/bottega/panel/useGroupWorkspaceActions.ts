/**
 * [INPUT]: All group members, their layout, and the current keyboard focus.
 * [OUTPUT]: Shelf and conversation commands, including the result of removing a member by drag or menu.
 * [POS]: Shared group operations, independent of individual ChatView lifetimes.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import { threadGroupDestinations } from "@t3tools/client-runtime/state/thread-groups";
import { AuthOrchestrationOperateScope, AuthTerminalOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedProjectRef, ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ThreadGroup } from "@t3tools/contracts/orchestrationV2";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { useGT, useMessages } from "gt-react";
import { recallCheckoutIsRepo } from "~/components/ChatView.logic";
import { useSnoozeWakeClock } from "~/components/Sidebar.logic";
import type { SnoozeChoice } from "~/components/customSnoozeDialogStore";
import {
  openThreadGroupDialog,
  ungrouped,
  useSetThreadGroups,
} from "~/components/ThreadGroupDialog";
import { stackedThreadToast, toastManager } from "~/components/ui/toast";
import { useNewThreadHandler } from "~/hooks/useHandleNewThread";
import { useClientSettings } from "~/hooks/useSettings";
import { useThreadActions } from "~/hooks/useThreadActions";
import { planAdvanceToNextThread } from "~/advanceToNextThread";
import {
  readEnvironmentServerConfigLoaded,
  readEnvironmentThreadGroupsEnabled,
} from "~/state/entities";
import { environmentSummaries } from "~/state/presentation";
import { environmentProjects } from "~/state/projects";
import { readEnvironmentScope, useEnvironmentsWithScope } from "~/state/session";
import { threadTriagePermitted } from "~/state/use-orchestration-command";

import { resolveMultiColumnGroupActionTargets } from "~/bottega/sidebar/multiColumnSidebarGroups.logic";

import { useMultiColumnGroupTargetActions } from "./multiColumnTargetSurface";
import {
  buildMultiColumnGroupCheckoutTargets,
  getMultiColumnGroupLayoutSnapshot,
  parseGroupThreadColumnKey,
  planCloseGroupThreadInLayout,
  planSettleGroupThreadInLayout,
  setMultiColumnGroupLayout,
  type MultiColumnGroupWorkspaceContext,
  type MultiColumnGroupLayoutRecord,
} from "./multiColumnGroupWorkspace.logic";

export function useGroupWorkspaceActions(input: {
  group: ThreadGroup;
  members: readonly EnvironmentThreadShell[];
  focusedThreadRef: ScopedThreadRef;
  layout: MultiColumnGroupLayoutRecord;
  openGroupThreadByRef: (ref: ScopedThreadRef) => void;
  clearMaximize: () => void;
}) {
  const {
    group: activeGroup,
    members: groupMembers,
    focusedThreadRef,
    layout,
    openGroupThreadByRef,
    clearMaximize,
  } = input;
  const groupId = activeGroup.id;
  const gt = useGT();
  const messages = useMessages();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const tools = useMultiColumnGroupTargetActions();
  const projects = useAtomValue(environmentProjects.projectsAtom);
  const connectedEnvironmentIds = useAtomValue(environmentSummaries.connectedEnvironmentIdsAtom);
  const environmentIdentities = useAtomValue(environmentSummaries.identitiesAtom);
  const uniqueGroupEnvironments = [
    ...new Set(groupMembers.map((member) => member.environmentId)),
  ].map((environmentId) => ({ environmentId }));
  const operableEnvironments = useEnvironmentsWithScope(
    uniqueGroupEnvironments,
    AuthOrchestrationOperateScope,
  );
  const snoozeClockMs = useSnoozeWakeClock(groupMembers);
  const snoozeNow = new Date(snoozeClockMs).toISOString();

  const {
    settleThread,
    unsettleThread,
    pinThread,
    confirmAndUnpinThread,
    requestThreadGroupUnpinConfirmation,
    snoozeThread,
    unsnoozeThread,
  } = useThreadActions();
  const setThreadGroups = useSetThreadGroups();

  const handleNewThread = useNewThreadHandler();
  const settleCardThread = (targetRef: ScopedThreadRef) => {
    const currentLayout = getMultiColumnGroupLayoutSnapshot(groupId) ?? layout;
    const planned = planSettleGroupThreadInLayout({
      layout: currentLayout,
      settledThreadRef: targetRef,
      members: groupMembers,
    });
    clearMaximize();
    setMultiColumnGroupLayout(groupId, planned.nextLayout);
    const advanceAfterWholeGroupSettle = planned.isLastActiveThread
      ? planAdvanceToNextThread(targetRef)
      : null;
    void settleThread(targetRef).then((result) => {
      if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
        // Restore prior layout on failure so the thread is not silently hidden.
        setMultiColumnGroupLayout(groupId, currentLayout);
        toastManager.add(
          stackedThreadToast({
            type: "error",
            title: gt`Failed to settle thread`,
            description:
              thrownErrorMessage(squashAtomCommandFailure(result), messages) ??
              gt`An error occurred.`,
          }),
        );
      } else if (result._tag === "Success") {
        advanceAfterWholeGroupSettle?.();
      }
    });
  };

  const reopenCardThread = (targetRef: ScopedThreadRef) => {
    void unsettleThread(targetRef).then((result) => {
      if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
        toastManager.add(
          stackedThreadToast({
            type: "error",
            title: gt`Failed to un-settle thread`,
            description:
              thrownErrorMessage(squashAtomCommandFailure(result), messages) ??
              gt`An error occurred.`,
          }),
        );
      }
    });
  };

  const closeCardThread = (targetRef: ScopedThreadRef) => {
    const currentLayout = getMultiColumnGroupLayoutSnapshot(groupId) ?? layout;
    const next = planCloseGroupThreadInLayout(currentLayout, targetRef);
    if (!next) return;
    clearMaximize();
    setMultiColumnGroupLayout(groupId, next);
  };

  const removeCardThreadFromGroup = (targetRef: ScopedThreadRef) => {
    const member =
      groupMembers.find(
        (candidate) =>
          candidate.environmentId === targetRef.environmentId &&
          candidate.id === targetRef.threadId,
      ) ?? null;
    return member ? setThreadGroups(ungrouped([member])) : Promise.resolve(false);
  };
  const visibleThreadKeys = new Set(
    layout.visibleColumnKeys.flatMap((key) => {
      const ref = parseGroupThreadColumnKey(key);
      return ref ? [scopedThreadKey(ref)] : [];
    }),
  );
  const projectByKey = new Map<string, EnvironmentProject>(
    projects.map((project) => [`${project.environmentId}:${project.id}`, project]),
  );
  const environmentLabelById = new Map<EnvironmentId, string>(
    environmentIdentities.map((identity) => [identity.environmentId, identity.label]),
  );

  const canEdit =
    groupMembers.length > 0 &&
    groupMembers.every((member) => operableEnvironments.has(member.environmentId));
  const canSettle =
    groupMembers.length > 0 &&
    groupMembers.every((member) => threadTriagePermitted(member.environmentId));
  const canPin =
    canEdit &&
    groupMembers.every((member) => readEnvironmentServerConfigLoaded(member.environmentId));

  const isSettled =
    groupMembers.length > 0 && groupMembers.every((member) => member.settledOverride === "settled");
  const hasActiveMember = groupMembers.some(
    (member) =>
      member.settledOverride !== "settled" && !effectiveSnoozed(member, { now: snoozeNow }),
  );
  const isSnoozed =
    !isSettled &&
    !hasActiveMember &&
    groupMembers.some(
      (member) =>
        member.settledOverride !== "settled" && effectiveSnoozed(member, { now: snoozeNow }),
    );
  const isPinned = !isSettled && groupMembers.some((member) => member.pinnedAt != null);
  const groupSection = isSettled
    ? ("settled" as const)
    : isPinned
      ? ("pinned" as const)
      : isSnoozed
        ? ("snoozed" as const)
        : ("active" as const);
  const groupActionTargets = resolveMultiColumnGroupActionTargets(
    { section: groupSection, members: groupMembers },
    snoozeNow,
  );

  const checkoutTargets = buildMultiColumnGroupCheckoutTargets({
    members: groupMembers,
    focusedThreadRef,
    projectByKey,
    terminalHidden: isHidden("terminal"),
    canOperateTerminal: (envId) => readEnvironmentScope(envId, AuthTerminalOperateScope),
    isCheckoutGitRepo: recallCheckoutIsRepo,
  });

  const groupContext: MultiColumnGroupWorkspaceContext = {
    group: activeGroup,
    members: groupMembers,
    visibleThreadKeys,
    closedMemberKeys: layout.closedMemberKeys ?? [],
    focusedThreadRef,
    canEdit,
    canPin,
    canSettle,
    isPinned,
    isSettled,
    isSnoozed,
    timestampFormat,
    snoozeNow,
    checkoutTargets,
    newThreadDestinations: () =>
      threadGroupDestinations({
        members: groupMembers,
        projectLabel: (projectRef) => {
          const key = `${projectRef.environmentId}:${projectRef.projectId}`;
          const project = projectByKey.get(key);
          return project &&
            project.archivedAt == null &&
            connectedEnvironmentIds.includes(projectRef.environmentId) &&
            readEnvironmentThreadGroupsEnabled(projectRef.environmentId) &&
            readEnvironmentScope(projectRef.environmentId, AuthOrchestrationOperateScope)
            ? project.title
            : null;
        },
        environmentLabel: (envId) => environmentLabelById.get(envId) ?? null,
      }),
    onNewThread: (projectRef: ScopedProjectRef) => {
      void handleNewThread(projectRef, { group: activeGroup });
    },
    onPinGroup: () => {
      if (!canPin) return;
      if (isPinned) {
        const confirmation = requestThreadGroupUnpinConfirmation(activeGroup.name);
        for (const member of groupActionTargets.unpin) {
          void confirmAndUnpinThread(scopeThreadRef(member.environmentId, member.id), confirmation);
        }
      } else {
        for (const member of [...groupActionTargets.pin].toReversed()) {
          void pinThread(scopeThreadRef(member.environmentId, member.id));
        }
      }
    },
    onSettleGroup: () => {
      if (!canSettle) return;
      if (isSettled) {
        for (const member of groupActionTargets.reopen) {
          reopenCardThread(scopeThreadRef(member.environmentId, member.id));
        }
      } else {
        const advance = planAdvanceToNextThread(focusedThreadRef);
        void Promise.all(
          groupActionTargets.settle.map((member) =>
            settleThread(scopeThreadRef(member.environmentId, member.id)),
          ),
        ).then((results) => {
          if (results.every((result) => result._tag === "Success")) advance?.();
        });
      }
    },
    onSnoozeGroup: (choice: SnoozeChoice) => {
      if (!canSettle) return;
      for (const member of groupActionTargets.snooze) {
        void snoozeThread(
          scopeThreadRef(member.environmentId, member.id),
          choice.snoozedUntil,
          choice.snoozeNote,
        );
      }
    },
    onWakeGroup: () => {
      if (!canSettle) return;
      for (const member of groupActionTargets.wake) {
        void unsnoozeThread(scopeThreadRef(member.environmentId, member.id));
      }
    },
    onEditGroup: (action: "rename" | "dissolve") => {
      if (!canEdit) return;
      openThreadGroupDialog({
        kind: action,
        group: activeGroup,
        threads: groupMembers,
      });
    },
    onOpenGroupThread: (thread: EnvironmentThreadShell) => {
      openGroupThreadByRef(scopeThreadRef(thread.environmentId, thread.id));
    },
    onCloseGroupThread: (thread: EnvironmentThreadShell) => {
      closeCardThread(scopeThreadRef(thread.environmentId, thread.id));
    },
    onSettleGroupThread: (thread: EnvironmentThreadShell) => {
      settleCardThread(scopeThreadRef(thread.environmentId, thread.id));
    },
    onReopenGroupThread: (thread: EnvironmentThreadShell) => {
      reopenCardThread(scopeThreadRef(thread.environmentId, thread.id));
    },
    onRemoveGroupThread: (thread: EnvironmentThreadShell) => {
      void removeCardThreadFromGroup(scopeThreadRef(thread.environmentId, thread.id));
    },

    onAddFilesForThread: (target) => {
      clearMaximize();
      tools.onAddFilesForThread(target);
    },
    onAddDiffForThread: (target) => {
      clearMaximize();
      tools.onAddDiffForThread(target);
    },
    onAddTerminalForThread: (target) => {
      clearMaximize();
      tools.onAddTerminalForThread(target);
    },
  };
  return {
    groupContext,
    closeCardThread,
    settleCardThread,
    reopenCardThread,
    removeCardThreadFromGroup,
  };
}
