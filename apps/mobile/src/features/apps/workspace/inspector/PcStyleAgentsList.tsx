/**
 * [INPUT]: Cross-turn thread subagent overview, linked-thread reach, and agent open handler.
 * [OUTPUT]: PC-aligned borderless subagent list for iPad third-column inspector and iPhone full-screen Agents route.
 * [POS]: Replaces divider-heavy mobile subagent rows with PC's circular-avatar, two-line, rounded L-connector hierarchy.
 * [PROTOCOL]: Update this header when making changes.
 */

import { scopeProjectRef, scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  normalizeProviderAccentColor,
  resolveProviderInstanceDisplayName,
  shouldShowInstanceBadge,
} from "@t3tools/client-runtime/state/provider-instance-display";
import {
  resolveSubagentMetadata,
  subagentCardDetail,
  summarizeSubagentStatuses,
} from "@t3tools/client-runtime/state/subagent-display";
import {
  subagentThreadTarget,
  type SubagentThreadTarget,
  type ThreadSubagentOverviewRow,
  type ThreadSubagentsOverview,
} from "@t3tools/client-runtime/state/thread-subagents";
import { subagentRequest } from "@t3tools/client-runtime/state/threads";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import {
  isOrchestrationV2WorkActive,
  type OrchestrationV2Subagent,
} from "@t3tools/contracts/orchestrationV2";
import { deriveSubagentElapsedMs } from "@t3tools/shared/orchestrationTiming";
import * as DateTime from "effect/DateTime";
import { msg, part, plural, T, useGT, useMessages, Var } from "gt-react-native";
import { Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ProviderIcon, ProviderInstanceIcon } from "../../../../components/ProviderIcon";
import { RelativeTime } from "../../../../components/RelativeTime";
import { SymbolView } from "../../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../../components/ui/AppText";
import { cn } from "../../../../lib/cn";
import { useEnvironmentServerConfig, useProject, useThreadShell } from "../../../../state/entities";
import { useLinkedThreadReach } from "../../../../state/linkedThread";
import { SubagentStopButton } from "../../../threads/SubagentStopButton";
import { ThreadWorkflowGroup } from "../../../threads/ThreadWorkflowGroup";
import {
  resolveSubagentRowPresentation,
  type SubagentRowTone,
} from "../../../threads/threadAgentsPresentation";
import { useVisibleSecondClock } from "../../../threads/use-visible-second-clock";

type DisplaySubagent = Pick<
  OrchestrationV2Subagent,
  | "threadId"
  | "childThreadId"
  | "model"
  | "modelSelection"
  | "providerInstanceId"
  | "title"
  | "prompt"
  | "status"
  | "result"
> &
  Partial<Pick<OrchestrationV2Subagent, "driver" | "progress" | "remoteChild">>;

const DOT_TONE_CLASS = {
  working: "bg-adaptive-sky-600-400",
  attention: "bg-adaptive-amber-700-300",
  completed: "bg-adaptive-emerald-600-400",
  failed: "bg-adaptive-rose-600-400",
  stopped: "bg-foreground-muted",
} as const;

const TRAIL_TONE_CLASS = {
  working: "text-adaptive-sky-600-400",
  attention: "text-adaptive-amber-700-300",
  completed: "text-foreground-muted",
  failed: "text-adaptive-rose-600-400",
  stopped: "text-foreground-muted",
} as const;

function resolveDotTone(tone: SubagentRowTone, attention: boolean): keyof typeof DOT_TONE_CLASS {
  if (attention) return "attention";
  return tone;
}

export function PcStyleAgentsList(props: {
  readonly environmentId: EnvironmentId;
  readonly overview: ThreadSubagentsOverview;
  readonly onOpen: (child: SubagentThreadTarget, title: string | null) => void;
}) {
  const { environmentId, overview } = props;
  const insets = useSafeAreaInsets();
  const gt = useGT();
  const messages = useMessages();

  const reachSubagents = [
    ...overview.rows.flatMap((row) => (row.subagent === null ? [] : [row.subagent])),
    ...[...overview.workflowMemberDescendants.values()].flatMap((descendants) =>
      descendants.flatMap((row) => (row.subagent === null ? [] : [row.subagent])),
    ),
  ];
  const reach = useLinkedThreadReach(environmentId, reachSubagents);
  const hasLiveAgent = overview.liveCount > 0;

  if (overview.rows.length === 0) {
    return (
      <View className="flex-1 items-center justify-center gap-2 px-6">
        <SymbolView name="robot" size={24} tintColorClassName="accent-icon-subtle" />
        <Text className="text-center text-sm font-t3-medium text-foreground-muted">
          <T>No agents yet</T>
        </Text>
      </View>
    );
  }

  return (
    <View className="flex-1">
      <ScrollView
        nestedScrollEnabled
        className="flex-1"
        // UIKit must inset content beneath the floating translucent iOS header.
        contentInsetAdjustmentBehavior="automatic"
        contentContainerClassName="gap-0.5 px-2.5 pt-1.5 pb-4"
      >
        {overview.rows.map((row) =>
          row.workflowGroup !== null && row.subagent !== null ? (
            <ThreadWorkflowGroup
              key={row.key}
              borderless
              environmentId={environmentId}
              subagent={row.rawSubagent ?? row.subagent}
              group={row.workflowGroup}
              memberDescendants={overview.workflowMemberDescendants}
              renderDescendant={(descendant) => (
                <PcAgentRow
                  key={descendant.key}
                  environmentId={environmentId}
                  row={descendant}
                  depth={Math.min(descendant.depth + 1, 3)}
                  reach={reach}
                  tickSeconds={hasLiveAgent}
                  onOpen={props.onOpen}
                />
              )}
              onOpen={(threadId) => props.onOpen({ environmentId, threadId }, null)}
            />
          ) : (
            <PcAgentRow
              key={row.key}
              environmentId={environmentId}
              row={row}
              depth={row.depth}
              reach={reach}
              tickSeconds={hasLiveAgent}
              onOpen={props.onOpen}
            />
          ),
        )}
      </ScrollView>

      <View
        className="border-t border-border-subtle px-4 pt-2"
        style={{ paddingBottom: Math.max(insets.bottom, 10) }}
      >
        <Text numberOfLines={1} className="text-xs tabular-nums text-foreground-muted">
          {summarizeSubagentStatuses(overview.statuses, messages)}
          {" · "}
          {gt`${plural(
            { count: overview.totalCount },
            {
              one: part`${{ count: overview.totalCount }} subagent`,
              other: part`${{ count: overview.totalCount }} subagents`,
            },
          )}`}
        </Text>
      </View>
    </View>
  );
}

function PcAgentRow(props: {
  readonly environmentId: EnvironmentId;
  readonly row: ThreadSubagentOverviewRow;
  readonly depth: number;
  readonly reach: ReturnType<typeof useLinkedThreadReach>;
  readonly tickSeconds: boolean;
  readonly onOpen: (child: SubagentThreadTarget, title: string | null) => void;
}) {
  const { row } = props;
  const displaySubagent: DisplaySubagent | null =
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
  return <PcAgentRowContent {...props} displaySubagent={displaySubagent} />;
}

function PcAgentRowContent(props: {
  readonly environmentId: EnvironmentId;
  readonly row: ThreadSubagentOverviewRow;
  readonly depth: number;
  readonly reach: ReturnType<typeof useLinkedThreadReach>;
  readonly tickSeconds: boolean;
  readonly onOpen: (child: SubagentThreadTarget, title: string | null) => void;
  readonly displaySubagent: DisplaySubagent;
}) {
  const { row, reach, displaySubagent } = props;
  const gt = useGT();
  const messages = useMessages();

  const target: SubagentThreadTarget | null =
    row.subagent !== null
      ? subagentThreadTarget(row.subagent, props.environmentId, reach.ownConnection, reach.isLinked)
      : row.childThreadId !== null
        ? { environmentId: props.environmentId, threadId: row.childThreadId }
        : null;

  const presentation = resolveSubagentRowPresentation(displaySubagent, target !== null, messages);
  const attentionKind = row.childShell === null ? null : subagentRequest(row.childShell);
  const attentionLabel =
    attentionKind === "approval"
      ? gt`Needs approval`
      : attentionKind === "user_input"
        ? gt`Needs input`
        : null;
  const dotTone = resolveDotTone(presentation.tone, attentionLabel !== null);
  const clampedDepth = Math.min(props.depth, 3);
  const indentPadding = 10 + clampedDepth * 24;

  const config = useEnvironmentServerConfig(
    displaySubagent.remoteChild?.environmentId ?? props.environmentId,
  );
  const providers = (config?.providers ?? []).map((candidate) => {
    const rawConfig = config?.settings.providerInstances[candidate.instanceId]?.config;
    const instanceConfig =
      rawConfig !== null && typeof rawConfig === "object"
        ? (rawConfig as Readonly<Record<string, unknown>>)
        : null;
    const agentId = instanceConfig?.source === "local" ? undefined : instanceConfig?.agentId;
    return {
      ...candidate,
      driverKind: candidate.driver,
      accentColor: normalizeProviderAccentColor(candidate.accentColor),
      acpRegistryAgentId: typeof agentId === "string" ? agentId.trim() || undefined : undefined,
    };
  });
  const provider = providers.find(
    (candidate) => candidate.instanceId === displaySubagent.providerInstanceId,
  );
  const showBadge = provider !== undefined && shouldShowInstanceBadge(provider, providers);
  const driver =
    provider?.driver ??
    (displaySubagent.remoteChild === undefined ? displaySubagent.driver : undefined);

  const parent = useThreadShell(
    scopeThreadRef(props.environmentId, displaySubagent.threadId),
  )?.source;
  const child = useThreadShell(
    displaySubagent.childThreadId === null
      ? null
      : scopeThreadRef(props.environmentId, displaySubagent.childThreadId),
  )?.source;
  const parentProject = useProject(
    parent ? scopeProjectRef(props.environmentId, parent.projectId) : null,
  );
  const childProject = useProject(
    child ? scopeProjectRef(props.environmentId, child.projectId) : null,
  );
  const metadata = resolveSubagentMetadata(
    {
      model: displaySubagent.model,
      modelSelection: displaySubagent.modelSelection,
      provider,
      parentThread: parent,
      childThread: child,
      parentProject,
      childProject,
    },
    messages,
  );
  const modelLabel = metadata.modelSlug !== null ? metadata.modelLabel : null;
  const detailText = subagentCardDetail(
    presentation.detail ??
      (row.childShell?.latestVisibleMessage?.role === "assistant"
        ? row.childShell.latestVisibleMessage.text
        : null),
  );
  const metaText = [modelLabel, detailText].filter(Boolean).join(" · ");

  const elapsed = useRowElapsed(row, props.tickSeconds);
  const failed = row.status === "failed";
  const showStatusLabel = row.active || failed || attentionLabel !== null || elapsed === null;
  const updatedAtIso =
    !row.active && row.updatedAt !== null ? DateTime.formatIso(row.updatedAt) : null;

  const rowBody = (
    <View className="min-w-0 flex-1 flex-row items-center gap-3">
      {/* 28px circular provider avatar with bottom-right status dot matching PC ThreadSubagentsPanel */}
      <View className="relative h-7 w-7 shrink-0 items-center justify-center rounded-full border border-border bg-subtle">
        {showBadge ? (
          <ProviderInstanceIcon
            provider={provider.driver}
            iconUrl={provider.iconUrl}
            size={14}
            displayName={resolveProviderInstanceDisplayName(provider)}
            accentColor={provider.accentColor}
            showBadge
          />
        ) : driver === undefined ? (
          <SymbolView name="robot" size={13} tintColorClassName="accent-icon-muted" />
        ) : (
          <ProviderIcon provider={driver} iconUrl={provider?.iconUrl} size={14} />
        )}
        <View
          className={cn(
            "absolute -right-0.5 -bottom-0.5 h-2.5 w-2.5 rounded-full border-2 border-screen",
            DOT_TONE_CLASS[dotTone],
          )}
        />
      </View>

      <View className="min-w-0 flex-1 gap-0.5">
        <View className="flex-row items-center gap-1.5">
          <Text numberOfLines={1} className="min-w-0 shrink font-t3-medium text-sm text-foreground">
            {presentation.title}
          </Text>
          {row.childCount > 0 ? (
            <View className="shrink-0 flex-row items-center gap-0.5">
              <SymbolView
                name="arrow.triangle.branch"
                size={11}
                tintColorClassName="accent-icon-muted"
              />
              <Text className="text-xs tabular-nums text-foreground-muted">{row.childCount}</Text>
            </View>
          ) : null}
          {presentation.runsOn !== null ? (
            <Text numberOfLines={1} className="shrink text-xs text-foreground-muted">
              <T>
                on <Var>{presentation.runsOn}</Var>
              </T>
            </Text>
          ) : null}
          <View className="ml-auto shrink-0 flex-row items-center gap-1">
            {showStatusLabel ? (
              <Text
                className={cn(
                  "text-xs tabular-nums",
                  attentionLabel !== null && "font-t3-medium",
                  TRAIL_TONE_CLASS[dotTone],
                )}
              >
                {attentionLabel ?? presentation.statusLabel}
              </Text>
            ) : null}
            {elapsed !== null ? (
              <>
                {showStatusLabel ? (
                  <Text
                    accessibilityElementsHidden
                    importantForAccessibility="no"
                    className="text-xs text-foreground-muted"
                  >
                    ·
                  </Text>
                ) : null}
                <Text className="text-xs tabular-nums text-foreground-muted">{elapsed}</Text>
              </>
            ) : null}
          </View>
        </View>

        {metaText.length > 0 || updatedAtIso !== null ? (
          <View className="flex-row items-center gap-2">
            {metaText.length > 0 ? (
              <Text
                numberOfLines={1}
                className={cn(
                  "min-w-0 flex-1 text-xs",
                  failed ? "text-adaptive-rose-600-400" : "text-foreground-muted",
                )}
              >
                {metaText}
              </Text>
            ) : (
              <View className="flex-1" />
            )}
            {updatedAtIso !== null ? (
              <Text className="shrink-0 text-xs tabular-nums text-foreground-muted">
                <RelativeTime timestamp={updatedAtIso} />
              </Text>
            ) : null}
          </View>
        ) : null}
      </View>
    </View>
  );

  return (
    <View
      className="relative min-h-[54px] flex-row items-center gap-2 rounded-[10px] py-2 pr-2"
      style={{ paddingLeft: indentPadding }}
    >
      {clampedDepth > 0 ? (
        <View
          pointerEvents="none"
          className="absolute top-0 border-b border-l border-border/70"
          style={{
            left: 18 + (clampedDepth - 1) * 24,
            height: 27,
            width: 11,
            borderBottomLeftRadius: 5,
          }}
        />
      ) : null}
      {target === null ? (
        <View
          accessible
          className="min-w-0 flex-1"
          accessibilityHint={gt`Provider-managed agent. Its work appears in the transcript.`}
        >
          {rowBody}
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
          className="min-w-0 flex-1 rounded-lg active:opacity-70"
        >
          {rowBody}
        </Pressable>
      )}
      <SubagentStopButton
        compact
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

function formatCompactElapsed(durationMs: number, resolve: ReturnType<typeof useMessages>): string {
  const seconds = Math.max(0, Math.floor(durationMs / 1_000));
  if (seconds < 60) return resolve(msg`${{ seconds }}s`);
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return resolve(msg`${{ minutes }}m`);
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  return remainingMinutes > 0
    ? resolve(msg`${{ hours }}h ${{ minutes: remainingMinutes }}m`)
    : resolve(msg`${{ hours }}h`);
}

function useRowElapsed(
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
  return elapsedMs === null || elapsedMs === 0 ? null : formatCompactElapsed(elapsedMs, messages);
}
