/**
 * [INPUT]: Saved agent projections, descendant thread shells, linked-thread reach, and agent open actions.
 * [OUTPUT]: The reusable cross-turn agent list, standalone Agents route, and inspector pane.
 * [POS]: Shows a thread's subagents across turns in the third-column inspector or full-screen phone route.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomMount, useAtomValue } from "@effect/atom-react";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import {
  deriveThreadSubagentsOverview,
  hasAnyThreadSubagents,
  subagentThreadTarget,
  type SubagentThreadTarget,
  type ThreadSubagentOverviewRow,
  type ThreadTurnSubagents,
} from "@t3tools/client-runtime/state/thread-subagents";
import {
  isOrchestrationV2WorkActive,
  type EnvironmentId,
  type OrchestrationV2ThreadProjection,
  type OrchestrationV2ThreadShell,
  type ThreadId,
} from "@t3tools/contracts";
import { deriveSubagentElapsedMs } from "@t3tools/shared/orchestrationTiming";
import { formatDuration } from "@t3tools/shared/orchestrationTimingCopy";
import { StackActions, useNavigation, type StaticScreenProps } from "@react-navigation/native";
import * as DateTime from "effect/DateTime";
import { Atom } from "effect/reactivity";
import * as Haptics from "expo-haptics";
import { T, useGT, useMessages } from "gt-react-native";
import { use } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppBar } from "../../components/ui/AppBar";
import { AppText as Text } from "../../components/ui/AppText";
import {
  environmentThreadDetails,
  environmentThreadShells,
  threadFamilies,
} from "../../state/threads";
import { InspectorSheetContext } from "../layout/workspace-inspector-sheet";
import { SubagentRow } from "./SubagentRow";
import { useVisibleSecondClock } from "./use-visible-second-clock";
import { SubagentStopButton } from "./SubagentStopButton";
import { ThreadWorkflowGroup } from "./ThreadWorkflowGroup";
import { ScreenContent } from "../../components/ui/ScreenContent";
import { useLinkedThreadReach } from "../../state/linkedThread";

import { useOpenThreadInspector } from "./thread-inspector-navigation";
import { useOpenLinkedThreadRead } from "./useOpenLinkedThread";

type AgentsTarget = { readonly environmentId: EnvironmentId; readonly threadId: ThreadId };

type ThreadAgentsSheetProps = StaticScreenProps<AgentsTarget> & {
  readonly presentation?: "sheet" | "inspector";
};

const EMPTY_TURN_SUBAGENTS_ATOM = Atom.make<ThreadTurnSubagents | null>(null).pipe(
  Atom.withLabel("mobile-thread-turn-subagents:empty"),
);
const EMPTY_SUBAGENTS_SOURCE_ATOM = Atom.make<Pick<
  OrchestrationV2ThreadProjection,
  "runs" | "subagents"
> | null>(null).pipe(Atom.withLabel("mobile-thread-subagents-source:empty"));
const EMPTY_DESCENDANT_SUBAGENTS_ATOM = Atom.make<ReadonlyArray<OrchestrationV2ThreadShell>>(
  [],
).pipe(Atom.withLabel("mobile-thread-descendant-subagents:empty"));
const EMPTY_THREAD_SHELL_ATOM = Atom.make<EnvironmentThreadShell | null>(null).pipe(
  Atom.withLabel("mobile-thread-running-subagents:empty"),
);
const NO_FAMILY_MOUNT_ATOM = Atom.make(null).pipe(
  Atom.withLabel("mobile-thread-family-mount:empty"),
);

function useMountThreadFamily(target: AgentsTarget | null, scope: "badge" | "sheet"): void {
  useAtomMount(
    target === null
      ? NO_FAMILY_MOUNT_ATOM
      : threadFamilies.mountAtom(target.environmentId, target.threadId, scope),
  );
}

export function useThreadTurnSubagents(target: AgentsTarget | null): ThreadTurnSubagents | null {
  return useAtomValue(
    target === null
      ? EMPTY_TURN_SUBAGENTS_ATOM
      : environmentThreadDetails.turnSubagentsAtom(target),
  );
}

export function useThreadHasSubagents(target: AgentsTarget | null): boolean {
  useMountThreadFamily(target, "badge");
  const subagentsSource = useAtomValue(
    target === null
      ? EMPTY_SUBAGENTS_SOURCE_ATOM
      : environmentThreadDetails.subagentsSourceAtom(target),
  );
  const descendantShells = useAtomValue(
    target === null
      ? EMPTY_DESCENDANT_SUBAGENTS_ATOM
      : environmentThreadShells.descendantSubagentsAtom(target),
  );
  const hasRunningSubagent = useAtomValue(
    target === null
      ? EMPTY_THREAD_SHELL_ATOM
      : environmentThreadShells.quietThreadShellAtom(target),
    (shell) => (shell?.runningSubagentCount ?? 0) > 0,
  );
  if (target === null) return false;
  if (hasRunningSubagent) return true;
  return hasAnyThreadSubagents({
    currentThreadId: target.threadId,
    projection: subagentsSource,
    shells: descendantShells,
  });
}

export function ThreadAgentsSheet(props: ThreadAgentsSheetProps) {
  const target = props.route.params;
  const isInspector = props.presentation === "inspector";
  const navigation = useNavigation();
  const openInspector = useOpenThreadInspector();
  const openLinkedRead = useOpenLinkedThreadRead();
  const closeInspectorSheet = use(InspectorSheetContext);
  const gt = useGT();

  const openChildThread = (child: SubagentThreadTarget, title: string | null = null) => {
    void Haptics.selectionAsync();
    if (child.linked !== undefined) {
      if (closeInspectorSheet !== null) {
        closeInspectorSheet(() =>
          openLinkedRead(child, child.linked!, title, {
            source: target,
            replace: false,
            fromAgents: true,
          }),
        );
        return;
      }
      // bottega: Keep the full-page Agents route below read-only linked thread sheets.
      openLinkedRead(child, child.linked, title, {
        source: target,
        replace: false,
        fromAgents: true,
      });
      return;
    }
    if (
      closeInspectorSheet === null &&
      openInspector(target, {
        type: "thread",
        environmentId: child.environmentId,
        threadId: child.threadId,
        fromAgents: true,
      })
    ) {
      return;
    }
    if (closeInspectorSheet !== null) {
      closeInspectorSheet(() =>
        navigation.dispatch(
          StackActions.push("Thread", {
            environmentId: child.environmentId,
            threadId: child.threadId,
          }),
        ),
      );
      return;
    }
    // bottega: ThreadAgents is a pushed page, so push the child thread above it so Back returns here.
    navigation.dispatch(
      StackActions.push("Thread", {
        environmentId: child.environmentId,
        threadId: child.threadId,
      }),
    );
  };

  if (isInspector) {
    return (
      <View collapsable={false} className="flex-1 bg-screen" testID="thread-inspector-agents">
        <AppBar title={gt`Agents`} hideBottomBorder />
        <ScreenContent insetHorizontal={false}>
          <ThreadAgentsList target={target} onOpen={openChildThread} />
        </ScreenContent>
      </View>
    );
  }

  return (
    <View collapsable={false} className="flex-1 bg-screen">
      {/* bottega: Present Agents as a native full-page route on phones instead of a half sheet. */}
      <AppBar title={gt`Agents`} onBack={() => navigation.goBack()} hideBottomBorder />
      <ScreenContent>
        <ThreadAgentsList target={target} onOpen={openChildThread} />
      </ScreenContent>
    </View>
  );
}

// bottega: A full-page phone route and a wide inspector pane share the same cross-turn agent list.
export function ThreadAgentsList(props: {
  readonly target: AgentsTarget;
  readonly onOpen: (child: SubagentThreadTarget, title: string | null) => void;
}) {
  const { target } = props;
  const insets = useSafeAreaInsets();
  const messages = useMessages();

  useMountThreadFamily(target, "sheet");

  const subagentsSource = useAtomValue(environmentThreadDetails.subagentsSourceAtom(target));
  const descendantShells = useAtomValue(environmentThreadShells.descendantSubagentsAtom(target));
  const overview = deriveThreadSubagentsOverview({
    currentThreadId: target.threadId,
    projection: subagentsSource,
    shells: descendantShells,
    resolve: messages,
  });
  const reachSubagents = [
    ...overview.rows.flatMap((row) => (row.subagent === null ? [] : [row.subagent])),
    ...[...overview.workflowMemberDescendants.values()].flatMap((descendants) =>
      descendants.flatMap((row) => (row.subagent === null ? [] : [row.subagent])),
    ),
  ];
  const reach = useLinkedThreadReach(target.environmentId, reachSubagents);
  const hasLiveAgent = overview.liveCount > 0;
  const openChildThread = (child: SubagentThreadTarget, title: string | null = null) => {
    void Haptics.selectionAsync();
    props.onOpen(child, title);
  };

  const renderOverviewRow = (row: ThreadSubagentOverviewRow) => (
    <View
      key={row.key}
      className="border-b border-border"
      style={row.depth > 0 ? { paddingLeft: Math.min(row.depth, 4) * 16 } : undefined}
    >
      <AgentRow
        row={row}
        environmentId={target.environmentId}
        reach={reach}
        tickSeconds={hasLiveAgent}
        onOpen={openChildThread}
      />
    </View>
  );

  return (
    <ScrollView
      nestedScrollEnabled
      className="flex-1"
      // UIKit must inset content beneath the floating translucent iOS header.
      contentInsetAdjustmentBehavior="automatic"
      contentContainerClassName="px-5 pb-6"
      contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 16) + 8 }}
    >
      {overview.rows.length === 0 ? (
        <Text className="pt-6 text-center text-sm text-foreground-muted">
          <T>No agents yet</T>
        </Text>
      ) : (
        overview.rows.map((row) =>
          row.workflowGroup !== null && row.subagent !== null ? (
            <ThreadWorkflowGroup
              key={row.key}
              environmentId={target.environmentId}
              subagent={row.rawSubagent ?? row.subagent}
              group={row.workflowGroup}
              memberDescendants={overview.workflowMemberDescendants}
              renderDescendant={(descendant) => (
                <View
                  key={descendant.key}
                  className="border-t border-border-subtle px-4"
                  style={{ paddingLeft: 16 + Math.min(descendant.depth, 4) * 14 }}
                >
                  <AgentRow
                    row={descendant}
                    environmentId={target.environmentId}
                    reach={reach}
                    tickSeconds={hasLiveAgent}
                    onOpen={openChildThread}
                  />
                </View>
              )}
              onOpen={(threadId) =>
                openChildThread({ environmentId: target.environmentId, threadId })
              }
            />
          ) : (
            renderOverviewRow(row)
          ),
        )
      )}
    </ScrollView>
  );
}

function AgentRow(props: {
  readonly environmentId: EnvironmentId;
  readonly row: ThreadSubagentOverviewRow;
  readonly reach: ReturnType<typeof useLinkedThreadReach>;
  readonly tickSeconds: boolean;
  readonly onOpen: (child: SubagentThreadTarget, title: string | null) => void;
}) {
  const { row, reach } = props;
  const gt = useGT();
  const displaySubagent =
    row.subagent ??
    (row.childShell !== null
      ? {
          threadId: row.parentThreadId,
          childThreadId: row.childThreadId,
          model: row.childShell.modelSelection.model,
          modelSelection: row.childShell.modelSelection,
          providerInstanceId: row.childShell.providerInstanceId,
          title: row.childShell.title || null,
          prompt: "",
          status: row.status,
          result: null,
        }
      : null);
  if (displaySubagent === null) return null;

  const target: SubagentThreadTarget | null =
    row.subagent !== null
      ? subagentThreadTarget(row.subagent, props.environmentId, reach.ownConnection, reach.isLinked)
      : row.childThreadId !== null
        ? { environmentId: props.environmentId, threadId: row.childThreadId }
        : null;

  const rowView = (
    <View className="flex-row items-stretch py-3.5">
      {row.depth > 0 ? <View className="mr-3 w-px bg-border" /> : null}
      <View className="min-w-0 flex-1">
        <SubagentRow
          environmentId={props.environmentId}
          subagent={displaySubagent}
          canOpenRemote={target !== null}
          elapsed={<AgentElapsed row={row} tickSeconds={props.tickSeconds} />}
        />
      </View>
    </View>
  );

  const content =
    target === null ? (
      <View
        accessible
        className="min-w-0 flex-1"
        accessibilityHint={gt`Provider-managed agent. Its work appears in the transcript.`}
      >
        {rowView}
      </View>
    ) : (
      <Pressable
        accessibilityRole="link"
        accessibilityHint={
          target.linked === undefined
            ? gt`Opens this agent's thread`
            : gt`Opens a read-only view of this agent's thread on ${{ label: target.linked.label }}`
        }
        onPress={() => props.onOpen(target, displaySubagent.title)}
        className="min-w-0 flex-1 active:opacity-70"
      >
        {rowView}
      </Pressable>
    );

  return (
    <View className="flex-row items-center">
      {content}
      <SubagentStopButton
        environmentId={props.environmentId}
        subagent={row.rawSubagent ?? row.subagent}
        childThreadId={row.childThreadId}
        childShell={row.childShell}
        active={row.active}
        stopTarget={row.stopTarget}
      />
    </View>
  );
}

function AgentElapsed(props: {
  readonly row: Pick<ThreadSubagentOverviewRow, "status" | "startedAt" | "completedAt">;
  readonly tickSeconds: boolean;
}) {
  const elapsed = useSubagentElapsed(props.row, props.tickSeconds);
  return elapsed === null ? null : (
    <Text className="shrink-0 text-xs tabular-nums text-foreground-muted">{elapsed}</Text>
  );
}

function useSubagentElapsed(
  timing: Pick<ThreadSubagentOverviewRow, "status" | "startedAt" | "completedAt">,
  tickSeconds: boolean,
): string | null {
  const running = isOrchestrationV2WorkActive(timing.status);
  const nowMs = useVisibleSecondClock(tickSeconds && running);
  const messages = useMessages();
  const elapsedMs = deriveSubagentElapsedMs(
    {
      status: timing.status,
      startedAt: timing.startedAt === null ? null : DateTime.formatIso(timing.startedAt),
      completedAt: timing.completedAt === null ? null : DateTime.formatIso(timing.completedAt),
    },
    nowMs,
  );
  return elapsedMs === null || elapsedMs === 0 ? null : formatDuration(elapsedMs, messages);
}
