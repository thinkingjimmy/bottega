/**
 * [INPUT]: Workspace environment presentations, availability atom, active thread route, toastManager, and environmentCatalog.retryNow.
 * [OUTPUT]: EnvironmentConnectionToastCoordinator mounting Bottega's bottom-right unified background connection toast.
 * [POS]: Complements quiet Scheme B sidebar rows by surfacing background host reconnecting/offline status in the desktop bottom-right notification slot when the active thread is on another host or page.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { type M, msg, part, plural, useMessages } from "gt-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import { toastManager } from "~/components/ui/toast";
import { stackedThreadToast } from "~/components/ui/toastHelpers";
import { useComposerDraftStore } from "~/composerDraftStore";
import { environmentCatalog } from "~/connection/catalog";
import { useDeadlinePassed } from "~/hooks/useDeadline";
import { useThreadRouteTarget } from "~/hooks/useThreadRouteTarget";
import { useEnvironmentAvailabilityById, useEnvironments } from "~/state/environments";
import { useAtomCommand } from "~/state/use-atom-command";

import {
  activeBackgroundConnectionToastNotice,
  backgroundConnectionToastDeadlineMs,
  dismissBackgroundConnectionToast,
  evaluateBackgroundConnectionHosts,
  INITIAL_BACKGROUND_CONNECTION_TOAST_STATE,
  needsBackgroundConnectionToastStep,
  pruneDismissedHostIds,
  shouldSuppressBackgroundConnectionToastRoute,
  stepBackgroundConnectionToast,
  updateObservedActiveHosts,
  type BackgroundConnectionHost,
  type BackgroundConnectionToastNotice,
  type BackgroundConnectionToastState,
} from "./environmentConnectionToast.logic";

function noticeRenderedKey(notice: BackgroundConnectionToastNotice): string {
  return `${notice.kind}:${notice.hosts.map((host) => `${host.environmentId}:${host.label}`).join(",")}`;
}

function buildBackgroundConnectionToastOptions(input: {
  readonly notice: BackgroundConnectionToastNotice;
  readonly onReconnect: (environmentIds: ReadonlyArray<EnvironmentId>) => void;
  readonly onOpenConnect: () => void;
  readonly m: M;
}) {
  const { notice, onReconnect, onOpenConnect, m } = input;
  const count = notice.hosts.length;
  const firstLabel = notice.hosts[0]?.label ?? "";
  const joinedLabels = notice.hosts.map((host) => host.label).join(", ");

  if (notice.kind === "reconnecting") {
    return {
      ...stackedThreadToast({
        type: "loading",
        title:
          count === 1
            ? m(msg`Reconnecting ${{ computer: firstLabel }}`)
            : m(
                msg`Reconnecting ${plural(
                  { count },
                  {
                    one: part`${{ count }} computer`,
                    other: part`${{ count }} computers`,
                  },
                )}`,
              ),
        description: count === 1 ? m(msg("Restoring in the background.")) : joinedLabels,
        timeout: 0,
        data: {
          hideCopyButton: true,
        },
      }),
      // Explicitly clear actionProps so an in-place offline -> reconnecting update drops the button.
      actionProps: undefined,
    };
  }

  const targetIds = notice.hosts.map((host) => host.environmentId);
  return stackedThreadToast({
    type: "warning",
    title:
      count === 1
        ? m(msg`${{ computer: firstLabel }} is offline`)
        : m(
            msg`${plural(
              { count },
              {
                one: part`${{ count }} computer is offline`,
                other: part`${{ count }} computers are offline`,
              },
            )}`,
          ),
    description: count === 1 ? m(msg("The computer may be asleep or disconnected.")) : joinedLabels,
    timeout: 0,
    actionProps: {
      children: count === 1 ? m(msg("Reconnect")) : m(msg("Reconnect all")),
      onClick: () => {
        onReconnect(targetIds);
      },
    },
    data: {
      hideCopyButton: true,
      secondaryActionVariant: "ghost",
      secondaryActionProps: {
        children: isHidden("environments-page") ? m(msg("Connect")) : m(msg("Environments")),
        onClick: onOpenConnect,
      },
    },
  });
}

export function EnvironmentConnectionToastCoordinator() {
  const m = useMessages();
  const readMessages = useEffectEvent(() => m);
  const { isReady, environments } = useEnvironments();
  const availabilityById = useEnvironmentAvailabilityById();
  const pathname = useLocation({ select: (location) => location.pathname });
  const navigate = useNavigate();
  const routeTarget = useThreadRouteTarget();
  const activeDraftSession = useComposerDraftStore((store) =>
    routeTarget?.kind === "draft" ? store.getDraftSession(routeTarget.draftId) : null,
  );
  const retryEnvironment = useAtomCommand(environmentCatalog.retryNow, { reportFailure: false });

  const activeThreadEnvironmentId: EnvironmentId | null =
    routeTarget?.kind === "server"
      ? routeTarget.threadRef.environmentId
      : routeTarget?.kind === "draft"
        ? (activeDraftSession?.environmentId ?? null)
        : null;

  const hosts: ReadonlyArray<BackgroundConnectionHost> = isReady
    ? environments.map((environment) => ({
        environmentId: environment.environmentId,
        label: environment.label,
        availability: availabilityById.get(environment.environmentId) ?? "online",
        enabled: environment.entry.enabled,
        ...(environment.connection.awaitingApproval ? { awaitingApproval: true } : {}),
      }))
    : [];

  const [observedActiveIds, setObservedActiveIds] = useState<ReadonlySet<EnvironmentId>>(
    () => new Set(),
  );
  const nextObservedActiveIds = updateObservedActiveHosts(observedActiveIds, hosts);
  if (nextObservedActiveIds !== observedActiveIds) {
    setObservedActiveIds(nextObservedActiveIds);
  }

  const [dismissedHostIds, setDismissedHostIds] = useState<ReadonlySet<EnvironmentId>>(
    () => new Set(),
  );
  const nextDismissedHostIds = pruneDismissedHostIds(dismissedHostIds, hosts);
  if (nextDismissedHostIds !== dismissedHostIds) {
    setDismissedHostIds(nextDismissedHostIds);
  }

  const evaluation = evaluateBackgroundConnectionHosts({
    hosts,
    observedActiveIds: nextObservedActiveIds,
    dismissedHostIds: nextDismissedHostIds,
    activeThreadEnvironmentId,
    suppressedByRoute: shouldSuppressBackgroundConnectionToastRoute(pathname),
  });

  const [toastState, setToastState] = useState<BackgroundConnectionToastState>(
    INITIAL_BACKGROUND_CONNECTION_TOAST_STATE,
  );
  const deadlineMs = backgroundConnectionToastDeadlineMs(toastState);
  const deadlinePassed = useDeadlinePassed(deadlineMs);

  if (needsBackgroundConnectionToastStep(toastState, evaluation, deadlinePassed)) {
    // Read Date.now() inside the updater so React Compiler never caches an earlier timestamp.
    setToastState((current) =>
      stepBackgroundConnectionToast(current, evaluation, {
        nowMs: Date.now(),
        deadlinePassed,
      }),
    );
  }

  const activeNotice = activeBackgroundConnectionToastNotice(toastState);
  const renderedKey = activeNotice ? noticeRenderedKey(activeNotice) : null;

  const shownRef = useRef<{ toastId: string; renderedKey: string } | null>(null);
  const programmaticallyClosedIdsRef = useRef(new Set<string>());

  const handleReconnect = useEffectEvent((environmentIds: ReadonlyArray<EnvironmentId>) => {
    for (const environmentId of environmentIds) {
      void retryEnvironment(environmentId);
    }
  });

  const handleOpenConnect = useEffectEvent(() => {
    void navigate({
      to: isHidden("environments-page") ? "/settings/access" : "/settings/connections",
    });
  });

  const handleToastClosed = useEffectEvent((toastId: string) => {
    if (programmaticallyClosedIdsRef.current.delete(toastId)) {
      return;
    }
    if (shownRef.current?.toastId === toastId) {
      shownRef.current = null;
    }
    const dismissed = dismissBackgroundConnectionToast(toastState, nextDismissedHostIds);
    setDismissedHostIds(dismissed.dismissedHostIds);
    setToastState(dismissed.state);
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- opens, updates, and closes a single imperative toastManager card for background host reconnects
  useEffect(() => {
    const closeShown = () => {
      const current = shownRef.current;
      if (!current) return;
      programmaticallyClosedIdsRef.current.add(current.toastId);
      shownRef.current = null;
      toastManager.close(current.toastId);
    };

    if (activeNotice === null || renderedKey === null) {
      closeShown();
      return;
    }

    if (shownRef.current?.renderedKey === renderedKey) {
      return;
    }

    const baseOptions = buildBackgroundConnectionToastOptions({
      notice: activeNotice,
      onReconnect: handleReconnect,
      onOpenConnect: handleOpenConnect,
      m: readMessages(),
    });

    if (shownRef.current) {
      const existingToastId = shownRef.current.toastId;
      toastManager.update(existingToastId, {
        ...baseOptions,
        onClose: () => handleToastClosed(existingToastId),
      });
      shownRef.current = { toastId: existingToastId, renderedKey };
      return;
    }

    let createdToastId = "";
    createdToastId = toastManager.add({
      ...baseOptions,
      onClose: () => handleToastClosed(createdToastId),
    });
    shownRef.current = { toastId: createdToastId, renderedKey };
  }, [activeNotice, renderedKey]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- closes the imperative toast when the coordinator unmounts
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
