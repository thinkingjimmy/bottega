/**
 * [INPUT]: Saved agent projections, descendant thread shells, linked-thread reach, and agent open actions.
 * [OUTPUT]: Cross-turn subagent overview hook, reusable agent list, standalone Agents route, and inspector pane.
 * [POS]: Shows a thread's subagents across turns in the third-column inspector or full-screen phone route.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomMount, useAtomValue } from "@effect/atom-react";
import { useFormattingLocale } from "../../i18n/formattingLocale";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import {
  deriveThreadSubagentsOverview,
  hasAnyThreadSubagents,
  type SubagentThreadTarget,
  type ThreadSubagentOverviewRow,
  type ThreadSubagentsOverview,
} from "@t3tools/client-runtime/state/thread-subagents";
import { threadFamilyRead } from "@t3tools/client-runtime/state/threads";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  isOrchestrationV2WorkActive,
  type OrchestrationV2ThreadProjection,
  type OrchestrationV2ThreadShell,
} from "@t3tools/contracts/orchestrationV2";
import { deriveSubagentElapsedMs } from "@t3tools/shared/orchestrationTiming";
import { formatDuration, formatLiveDuration } from "@t3tools/shared/orchestrationTimingCopy";
import { StackActions, useNavigation, type StaticScreenProps } from "@react-navigation/native";
import * as DateTime from "effect/DateTime";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import * as Haptics from "expo-haptics";
import { useGT, useMessages } from "gt-react-native";
import { use } from "react";
import { View } from "react-native";

import { AppBar } from "../../components/ui/AppBar";
import { ScreenContent } from "../../components/ui/ScreenContent";
import {
  environmentThreadDetails,
  environmentThreadShells,
  threadFamilies,
} from "../../state/threads";
// bottega: Render mobile subagents in Bottega's PC-aligned borderless style.
import { PcStyleAgentsList } from "../apps/workspace/inspector/PcStyleAgentsList";
import { InspectorSheetContext } from "../layout/workspace-inspector-sheet";
import { useOpenThreadInspector } from "./thread-inspector-navigation";
import { useVisibleElapsedClock } from "./use-visible-second-clock";
import { useOpenLinkedThreadRead } from "./useOpenLinkedThread";

type AgentsTarget = { readonly environmentId: EnvironmentId; readonly threadId: ThreadId };

type ThreadAgentsSheetProps = StaticScreenProps<AgentsTarget> & {
  readonly presentation?: "sheet" | "inspector";
};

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
const NO_FAMILY_READ_ATOM = Atom.make(AsyncResult.initial());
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

// bottega: Expose cross-turn subagent overview for both the Agents list and the third-column surface launcher.
export function useThreadSubagentsOverview(
  target: AgentsTarget,
  scope: "badge" | "sheet" = "sheet",
): ThreadSubagentsOverview {
  const messages = useMessages();
  useMountThreadFamily(target, scope);
  const familyReadState = threadFamilyRead(
    useAtomValue(threadFamilies.familyAtom(target.environmentId, target.threadId)),
  );
  const subagentsSource = useAtomValue(environmentThreadDetails.subagentsSourceAtom(target));
  const descendantShells = useAtomValue(environmentThreadShells.descendantSubagentsAtom(target));
  return deriveThreadSubagentsOverview({
    currentThreadId: target.threadId,
    projection: subagentsSource,
    shells: descendantShells,
    childShellsComplete: familyReadState === "settled",
    resolve: messages,
  });
}
export function useThreadHasSubagents(target: AgentsTarget | null): boolean {
  useMountThreadFamily(target, "badge");
  const familySettled = useAtomValue(
    target === null
      ? NO_FAMILY_READ_ATOM
      : threadFamilies.familyAtom(target.environmentId, target.threadId),
    (result) => threadFamilyRead(result) === "settled",
  );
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
    childShellsComplete: familySettled,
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
        {/* bottega: Keep Android inspector Agents header and body flat on bg-screen without 28dp ScreenContent corners. */}
        <AppBar title={gt`Agents`} androidSurface="screen" hideBottomBorder />
        <ScreenContent surface="screen" insetHorizontal={false} cornerRadius={0}>
          <ThreadAgentsList target={target} onOpen={openChildThread} />
        </ScreenContent>
      </View>
    );
  }

  return (
    <View collapsable={false} className="flex-1 bg-screen">
      {/* bottega: Present Agents as a flat full-page route on phones without Android's 28dp ScreenContent card corners. */}
      <AppBar
        title={gt`Agents`}
        onBack={() => navigation.goBack()}
        androidSurface="screen"
        hideBottomBorder
      />
      <ScreenContent surface="screen" insetHorizontal={false} cornerRadius={0}>
        <ThreadAgentsList target={target} onOpen={openChildThread} />
      </ScreenContent>
    </View>
  );
}

// bottega: A full-page phone route and a wide inspector pane share the same PC-aligned cross-turn agent list.
export function ThreadAgentsList(props: {
  readonly target: AgentsTarget;
  readonly onOpen: (child: SubagentThreadTarget, title: string | null) => void;
}) {
  const overview = useThreadSubagentsOverview(props.target, "sheet");
  const handleOpen = (child: SubagentThreadTarget, title: string | null = null) => {
    void Haptics.selectionAsync();
    props.onOpen(child, title);
  };
  return (
    <PcStyleAgentsList
      environmentId={props.target.environmentId}
      overview={overview}
      onOpen={handleOpen}
    />
  );
}
export function useSubagentElapsed(
  environmentId: EnvironmentId,
  timing: Pick<ThreadSubagentOverviewRow, "status" | "startedAt" | "completedAt">,
  tickSeconds: boolean,
): string | null {
  const running = isOrchestrationV2WorkActive(timing.status);
  const nowMs = useVisibleElapsedClock(
    environmentId,
    tickSeconds && running && timing.startedAt ? DateTime.toEpochMillis(timing.startedAt) : null,
  );
  const messages = useMessages();
  const locale = useFormattingLocale();
  const elapsedMs = deriveSubagentElapsedMs(
    {
      status: timing.status,
      startedAt: timing.startedAt === null ? null : DateTime.formatIso(timing.startedAt),
      completedAt: timing.completedAt === null ? null : DateTime.formatIso(timing.completedAt),
    },
    nowMs,
  );
  if (elapsedMs === null || (!running && elapsedMs === 0)) return null;
  return running
    ? formatLiveDuration(elapsedMs, messages, locale)
    : formatDuration(elapsedMs, messages);
}
