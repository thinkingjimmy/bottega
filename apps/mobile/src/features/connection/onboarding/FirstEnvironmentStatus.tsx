/**
 * [INPUT]: The saved environment, its connection diagnosis, and recovery actions.
 * [OUTPUT]: Progress, host approval, and retry inside first setup.
 * [POS]: Shared by direct and Bottega Connect attempts after registration.
 * [PROTOCOL]: Update this header when making changes.
 */

import { ConnectionTransientError, connectionErrorText } from "@t3tools/client-runtime/connection";
import * as Schema from "effect/Schema";
import { useGT, useMessages } from "gt-react-native";
import { useState } from "react";
import { View } from "react-native";

import { AppText as Text } from "../../../components/ui/AppText";
import { Button } from "../../../components/ui/Button";
import { useEnvironmentPresentation } from "../../../state/presentation";
import type { WorkspaceEnvironment } from "../../../state/workspaceModel";
import { ConnectionDiagnosisDetails, useConnectionDiagnosis } from "../ConnectionDiagnosisDetails";
import { useRetryEnvironment } from "../useRetryEnvironment";
import { FirstEnvironmentScreen, SetupNotice } from "./FirstEnvironmentScreen";

const isConnectionTransient = Schema.is(ConnectionTransientError);

export function FirstEnvironmentStatus(props: {
  readonly environment: WorkspaceEnvironment;
  readonly busy: boolean;
  readonly setupError: string | null;
  readonly onCancel: () => void;
  readonly onSignInAgain?: () => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const [details, setDetails] = useState(false);
  const { environmentId, environmentLabel, isRelayManaged } = props.environment;
  const { presentation } = useEnvironmentPresentation(environmentId);
  const { diagnosis, state } = useConnectionDiagnosis(environmentId, presentation);
  const retry = useRetryEnvironment();
  const failure = state.lastFailure;
  const awaitingApproval =
    presentation?.connection.awaitingApproval === true || failure?.reason === "approval-pending";
  const verificationCode = isConnectionTransient(failure) ? failure.verificationCode : undefined;
  const authFailed =
    isRelayManaged && failure?.reason === "authentication" && failure.hop === "relay";
  const error = presentation ? connectionErrorText(presentation.connection, messages) : null;
  const hasFailure = diagnosis !== null || error !== null;
  const connecting = !awaitingApproval && !hasFailure;

  return (
    <FirstEnvironmentScreen
      title={isRelayManaged ? gt("Choose a device") : gt("Connect an environment")}
      onBack={props.onCancel}
      busy={props.busy}
      footer={
        <>
          {connecting ? (
            <Button fullWidth tone="primary" label={gt("Connecting…")} loading onPress={() => {}} />
          ) : authFailed && props.onSignInAgain ? (
            <Button
              fullWidth
              tone="primary"
              disabled={props.busy}
              label={gt("Sign in again")}
              onPress={props.onSignInAgain}
            />
          ) : hasFailure && !awaitingApproval ? (
            <Button
              fullWidth
              tone="primary"
              disabled={props.busy}
              label={gt("Try again")}
              onPress={() => void retry(environmentId)}
            />
          ) : null}
          <Button
            fullWidth
            tone="text"
            disabled={props.busy}
            label={gt("Cancel connection")}
            onPress={props.onCancel}
          />
        </>
      }
    >
      <View className="rounded-[20px] border border-border bg-card px-4 py-4">
        <Text className="font-t3-semibold">{environmentLabel}</Text>
      </View>
      {props.setupError ? <SetupNotice kind="error" title={props.setupError} /> : null}
      {awaitingApproval ? (
        <SetupNotice
          title={gt("Waiting for approval")}
          detail={gt(
            "Approve this device in Sharing & access on your computer. It will connect automatically.",
          )}
          icon="checkmark.shield"
        >
          {verificationCode ? (
            <Text
              selectable
              className="self-start rounded-lg border border-border bg-card px-2.5 py-1.5 font-mono text-base"
            >
              {verificationCode}
            </Text>
          ) : null}
        </SetupNotice>
      ) : hasFailure ? (
        <SetupNotice
          kind="error"
          title={diagnosis?.headline ?? gt("Could not connect")}
          detail={diagnosis?.steps[0] ?? error ?? undefined}
        />
      ) : null}
      {hasFailure && !awaitingApproval && diagnosis ? (
        <>
          <Button
            tone="text"
            label={details ? gt("Hide details") : gt("View details")}
            onPress={() => setDetails(!details)}
          />
          {details ? (
            <ConnectionDiagnosisDetails diagnosis={diagnosis} hostLabel={environmentLabel} />
          ) : null}
        </>
      ) : null}
    </FirstEnvironmentScreen>
  );
}
