/**
 * [INPUT]: Host pressure atoms, environment connection presentations, thread shells, handoff availability, local dismissal storage, router location/navigation, and toastManager.
 * [OUTPUT]: HostPressureToastCoordinator surfacing severe memory and disk pressure in Bottega's PC bottom-right universal toast slot with expandable Move and Force stop controls.
 * [POS]: Mounted in __root.tsx appHosts so host resource alerts stay out of the sidebar footer and offer scoped settings links or expandable memory-agent controls.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  HostPressureDismissals,
  hideHostPressure,
  macOSMemoryMessage,
} from "@t3tools/client-runtime/host-pressure-dismissals";
import { hostReportsMoveBlockers, threadCanMoveNow } from "@t3tools/client-runtime/state/peerLinks";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { HostPressureAgent } from "@t3tools/contracts/resourceTelemetry";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { T, useGT, useMessages } from "gt-react";
import { useEffect, useEffectEvent, useRef } from "react";

import { useForceStopThread } from "~/components/chat/useForceStopThread";
import { InlineButton } from "~/components/ui/button";
import { toastManager } from "~/components/ui/toast";
import { stackedThreadToast } from "~/components/ui/toastHelpers";
import { useLocalStorage } from "~/hooks/useLocalStorage";
import { useNowMinute } from "~/hooks/useNowMinute";
import { formatBytes } from "~/lib/formatBytes";
import { useQuietThreadShell, useServerConfigs } from "~/state/entities";
import { environmentHostPressureAtom, environmentPresentations } from "~/state/presentation";
import { canMoveThreadsAtom, openThreadHandoffDialog } from "~/state/threadHandoff";
import { buildThreadRouteParams } from "~/threadRoutes";

import {
  HOST_PRESSURE_DISMISSALS_KEY,
  resolveHostPressureToastModel,
  type HostPressureMachineInput,
  type HostPressureToastActionKind,
  type StrainedHostPressureMachine,
} from "./hostPressureToast.logic";

function HostPressureToastAgentRow(props: {
  readonly environmentId: EnvironmentId;
  readonly agent: HostPressureAgent;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const threadId = props.agent.threadId;
  const threadRef = threadId === null ? null : scopeThreadRef(props.environmentId, threadId);
  const thread = useQuietThreadShell(threadRef);
  const forceStop = useForceStopThread(props.environmentId);
  const reportsBlockers = hostReportsMoveBlockers(useServerConfigs().get(props.environmentId));
  const canMoveThreads = useAtomValue(canMoveThreadsAtom(props.environmentId));
  const canMove = canMoveThreads && reportsBlockers && thread !== null && threadCanMoveNow(thread);
  const name =
    thread?.title ??
    (threadId === null ? gt`${{ agent: props.agent.agent }} (shared)` : props.agent.agent);

  return (
    <li className="flex min-w-0 items-center gap-2 text-xs">
      {threadRef === null ? (
        <span className="min-w-0 flex-1 truncate text-foreground">{name}</span>
      ) : (
        <span className="min-w-0 flex-1 truncate">
          <InlineButton
            className="max-w-full"
            onClick={() =>
              void navigate({
                to: "/$environmentId/$threadId",
                params: buildThreadRouteParams(threadRef),
              })
            }
          >
            <span className="truncate">{name}</span>
          </InlineButton>
        </span>
      )}
      <span className="shrink-0 text-muted-foreground tabular-nums">
        {formatBytes(props.agent.memoryBytes)}
      </span>
      {threadRef !== null && canMove ? (
        <InlineButton tone="muted" onClick={() => openThreadHandoffDialog(threadRef)}>
          <T>Move</T>
        </InlineButton>
      ) : null}
      {threadId !== null && forceStop.canForceStop ? (
        <InlineButton
          tone="muted"
          disabled={forceStop.stoppingThreadId === threadId}
          onClick={() => void forceStop.forceStopThread(threadId)}
        >
          {forceStop.stoppingThreadId === threadId ? <T>Force stopping...</T> : <T>Force stop</T>}
        </InlineButton>
      ) : null}
    </li>
  );
}

function HostPressureToastDetails(props: {
  readonly strained: ReadonlyArray<StrainedHostPressureMachine>;
}) {
  const gt = useGT();
  const m = useMessages();
  if (props.strained.length === 1) {
    const only = props.strained[0]!;
    if (only.memoryAgents.length === 0) return null;
    return (
      <ul className="flex flex-col gap-1.5 border-t border-border/60 pt-2">
        {only.memoryAgents.map((agent, index) => (
          <HostPressureToastAgentRow
            key={agent.threadId ?? `${agent.agent}:${index}`}
            environmentId={only.environmentId}
            agent={agent}
          />
        ))}
      </ul>
    );
  }

  return (
    <div className="flex flex-col gap-2.5 border-t border-border/60 pt-2">
      {props.strained.map((entry) => {
        const summaries = entry.kinds.map((kind) =>
          kind === "memory"
            ? gt`Low on memory`
            : entry.pressure.diskFreeBytes !== null
              ? gt`Almost out of disk space · ${{ free: formatBytes(entry.pressure.diskFreeBytes) }} free`
              : gt`Almost out of disk space`,
        );
        return (
          <section key={entry.environmentId} className="flex min-w-0 flex-col gap-1">
            <p className="truncate text-xs font-medium text-foreground">{entry.label}</p>
            <p className="text-2xs text-muted-foreground">{summaries.join(" · ")}</p>
            {entry.kinds.includes("memory") && entry.pressure.macOSMemory ? (
              <p className="text-2xs text-muted-foreground">
                {m(macOSMemoryMessage(entry.pressure.macOSMemory, formatBytes))}
              </p>
            ) : null}
            {entry.memoryAgents.length > 0 ? (
              <ul className="mt-1 flex flex-col gap-1">
                {entry.memoryAgents.map((agent, index) => (
                  <HostPressureToastAgentRow
                    key={agent.threadId ?? `${agent.agent}:${index}`}
                    environmentId={entry.environmentId}
                    agent={agent}
                  />
                ))}
              </ul>
            ) : null}
          </section>
        );
      })}
    </div>
  );
}

function renderToastDescription(descriptions: ReadonlyArray<string>) {
  if (descriptions.length <= 1) {
    return descriptions[0] ?? "";
  }
  return (
    <span className="flex flex-col gap-1">
      {descriptions.map((line) => (
        <span key={line}>{line}</span>
      ))}
    </span>
  );
}

export function HostPressureToastCoordinator() {
  const configs = useServerConfigs();
  const pressures = useAtomValue(environmentHostPressureAtom);
  const presentations = useAtomValue(environmentPresentations.presentationsAtom);
  const [dismissals, setDismissals] = useLocalStorage(
    HOST_PRESSURE_DISMISSALS_KEY,
    [],
    HostPressureDismissals,
  );
  // A timed hide ends on the minute it is due.
  const nowMs = Date.parse(`${useNowMinute()}:00Z`);
  const pathname = useLocation({ select: (location) => location.pathname });
  const navigate = useNavigate();
  const messages = useMessages();

  const machines: ReadonlyArray<HostPressureMachineInput> = [...configs].map(
    ([environmentId, config]) => ({
      environmentId,
      label: config.environment.label,
      connected: presentations.get(environmentId)?.connection.phase === "connected",
      pressure: pressures.get(environmentId),
    }),
  );

  const model = resolveHostPressureToastModel({
    machines,
    dismissals,
    nowMs,
    pathname,
    worktreesHidden: isHidden("worktrees"),
    resolve: messages,
  });

  const shownRef = useRef<{ toastId: string; renderedKey: string } | null>(null);
  const programmaticallyClosedIdsRef = useRef(new Set<string>());

  const handleOpenDiskSettings = useEffectEvent(
    (actionKind: HostPressureToastActionKind, machineId: EnvironmentId | null) => {
      // Send every scope axis explicitly so retainSettingsScope does not keep an unrelated machine.
      const search = {
        project: undefined,
        machine: machineId ?? undefined,
        checkout: undefined,
      };
      if (actionKind === "worktrees") {
        void navigate({ to: "/settings/worktrees", search, hash: "storage-worktrees" });
        return;
      }
      if (actionKind === "maintenance") {
        void navigate({ to: "/settings/maintenance", search });
      }
    },
  );

  const handleToastClosed = useEffectEvent(
    (
      toastId: string,
      strained: ReadonlyArray<StrainedHostPressureMachine>,
      canHideUntilClear: boolean,
    ) => {
      if (programmaticallyClosedIdsRef.current.delete(toastId)) {
        return;
      }
      if (shownRef.current?.toastId === toastId) {
        shownRef.current = null;
      }
      setDismissals((current) =>
        hideHostPressure(current, strained, canHideUntilClear ? "untilClear" : "hour", Date.now()),
      );
    },
  );

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- opens, updates, and closes a single imperative toastManager card for severe host memory and disk pressure
  useEffect(() => {
    const closeShown = () => {
      const current = shownRef.current;
      if (!current) return;
      programmaticallyClosedIdsRef.current.add(current.toastId);
      shownRef.current = null;
      toastManager.close(current.toastId);
    };

    if (model === null) {
      closeShown();
      return;
    }

    if (shownRef.current?.renderedKey === model.renderedKey) {
      return;
    }

    const actionProps =
      model.actionKind !== null && model.actionLabel !== null
        ? {
            children: model.actionLabel,
            onClick: () => handleOpenDiskSettings(model.actionKind, model.diskActionMachineId),
          }
        : undefined;

    const expandableContent = model.hasExpandableDetails ? (
      <HostPressureToastDetails strained={model.strained} />
    ) : null;

    const baseOptions = stackedThreadToast({
      type: "warning",
      title: model.title,
      description: renderToastDescription(model.descriptions),
      timeout: 0,
      ...(actionProps !== undefined ? { actionProps } : {}),
      data: {
        hideCopyButton: true,
        fullDescription: true,
        expandableContent,
      },
    });

    if (shownRef.current) {
      const existingToastId = shownRef.current.toastId;
      toastManager.update(existingToastId, {
        ...baseOptions,
        // Base UI omits undefined keys on update; clear a removed action with empty children.
        ...(actionProps === undefined ? { actionProps: { children: null } } : {}),
        onClose: () => handleToastClosed(existingToastId, model.strained, model.canHideUntilClear),
      });
      shownRef.current = { toastId: existingToastId, renderedKey: model.renderedKey };
      return;
    }

    let createdToastId = "";
    createdToastId = toastManager.add({
      ...baseOptions,
      onClose: () => handleToastClosed(createdToastId, model.strained, model.canHideUntilClear),
    });
    shownRef.current = { toastId: createdToastId, renderedKey: model.renderedKey };
  }, [model]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- closes the imperative toast without persisting dismissal when the coordinator unmounts
  useEffect(
    () => () => {
      const current = shownRef.current;
      if (!current) return;
      programmaticallyClosedIdsRef.current.add(current.toastId);
      shownRef.current = null;
      toastManager.close(current.toastId);
    },
    [],
  );

  return null;
}
