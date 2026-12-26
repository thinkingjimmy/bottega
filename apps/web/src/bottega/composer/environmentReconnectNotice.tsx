/**
 * [INPUT]: Unavailable environment state, diagnosis/disconnect controls, and host list availability.
 * [OUTPUT]: Quiet Scheme B presentation spec, subtle breathing indicator, and single-call composer unavailable banner hook.
 * [POS]: Keeps active auto-reconnects calm and neutral in the composer while escalating confirmed offline, approval, and error states with minimal edits in inherited useSystemComposerBanners.tsx.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  isOfflineLikeAvailability,
  type EnvironmentListAvailability,
} from "@t3tools/client-runtime/bottega/environment-availability";
import {
  connectionErrorText,
  connectionRecoveryText,
  type EnvironmentConnectionPresentation,
} from "@t3tools/client-runtime/connection";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { useGT, useMessages } from "gt-react";
import { WifiOffIcon } from "~/bottega/icons";
import type { ReactNode } from "react";

import type { ComposerBannerVariant } from "~/components/chat/ComposerBanner";
import type { ComposerBannerStackItem } from "~/components/chat/ComposerBannerStack";
import { ConnectionDiagnosisHeadline } from "~/components/settings/ConnectionDiagnosisDetails";
import { useEnvironmentAvailabilityById, type EnvironmentPresentation } from "~/state/environments";

import { RetryConnectionButton } from "./RetryConnectionButton";

export type EnvironmentComposerNoticeKind = "approval" | "reconnecting" | "offline";

export interface EnvironmentComposerNoticeSpec {
  readonly variant: ComposerBannerVariant;
  readonly kind: EnvironmentComposerNoticeKind;
  readonly retryLabelKind: "retry-now" | "reconnect";
  readonly calmReconnectingIndicator: boolean;
}

/**
 * Classifies how the composer unavailable strip should look:
 * - Active connecting/reconnecting stays calm (`default`, no yellow card border) with a soft dot.
 * - Confirmed offline, approval waits, and errors escalate cleanly.
 */
export function resolveEnvironmentReconnectNoticeSpec(input: {
  readonly connection: Pick<
    EnvironmentConnectionPresentation,
    "phase" | "error" | "awaitingApproval"
  >;
  readonly availability?: EnvironmentListAvailability | undefined;
}): EnvironmentComposerNoticeSpec {
  const { connection, availability } = input;
  if (connection.awaitingApproval === true) {
    return {
      variant: "warning",
      kind: "approval",
      retryLabelKind: "retry-now",
      calmReconnectingIndicator: false,
    };
  }
  if (connection.phase === "error") {
    return {
      variant: "error",
      kind: "offline",
      retryLabelKind: "reconnect",
      calmReconnectingIndicator: false,
    };
  }
  const activeReconnect =
    (connection.phase === "connecting" || connection.phase === "reconnecting") &&
    !isOfflineLikeAvailability(availability);
  if (activeReconnect) {
    return {
      variant: "default",
      kind: "reconnecting",
      retryLabelKind: "retry-now",
      calmReconnectingIndicator: true,
    };
  }
  return {
    variant: "warning",
    kind: "offline",
    retryLabelKind: "reconnect",
    calmReconnectingIndicator: false,
  };
}

function EnvironmentReconnectingIndicator() {
  return (
    <span
      aria-hidden="true"
      className="size-1.5 shrink-0 rounded-full bg-warning/75 motion-safe:animate-status-pulse"
    />
  );
}

export function useEnvironmentUnavailableComposerBanner(input: {
  readonly activeEnvironment: EnvironmentPresentation | null;
  readonly unavailableState: {
    readonly environmentId: EnvironmentId;
    readonly label: string;
    readonly connection: EnvironmentConnectionPresentation;
  } | null;
  readonly suppressed: boolean;
  readonly onRetry: (environmentId: EnvironmentId) => Promise<unknown>;
  readonly disconnectAction: ReactNode;
}): ComposerBannerStackItem | null {
  const gt = useGT();
  const messages = useMessages();
  const availabilityById = useEnvironmentAvailabilityById();

  if (input.suppressed || input.unavailableState === null) {
    return null;
  }
  const { environmentId, label, connection } = input.unavailableState;
  // The device-wide coordinator already owns network loss and sign-in loading.
  if (connection.phase === "offline" || connection.signInMissing) return null;
  const awaitingApproval = connection.awaitingApproval === true;
  const recovery = connectionRecoveryText(connection, messages);
  const spec = resolveEnvironmentReconnectNoticeSpec({
    connection,
    availability: availabilityById.get(environmentId),
  });

  return {
    id: `environment-unavailable:${environmentId}`,
    variant: spec.variant,
    group: "environment",
    icon: spec.calmReconnectingIndicator ? <EnvironmentReconnectingIndicator /> : <WifiOffIcon />,
    title:
      recovery ??
      (spec.kind === "approval"
        ? gt`Waiting for approval`
        : spec.kind === "reconnecting"
          ? gt`Reconnecting to ${{ environment: label }}…`
          : availabilityById.get(environmentId) === "remoteControlOff"
            ? gt`Remote control is off on ${{ environment: label }}`
            : gt`Can’t connect to ${{ environment: label }}`),
    description: awaitingApproval ? (
      connectionErrorText(connection, messages)?.trim() ||
      gt`${{ environment: label }} is waiting to approve this device`
    ) : recovery ? (
      <>
        <bdi>{label}</bdi>
        {connection.recovery?.issue === "authorization"
          ? ` · ${gt`Connection authorization is unavailable. Bottega will retry automatically.`}`
          : null}
      </>
    ) : spec.kind === "reconnecting" ? undefined : input.activeEnvironment ? (
      <ConnectionDiagnosisHeadline environment={input.activeEnvironment} />
    ) : undefined,
    actions:
      spec.kind === "reconnecting" ? undefined : (
        <>
          <RetryConnectionButton
            environmentId={environmentId}
            label={spec.retryLabelKind === "retry-now" ? gt`Retry now` : gt`Reconnect`}
            onRetry={() => input.onRetry(environmentId)}
          />
          {input.disconnectAction}
        </>
      ),
  };
}
