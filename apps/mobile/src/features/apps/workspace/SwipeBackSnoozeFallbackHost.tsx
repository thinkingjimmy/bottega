/**
 * [INPUT]: Active Home root flag and module-level PendingSwipeBackSnooze identity store.
 * [OUTPUT]: Fallback MobileSnoozeSheet mounted at the active Home root across all tabs if a native swipe-back pop already committed.
 * [POS]: Mounted once in WorkspaceRootScreen (iOS) and WorkspaceRootScreen.android (Android) so Threads, Space, PRs, and Issues all handle committed Snooze pops cleanly.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { useNavigationState } from "@react-navigation/native";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ServerConfig } from "@t3tools/contracts/server";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { useEffect } from "react";

import { useNowMinuteMs } from "../../../lib/clock";
import { appAtomRegistry } from "../../../state/atom-registry";
import { useServerConfigs } from "../../../state/entities";
import { environmentServerConfigsAtom } from "../../../state/server";
import { readEnvironmentScopeDenied } from "../../../state/session";
import { environmentThreadShells } from "../../../state/threads";
import { useThreadListActions } from "../../home/useThreadListActions";
import { MobileSnoozeSheet } from "./MobileSnoozeSheet";
import { resolvePendingSwipeBackSnoozeTargets } from "./swipeBackSnoozeFallback.logic";
import { quietGroupMemberShellsAtomFamily, useQuietGroupMemberShells } from "./ThreadGroupCapsule";
import {
  clearPendingSwipeBackSnooze,
  usePendingSwipeBackSnooze,
  type PendingSwipeBackSnooze,
} from "./ThreadSwipeBackTriageContext";

function canSnoozeMemberWithConfigs(
  member: EnvironmentThreadShell,
  serverConfigs: ReadonlyMap<EnvironmentId, ServerConfig>,
): boolean {
  return (
    !readEnvironmentScopeDenied(member.environmentId, AuthOrchestrationOperateScope) &&
    serverConfigs.get(member.environmentId)?.environment.capabilities.threadSnooze === true
  );
}

function ActiveSwipeBackSnoozeFallbackSheet(props: { readonly pending: PendingSwipeBackSnooze }) {
  const { pending } = props;
  const nowMs = useNowMinuteMs(true);
  const serverConfigs = useServerConfigs();
  const triage = useThreadListActions();
  const liveThread = useAtomValue(
    environmentThreadShells.quietThreadShellAtom({
      environmentId: pending.environmentId,
      threadId: pending.threadId,
    }),
  );
  const liveGroupMembers = useQuietGroupMemberShells(
    pending.kind === "group" ? pending.groupId : null,
  );

  const liveShells = pending.kind === "group" ? liveGroupMembers : liveThread ? [liveThread] : [];
  const targets = resolvePendingSwipeBackSnoozeTargets({
    pending,
    allShells: liveShells,
    now: new Date(nowMs).toISOString(),
    canOperateMember: (member) => canSnoozeMemberWithConfigs(member, serverConfigs),
  });
  const eligible = targets.length > 0;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- dismisses a stale handoff when the thread or group stops being snoozable before confirmation
  useEffect(() => {
    if (!eligible) {
      clearPendingSwipeBackSnooze(pending.id);
    }
  }, [eligible, pending.id]);

  if (!eligible) return null;

  return (
    <MobileSnoozeSheet
      key={pending.id}
      group={pending.kind === "group"}
      presets={serverConfigs.get(pending.environmentId)?.settings.snoozePresets}
      onSnooze={(time, note) => {
        // Re-evaluate visible membership, capability, and eligibility at confirmation time so
        // hidden, former, unsupported, or newly-blocked members are never partially snoozed.
        const freshConfigs = appAtomRegistry.get(environmentServerConfigsAtom);
        const freshShells =
          pending.kind === "group"
            ? appAtomRegistry.get(quietGroupMemberShellsAtomFamily(pending.groupId))
            : (() => {
                const shell = appAtomRegistry.get(
                  environmentThreadShells.quietThreadShellAtom({
                    environmentId: pending.environmentId,
                    threadId: pending.threadId,
                  }),
                );
                return shell ? [shell] : [];
              })();
        const freshTargets = resolvePendingSwipeBackSnoozeTargets({
          pending,
          allShells: freshShells,
          now: new Date().toISOString(),
          canOperateMember: (member) => canSnoozeMemberWithConfigs(member, freshConfigs),
        });
        if (freshTargets.length === 0) return;
        void Promise.all(freshTargets.map((thread) => triage.snoozeThread(thread, time, note)));
      }}
      onClose={() => clearPendingSwipeBackSnooze(pending.id)}
    />
  );
}

export function SwipeBackSnoozeFallbackHost(props: { readonly active: boolean }) {
  const pending = usePendingSwipeBackSnooze();
  const focusedRouteName = useNavigationState((state) => state?.routes[state.index]?.name ?? null);
  const isHomeFocused = focusedRouteName === "Home";
  const supersededByOtherRoute =
    props.active &&
    pending !== null &&
    focusedRouteName !== null &&
    focusedRouteName !== "Home" &&
    focusedRouteName !== "Thread";

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- drops an undelivered Home snooze handoff if navigation moves to an unrelated screen
  useEffect(() => {
    if (supersededByOtherRoute && pending !== null) {
      clearPendingSwipeBackSnooze(pending.id);
    }
  }, [pending, supersededByOtherRoute]);

  if (!props.active || !isHomeFocused || pending === null) return null;
  return <ActiveSwipeBackSnoozeFallbackSheet pending={pending} />;
}
