/**
 * [INPUT]: The environment's supervisor state from connection/catalog's environmentCatalog.stateAtom, manual retry tracking logic, and the ui Button and Spinner.
 * [OUTPUT]: Provides RetryConnectionButton.
 * [POS]: apps/web/src/bottega/composer's retry action for a machine that is not connected. The composer's reconnecting and offline notice, the Bottega Connect list row (bottega/connect/SavedEnvironmentDiagnosis), and the Settings diagnosis panel (ConnectionDiagnosisPanel) all render it.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useAtomValue } from "@effect/atom-react";
import { AVAILABLE_CONNECTION_STATE } from "@t3tools/client-runtime/connection";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useGT } from "gt-react";
import { useState } from "react";

import { Button, type ButtonSize, type ButtonVariant } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";
import { environmentCatalog } from "~/connection/catalog";
import { useDeadlinePassed } from "~/hooks/useDeadline";
import { appAtomRegistry } from "~/rpc/atomRegistry";

import {
  beginManualRetry,
  finishManualRetrySubmission,
  IDLE_RETRY_BUTTON_STATE,
  isManualRetryActive,
  reconcileManualRetryState,
  type RetryButtonTrackingState,
} from "./retryConnectionButton.logic";

/**
 * Retry now, or Reconnect for an offline machine. Shows a spinner and "Retrying…" only for an
 * attempt the user triggered, so background reconnect ticks do not flicker or shift button width.
 */
export function RetryConnectionButton({
  environmentId,
  label,
  onRetry,
  size = "xs",
  variant = "ghost",
}: {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly onRetry: () => Promise<unknown>;
  readonly size?: ButtonSize;
  readonly variant?: ButtonVariant;
}) {
  const gt = useGT();
  const state = AsyncResult.getOrElse(
    useAtomValue(environmentCatalog.stateAtom(environmentId)),
    () => AVAILABLE_CONNECTION_STATE,
  );

  const [tracked, setTracked] = useState<{
    readonly environmentId: EnvironmentId;
    readonly state: RetryButtonTrackingState;
  }>({ environmentId, state: IDLE_RETRY_BUTTON_STATE });

  const currentTracking =
    tracked.environmentId === environmentId ? tracked.state : IDLE_RETRY_BUTTON_STATE;
  const awaitingApproval = state.lastFailure?.reason === "approval-pending";
  const deadlinePassed = useDeadlinePassed(
    currentTracking.phase === "awaiting-connect" ? currentTracking.deadlineMs : null,
  );
  const reconciled = reconcileManualRetryState(currentTracking, {
    supervisorPhase: state.phase,
    awaitingApproval,
    deadlinePassed,
  });

  if (tracked.environmentId !== environmentId || reconciled !== currentTracking) {
    setTracked({ environmentId, state: reconciled });
  }

  const retrying = isManualRetryActive(reconciled);

  return (
    <Button
      size={size}
      variant={variant}
      disabled={retrying}
      onClick={() => {
        const clickedEnvironmentId = environmentId;
        setTracked({ environmentId: clickedEnvironmentId, state: beginManualRetry() });
        const settle = () => {
          const latest = AsyncResult.getOrElse(
            appAtomRegistry.get(environmentCatalog.stateAtom(clickedEnvironmentId)),
            () => AVAILABLE_CONNECTION_STATE,
          );
          const nextState = finishManualRetrySubmission(
            latest.phase,
            Date.now(),
            latest.lastFailure?.reason === "approval-pending",
          );
          setTracked((current) =>
            current.environmentId === clickedEnvironmentId
              ? { environmentId: clickedEnvironmentId, state: nextState }
              : current,
          );
        };
        void onRetry().then(settle, settle);
      }}
    >
      {retrying ? (
        <>
          <Spinner aria-hidden />
          {gt`Retrying…`}
        </>
      ) : (
        label
      )}
    </Button>
  );
}
