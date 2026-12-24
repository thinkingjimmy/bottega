/**
 * [INPUT]: Workflow subagent record, derived workflow phases/members, descendant map, and thread open handler.
 * [OUTPUT]: PC-aligned borderless workflow group and expandable phase/member rows for mobile Agents lists.
 * [POS]: Companion to PcStyleAgentsList in Bottega's workspace inspector module, delegated from inherited ThreadWorkflowGroup.
 * [PROTOCOL]: Update this header when making changes.
 */

import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  isActiveSubagentStatus,
  type RuntimeSubagent,
  type SubagentWorkflowGroup,
} from "@t3tools/client-runtime/state/subagentRuntime";
import type { ThreadSubagentOverviewRow } from "@t3tools/client-runtime/state/thread-subagents";
import { ThreadId, type EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2Subagent } from "@t3tools/contracts/orchestrationV2";
import type { ServerProvider } from "@t3tools/contracts/server";
import { deriveSubagentElapsedMs } from "@t3tools/shared/orchestrationTiming";
import { msg, part, plural, T, useGT, useMessages } from "gt-react-native";
import { Fragment, useState, type ReactNode } from "react";
import { ScrollView, View } from "react-native";

import { ProviderIcon } from "../../../../components/ProviderIcon";
import { SymbolView, type AppSymbolName } from "../../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../../components/ui/AppText";
import { Chip } from "../../../../components/ui/Chip";
import { RowPressable } from "../../../../components/ui/RowPressable";
import { cn } from "../../../../lib/cn";
import { useEnvironmentServerConfig, useThreadShell } from "../../../../state/entities";
import { SUBAGENT_TONE_TEXT_CLASS } from "../../../threads/SubagentStatusDot";
import { SubagentStopButton } from "../../../threads/SubagentStopButton";
import {
  nextWorkflowSelection,
  resolveSubagentRowPresentation,
  workflowMemberDetail,
  workflowMemberMetadata,
  workflowRail,
  type SubagentRowTone,
  type WorkflowRailTone,
} from "../../../threads/threadAgentsPresentation";
import { useVisibleSecondClock } from "../../../threads/use-visible-second-clock";

const RAIL_ICON = {
  working: "circle.inset.filled",
  completed: "checkmark.circle.fill",
  failed: "xmark.circle.fill",
  stopped: "circle",
  queued: "circle.dashed",
} as const satisfies Record<WorkflowRailTone, AppSymbolName>;

const DOT_TONE_CLASS = {
  working: "bg-adaptive-sky-600-400",
  completed: "bg-adaptive-emerald-600-400",
  failed: "bg-adaptive-rose-600-400",
  stopped: "bg-foreground-muted",
} as const satisfies Record<SubagentRowTone, string>;

export interface PcStyleWorkflowGroupProps {
  readonly environmentId: EnvironmentId;
  readonly subagent: OrchestrationV2Subagent;
  readonly group: SubagentWorkflowGroup;
  readonly onOpen: (threadId: ThreadId) => void;
  readonly memberDescendants?: ReadonlyMap<ThreadId, ReadonlyArray<ThreadSubagentOverviewRow>>;
  readonly renderDescendant?: (row: ThreadSubagentOverviewRow) => ReactNode;
}

export function PcStyleWorkflowGroup(props: PcStyleWorkflowGroupProps) {
  const { group } = props;
  const gt = useGT();
  const m = useMessages();
  const provider = useEnvironmentServerConfig(props.environmentId)?.providers.find(
    (candidate) => candidate.instanceId === props.subagent.providerInstanceId,
  );
  const [selected, setSelected] = useState<string | null>(null);
  const rail = workflowRail(group, m);
  const open = rail.find((item) => item.key === selected);
  const label = group.workflow.workflowName ?? group.workflow.title;
  const presentation = resolveSubagentRowPresentation(props.subagent, false, m);
  const statusLabel = presentation.statusLabel;

  const memberCount =
    group.phases.reduce((sum, phase) => sum + phase.members.length, 0) +
    group.unphasedMembers.length;
  const metaSummary = [
    group.phases.length > 0
      ? gt`${plural(
          { count: group.phases.length },
          {
            one: part`${{ count: group.phases.length }} phase`,
            other: part`${{ count: group.phases.length }} phases`,
          },
        )}`
      : null,
    memberCount > 0
      ? gt`${plural(
          { count: memberCount },
          {
            one: part`${{ count: memberCount }} agent`,
            other: part`${{ count: memberCount }} agents`,
          },
        )}`
      : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <View className="gap-0.5">
      <View className="min-h-[54px] flex-row items-center gap-2 rounded-[10px] py-2 pr-2 pl-2.5">
        <RowPressable
          accessibilityRole="button"
          accessibilityLabel={gt`${{ label }} workflow, ${{ status: statusLabel }}`}
          accessibilityHint={open ? gt`Collapses the workflow` : gt`Opens the current phase`}
          accessibilityState={{ expanded: open !== undefined }}
          disabled={rail.length === 0}
          onPress={() => setSelected(nextWorkflowSelection(rail, selected))}
          className="min-w-0 flex-1 flex-row items-center gap-3 active:opacity-70"
        >
          <View className="relative h-7 w-7 shrink-0 items-center justify-center rounded-full border border-border bg-subtle">
            <SymbolView
              name="point.3.connected.trianglepath.dotted"
              size={13}
              tintColorClassName="accent-icon-muted"
            />
            <View
              className={cn(
                "absolute -right-0.5 -bottom-0.5 h-2.5 w-2.5 rounded-full border-2 border-screen",
                DOT_TONE_CLASS[presentation.tone],
              )}
            />
          </View>
          <View className="min-w-0 flex-1 gap-0.5">
            <View className="flex-row items-center gap-1.5">
              <Text
                numberOfLines={1}
                className="min-w-0 shrink font-t3-medium text-sm text-foreground"
              >
                {label}
              </Text>
              {memberCount > 0 ? (
                <View className="shrink-0 flex-row items-center gap-0.5">
                  <SymbolView
                    name="arrow.triangle.branch"
                    size={11}
                    tintColorClassName="accent-icon-muted"
                  />
                  <Text className="text-xs tabular-nums text-foreground-muted">{memberCount}</Text>
                </View>
              ) : null}
              <View className="ml-auto shrink-0 flex-row items-center gap-1">
                {presentation.tone !== "completed" ? (
                  <Text
                    className={cn(
                      "text-xs tabular-nums",
                      SUBAGENT_TONE_TEXT_CLASS[presentation.tone],
                    )}
                  >
                    {statusLabel}
                  </Text>
                ) : null}
                <CompactElapsed timing={group.workflow} />
              </View>
            </View>
            {metaSummary.length > 0 ? (
              <Text numberOfLines={1} className="text-xs text-foreground-muted">
                {metaSummary}
              </Text>
            ) : null}
          </View>
          {rail.length > 0 ? (
            <SymbolView
              name={open ? "chevron.up" : "chevron.down"}
              size={12}
              tintColorClassName="accent-icon-muted"
            />
          ) : null}
        </RowPressable>
        <SubagentStopButton compact environmentId={props.environmentId} subagent={props.subagent} />
      </View>
      {open !== undefined && rail.length > 1 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerClassName="gap-1.5 pl-9 pr-2 pb-1"
        >
          {rail.map((item) => {
            const count =
              item.tone === "working" || item.tone === "failed"
                ? `${item.completedCount}/${item.members.length}`
                : null;
            return (
              <Chip
                key={item.key}
                icon={RAIL_ICON[item.tone]}
                label={count ? `${count} ${item.title}` : item.title}
                selected={item.key === selected}
                onPress={() => setSelected(nextWorkflowSelection(rail, selected, item.key))}
              />
            );
          })}
        </ScrollView>
      ) : null}
      {open === undefined ? null : open.members.length === 0 ? (
        <Text textRole="footnote" className="py-2 pl-9 text-foreground-muted">
          <T>No agents yet</T>
        </Text>
      ) : (
        open.members.map((member) => {
          const memberThreadId =
            member.childThreadId === null ? null : ThreadId.make(member.childThreadId);
          const descendants =
            memberThreadId === null ? undefined : props.memberDescendants?.get(memberThreadId);
          return (
            <Fragment key={member.id}>
              <PcStyleWorkflowMemberRow
                environmentId={props.environmentId}
                member={member}
                provider={provider}
                onOpen={props.onOpen}
              />
              {descendants && props.renderDescendant
                ? descendants.map((descendant) => props.renderDescendant!(descendant))
                : null}
            </Fragment>
          );
        })
      )}
    </View>
  );
}

function PcStyleWorkflowMemberRow(props: {
  readonly environmentId: EnvironmentId;
  readonly member: RuntimeSubagent;
  readonly provider: ServerProvider | undefined;
  readonly onOpen: (threadId: ThreadId) => void;
}) {
  const { member } = props;
  const gt = useGT();
  const m = useMessages();
  const threadId = member.childThreadId === null ? null : ThreadId.make(member.childThreadId);
  const shell = useThreadShell(
    threadId === null ? null : scopeThreadRef(props.environmentId, threadId),
  );
  const canOpen = threadId !== null && shell !== null;
  const presentation = resolveSubagentRowPresentation(
    {
      title: member.title,
      prompt: "",
      status: member.status,
      result: null,
      childThreadId: threadId,
    },
    false,
    m,
  );
  const { detail, error } = workflowMemberDetail(member);
  const metadata = workflowMemberMetadata(member, props.provider, m);
  const labels = [metadata.model, metadata.effort].filter((value) => value !== null);
  const metaText = [labels.join(" · "), error ?? detail].filter(Boolean).join(" · ");

  return (
    <View
      className="relative min-h-[50px] flex-row items-center rounded-[10px] py-1.5 pr-2"
      style={{ paddingLeft: 34 }}
    >
      <View
        pointerEvents="none"
        className="absolute top-0 border-b border-l border-border/70"
        style={{ left: 18, height: 25, width: 11, borderBottomLeftRadius: 5 }}
      />
      <RowPressable
        accessibilityRole={canOpen ? "link" : undefined}
        accessibilityLabel={[
          presentation.title,
          presentation.statusLabel,
          ...labels,
          ...(metadata.speed === null ? [] : [metadata.speed]),
          ...(error === null ? [] : [error]),
        ].join(", ")}
        accessibilityHint={
          canOpen ? gt`Opens this agent's thread` : gt`Its thread is not available yet`
        }
        disabled={!canOpen}
        onPress={() => threadId !== null && props.onOpen(threadId)}
        className="min-w-0 flex-1 flex-row items-center gap-2.5 active:opacity-70"
      >
        <View className="relative h-6 w-6 shrink-0 items-center justify-center rounded-full border border-border bg-subtle">
          {props.provider?.driver ? (
            <ProviderIcon
              provider={props.provider.driver}
              iconUrl={props.provider.iconUrl}
              size={12}
            />
          ) : (
            <SymbolView name="robot" size={11} tintColorClassName="accent-icon-muted" />
          )}
          <View
            className={cn(
              "absolute -right-0.5 -bottom-0.5 h-2 w-2 rounded-full border border-screen",
              DOT_TONE_CLASS[presentation.tone],
            )}
          />
        </View>
        <View className="min-w-0 flex-1 gap-0.5">
          <View className="flex-row items-center gap-1.5">
            <Text
              numberOfLines={1}
              className="min-w-0 shrink font-t3-medium text-sm text-foreground"
            >
              {presentation.title}
            </Text>
            <View className="ml-auto shrink-0 flex-row items-center gap-1">
              {presentation.tone !== "completed" ? (
                <Text
                  className={cn(
                    "text-xs tabular-nums",
                    SUBAGENT_TONE_TEXT_CLASS[presentation.tone],
                  )}
                >
                  {presentation.statusLabel}
                </Text>
              ) : null}
              <CompactElapsed timing={member} />
            </View>
          </View>
          {metaText.length > 0 ? (
            <Text
              numberOfLines={1}
              className={cn(
                "text-xs",
                error !== null ? SUBAGENT_TONE_TEXT_CLASS.failed : "text-foreground-muted",
              )}
            >
              {metaText}
            </Text>
          ) : null}
        </View>
      </RowPressable>
    </View>
  );
}

type ElapsedTiming = Parameters<typeof deriveSubagentElapsedMs>[0];

function CompactElapsed(props: { readonly timing: ElapsedTiming }) {
  const nowMs = useVisibleSecondClock(isActiveSubagentStatus(props.timing.status));
  const messages = useMessages();
  const elapsedMs = deriveSubagentElapsedMs(props.timing, nowMs);
  if (elapsedMs === null || elapsedMs === 0) return null;
  const seconds = Math.max(0, Math.floor(elapsedMs / 1_000));
  const label =
    seconds < 60
      ? messages(msg`${{ seconds }}s`)
      : seconds < 3_600
        ? messages(msg`${{ minutes: Math.floor(seconds / 60) }}m`)
        : Math.floor((seconds % 3_600) / 60) > 0
          ? messages(
              msg`${{ hours: Math.floor(seconds / 3_600) }}h ${{ minutes: Math.floor((seconds % 3_600) / 60) }}m`,
            )
          : messages(msg`${{ hours: Math.floor(seconds / 3_600) }}h`);
  return (
    <Text textRole="label" className="shrink-0 tabular-nums text-foreground-muted">
      {label}
    </Text>
  );
}
