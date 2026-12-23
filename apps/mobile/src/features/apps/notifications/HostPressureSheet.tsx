/**
 * [INPUT]: Strained host snapshots, hide choices, thread navigation callback, and React Navigation for ThreadHandoff.
 * [OUTPUT]: HostPressureTopNotice combining the persistent top push banner and native Sheet detail view with Move and Force stop controls.
 * [POS]: Replaces the expanding bottom host-pressure pill with a non-expanding top banner + native Sheet.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { useNavigation } from "@react-navigation/native";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { HostPressureHide } from "@t3tools/client-runtime/host-pressure-dismissals";
import { threadCanMoveNow } from "@t3tools/client-runtime/state/peerLinks";
import { isAtomCommandInterrupted } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId, RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { type HostPressureAgent, hostPressureRanking } from "@t3tools/contracts/resourceTelemetry";
import { useGT, useMessages } from "gt-react-native";
import { useState } from "react";
import { Platform, Pressable, ScrollView, View } from "react-native";
import { useResolveClassNames } from "uniwind";

import { AppText } from "../../../components/ui/AppText";
import * as Dialog from "../../../components/ui/Dialog";
import { ListSection } from "../../../components/ui/ListSection";
import { RowPressable } from "../../../components/ui/RowPressable";
import { Sheet } from "../../../components/ui/Sheet";
import { cn } from "../../../lib/cn";
import { useQuietThreadShell } from "../../../state/entities";
import { orchestrationEnvironment } from "../../../state/orchestration";
import { useCanMoveThreads } from "../../../state/threadHandoff";
import { useAtomCommand } from "../../../state/use-atom-command";
import { hostPressureAgentUsage } from "../../home/hostPressureAgentUsage";
import {
  hostPressureBannerSummary,
  hostPressureKindBadge,
  hostPressureKindExplanation,
  hostPressureKindTitle,
  hostPressureSheetTitle,
  hostPressureStartsTitleGroup,
  type StrainedHost,
} from "./hostPressure.logic";
import { useTopNoticeSlot } from "./topNoticeSlot";
import { TopPushBanner, TopPushOverlayHost } from "./TopPushBanner";

export type OpenHostPressureThread = (target: {
  readonly environmentId: string;
  readonly threadId: string;
}) => void;

type MoveHostPressureThread = (target: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
}) => void;

export function HostPressureTopNotice(props: {
  readonly strained: ReadonlyArray<StrainedHost>;
  readonly canHideUntilClear: boolean;
  readonly onHide: (choice: HostPressureHide) => void;
  readonly onOpenThread: OpenHostPressureThread;
}) {
  const gt = useGT();
  const resolve = useMessages();
  const navigation = useNavigation();
  const [sheetOpen, setSheetOpen] = useState(false);

  const summary = hostPressureBannerSummary(props.strained, resolve);
  const ownsTopSlot = useTopNoticeSlot("hostPressure", summary !== null && !sheetOpen);
  if (summary === null) return null;

  const hideAndClose = (choice: HostPressureHide) => {
    setSheetOpen(false);
    props.onHide(choice);
  };

  const openThreadAndClose: OpenHostPressureThread = (target) => {
    setSheetOpen(false);
    props.onOpenThread(target);
  };

  const moveThreadAndClose: MoveHostPressureThread = (target) => {
    setSheetOpen(false);
    navigation.navigate("ThreadHandoff", target);
  };

  const bannerKey = props.strained
    .map((entry) => `${entry.environmentId}:${entry.kinds.join()}`)
    .join(" ");

  return (
    <>
      {ownsTopSlot ? (
        <TopPushOverlayHost>
          <TopPushBanner
            key={bannerKey}
            testID="host-pressure-top-banner"
            iconKind="brand"
            badge={{
              kind: "warning",
              text: summary.badgeCount !== null ? String(summary.badgeCount) : "!",
            }}
            title={summary.title}
            description={summary.subtitle}
            action={{
              label: gt({ context: "verb, opens device load details sheet" })`View`,
              onPress: () => setSheetOpen(true),
            }}
            onPress={() => setSheetOpen(true)}
            onDismiss={() => hideAndClose(props.canHideUntilClear ? "untilClear" : "hour")}
          />
        </TopPushOverlayHost>
      ) : null}

      {sheetOpen ? (
        <HostPressureSheet
          strained={props.strained}
          canHideUntilClear={props.canHideUntilClear}
          onClose={() => setSheetOpen(false)}
          onHide={hideAndClose}
          onOpenThread={openThreadAndClose}
          onMoveThread={moveThreadAndClose}
        />
      ) : null}
    </>
  );
}

function HostPressureSheet(props: {
  readonly strained: ReadonlyArray<StrainedHost>;
  readonly canHideUntilClear: boolean;
  readonly onClose: () => void;
  readonly onHide: (choice: HostPressureHide) => void;
  readonly onOpenThread: OpenHostPressureThread;
  readonly onMoveThread: MoveHostPressureThread;
}) {
  const gt = useGT();
  const resolve = useMessages();
  const rippleStyle = useResolveClassNames("bg-subtle-strong");
  const title = hostPressureSheetTitle(props.strained, resolve);

  return (
    <Sheet title={title} onClose={props.onClose}>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerClassName="gap-5 px-4 pt-2 pb-8"
      >
        {props.strained.map((entry) => (
          <MachinePressureSection
            key={entry.environmentId}
            entry={entry}
            onOpenThread={props.onOpenThread}
            onMoveThread={props.onMoveThread}
          />
        ))}

        <ListSection title={gt`Pause alerts`}>
          {props.canHideUntilClear ? (
            <RowPressable
              testID="host-pressure-mute-until-clear"
              accessibilityRole="button"
              accessibilityLabel={gt`Until it clears`}
              android_ripple={{ color: rippleStyle.backgroundColor }}
              unstable_pressDelay={Platform.OS === "android" ? 50 : undefined}
              className="bg-grouped-card"
              onPress={() => props.onHide("untilClear")}
            >
              <View className="min-h-[48px] flex-row items-center justify-between gap-3 px-4 py-3">
                <AppText textRole="body" className="font-t3-medium text-foreground">
                  {gt`Until it clears`}
                </AppText>
                <AppText textRole="footnote" className="text-foreground-muted">
                  {gt`Recommended`}
                </AppText>
              </View>
            </RowPressable>
          ) : null}

          <RowPressable
            testID="host-pressure-mute-hour"
            accessibilityRole="button"
            accessibilityLabel={gt`Remind in 1 hour`}
            android_ripple={{ color: rippleStyle.backgroundColor }}
            unstable_pressDelay={Platform.OS === "android" ? 50 : undefined}
            className={cn(
              "bg-grouped-card",
              props.canHideUntilClear && "border-t border-border-subtle",
            )}
            onPress={() => props.onHide("hour")}
          >
            <View className="min-h-[48px] flex-row items-center px-4 py-3">
              <AppText textRole="body" className="text-foreground">
                {gt`Remind in 1 hour`}
              </AppText>
            </View>
          </RowPressable>

          <RowPressable
            testID="host-pressure-mute-tomorrow"
            accessibilityRole="button"
            accessibilityLabel={gt`Remind tomorrow`}
            android_ripple={{ color: rippleStyle.backgroundColor }}
            unstable_pressDelay={Platform.OS === "android" ? 50 : undefined}
            className="border-t border-border-subtle bg-grouped-card"
            onPress={() => props.onHide("tomorrow")}
          >
            <View className="min-h-[48px] flex-row items-center px-4 py-3">
              <AppText textRole="body" className="text-foreground">
                {gt`Remind tomorrow`}
              </AppText>
            </View>
          </RowPressable>
        </ListSection>
      </ScrollView>
    </Sheet>
  );
}

function MachinePressureSection(props: {
  readonly entry: StrainedHost;
  readonly onOpenThread: OpenHostPressureThread;
  readonly onMoveThread: MoveHostPressureThread;
}) {
  const resolve = useMessages();
  const { entry } = props;
  const primaryKind = entry.kinds[0]!;
  const severityBadge = hostPressureKindBadge(primaryKind, entry.pressure, resolve);
  const rankedBy = hostPressureRanking(entry.pressure);

  return (
    <ListSection
      title={entry.label}
      trailing={
        <AppText
          textRole="footnote"
          className="px-2 font-t3-semibold text-warning-foreground"
          numberOfLines={1}
        >
          {severityBadge}
        </AppText>
      }
    >
      <View className="gap-2.5 bg-grouped-card px-4 py-3.5">
        {entry.kinds.map((kind, index) => (
          <View key={kind} className="gap-1">
            {entry.kinds.length > 1 && hostPressureStartsTitleGroup(entry.kinds, index) ? (
              <AppText textRole="footnote" className="font-t3-semibold text-foreground">
                {hostPressureKindTitle(kind, null, resolve)}
              </AppText>
            ) : null}
            <AppText textRole="footnote" className="leading-5 text-foreground-muted">
              {hostPressureKindExplanation(kind, entry.pressure, resolve)}
            </AppText>
          </View>
        ))}
      </View>

      {entry.pressure.heaviestAgents.map((agent, index) => (
        <HostPressureAgentItem
          key={agent.threadId ?? `${agent.agent}:${index}`}
          environmentId={entry.environmentId}
          agent={agent}
          rankedBy={rankedBy}
          canForceStop={entry.canForceStop}
          canMove={entry.canMove}
          onOpenThread={props.onOpenThread}
          onMoveThread={props.onMoveThread}
        />
      ))}
    </ListSection>
  );
}

function HostPressureAgentItem(props: {
  readonly environmentId: EnvironmentId;
  readonly agent: HostPressureAgent;
  readonly rankedBy: "memory" | "cpu";
  readonly canForceStop: boolean;
  readonly canMove: boolean;
  readonly onOpenThread: OpenHostPressureThread;
  readonly onMoveThread: MoveHostPressureThread;
}) {
  const gt = useGT();
  const threadId = props.agent.threadId;
  const thread = useQuietThreadShell(
    threadId === null ? null : scopeThreadRef(props.environmentId, threadId),
  );
  const permitted = useAtomValue(
    orchestrationEnvironment.forceStopThread.permissionAtom(props.environmentId),
  );
  const forceStopThread = useAtomCommand(orchestrationEnvironment.forceStopThread, {
    reportFailure: false,
  });
  const [stopping, setStopping] = useState(false);
  const canMove =
    useCanMoveThreads(props.environmentId) &&
    props.canMove &&
    thread !== null &&
    threadCanMoveNow(thread);

  const name =
    thread?.title ??
    (threadId === null ? gt`${{ agent: props.agent.agent }} (shared)` : props.agent.agent);
  const usage = hostPressureAgentUsage(gt, props.agent, props.rankedBy);

  const forceStop = async (target: NonNullable<typeof threadId>, runId: RunId | null) => {
    setStopping(true);
    const result = await forceStopThread({
      environmentId: props.environmentId,
      input: runId === null ? { threadId: target } : { threadId: target, runId },
    });
    setStopping(false);
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      Dialog.alert(gt`Could not force stop the agent`);
    }
  };

  const showMove = threadId !== null && canMove;
  const showForceStop = threadId !== null && props.canForceStop && permitted;
  const hasActions = showMove || showForceStop;

  return (
    <View
      className={cn(
        "min-h-[48px] border-t border-border-subtle bg-grouped-card px-4",
        hasActions ? "gap-1 pt-3 pb-1" : "justify-center py-3",
      )}
    >
      <View className="flex-row items-center gap-3">
        <Pressable
          accessibilityRole={threadId === null ? undefined : "link"}
          disabled={threadId === null}
          onPress={() =>
            threadId === null
              ? undefined
              : props.onOpenThread({ environmentId: props.environmentId, threadId })
          }
          className="min-w-0 flex-1 active:opacity-70"
        >
          <AppText textRole="footnote" numberOfLines={1} className="font-t3-medium text-foreground">
            {name}
          </AppText>
        </Pressable>
        <AppText textRole="footnote" className="shrink-0 tabular-nums text-foreground-muted">
          {usage}
        </AppText>
      </View>
      {hasActions ? (
        <View className="flex-row flex-wrap items-center justify-end gap-x-4 gap-y-1">
          {showMove ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={gt`Move ${{ name }} to another machine`}
              onPress={() => props.onMoveThread({ environmentId: props.environmentId, threadId })}
              className="min-h-[44px] min-w-[44px] items-center justify-center px-1 active:opacity-70"
            >
              <AppText textRole="footnote" className="font-t3-semibold text-foreground">
                {gt`Move`}
              </AppText>
            </Pressable>
          ) : null}
          {showForceStop ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={gt`Force stop ${{ name }}`}
              disabled={stopping}
              onPress={() => {
                const latestRun = thread?.latestRun ?? null;
                const runId =
                  latestRun !== null && latestRun.status !== "queued" ? latestRun.runId : null;
                Dialog.confirm({
                  title: gt`Force stop the agent?`,
                  message: gt`Force stop kills ${{ name }}'s processes and ends its turn.`,
                  confirmText: gt`Force stop`,
                  destructive: true,
                  onConfirm: () => void forceStop(threadId, runId),
                });
              }}
              className={cn(
                "min-h-[44px] min-w-[44px] items-center justify-center px-1 active:opacity-70",
                stopping && "opacity-50",
              )}
            >
              <AppText textRole="footnote" className="font-t3-semibold text-danger-foreground">
                {stopping ? gt`Stopping...` : gt`Force stop`}
              </AppText>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
