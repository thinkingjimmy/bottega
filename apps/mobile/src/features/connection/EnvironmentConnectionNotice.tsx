// bottega: Use the supervisor's evidence for the blocked resource.
import { connectionRecoveryText } from "@t3tools/client-runtime/connection";
import { msg, useGT, useMessages } from "gt-react-native";
import { Button } from "../../components/ui/Button";
import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { ConnectionTraceId } from "./ConnectionTraceId";
import {
  connectionErrorText,
  type EnvironmentConnectionPhase,
  type EnvironmentConnectionPresentation,
} from "@t3tools/client-runtime/connection";
import { SymbolView } from "../../components/ui/AppSymbol";
import { View } from "react-native";

import { AppText as Text } from "../../components/ui/AppText";
import type { MessageResolver } from "../../i18n/messages";
// bottega: A paused computer has its own notice.
import {
  RemoteControlPausedNotice,
  useRemoteControlPaused,
} from "../apps/connect/RemoteControlPausedDetail";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";

function noticeTitle(
  phase: EnvironmentConnectionPhase,
  environmentLabel: string,
  awaitingApproval: boolean,
  resolve: MessageResolver,
): string {
  const environment = environmentLabel;
  if (awaitingApproval) return resolve(msg`Waiting for ${{ environment }} to approve this device`);
  switch (phase) {
    case "offline":
      return resolve(msg("You are offline"));
    case "connecting":
      return resolve(msg`Connecting to ${{ environment }}...`);
    case "reconnecting":
      return resolve(msg`Reconnecting to ${{ environment }}...`);
    case "unsupported":
      return resolve(msg("Client not supported"));
    case "error":
      return resolve(msg`${{ environment }} is unavailable`);
    case "available":
      return resolve(msg`${{ environment }} is disconnected`);
    case "connected":
      return "";
  }
}

type ConnectionNoticeResource = "preview" | "review" | "terminal";

const OFFLINE_DETAIL = {
  preview: msg(
    "Cached data remains available. The preview will load when your connection returns.",
  ),
  review: msg("Cached data remains available. The review will load when your connection returns."),
  terminal: msg(
    "Cached data remains available. The terminal will load when your connection returns.",
  ),
} satisfies Record<ConnectionNoticeResource, string>;

const CONNECTING_DETAIL = {
  preview: msg("The preview will load as soon as the environment is ready."),
  review: msg("The review will load as soon as the environment is ready."),
  terminal: msg("The terminal will load as soon as the environment is ready."),
} satisfies Record<ConnectionNoticeResource, string>;

const RECONNECT_DETAIL = {
  preview: msg("Reconnect the environment to load the preview."),
  review: msg("Reconnect the environment to load the review."),
  terminal: msg("Reconnect the environment to load the terminal."),
} satisfies Record<ConnectionNoticeResource, string>;

function noticeDetail(
  phase: EnvironmentConnectionPhase,
  resource: ConnectionNoticeResource,
  error: string | null,
  awaitingApproval: boolean,
  resolve: MessageResolver,
): string {
  if (error && awaitingApproval) return error;
  if (error) {
    return phase === "reconnecting"
      ? resolve(msg`The app will keep retrying automatically. ${{ error }}`)
      : error;
  }

  switch (phase) {
    case "offline":
      return resolve(OFFLINE_DETAIL[resource]);
    case "connecting":
    case "reconnecting":
      return resolve(CONNECTING_DETAIL[resource]);
    case "unsupported":
      return resolve(msg("Use compatible versions of the app and server to connect."));
    case "available":
    case "error":
      return resolve(RECONNECT_DETAIL[resource]);
    case "connected":
      return "";
  }
}

export function EnvironmentConnectionNotice(props: {
  readonly environmentLabel: string;
  readonly connection: EnvironmentConnectionPresentation;
  readonly resource: ConnectionNoticeResource;
  readonly onRetry: () => void;
  // bottega: The computer, so the notice can read its shared availability.
  readonly environmentId?: EnvironmentId | null;
}) {
  const gt = useGT();
  const m = useMessages();
  const isRetrying =
    props.connection.phase === "connecting" || props.connection.phase === "reconnecting";

  // bottega: The current operation will finish automatically once the host is ready.
  const issue =
    isRetrying && !props.connection.awaitingApproval && !props.connection.connectRefusal
      ? props.connection.recovery?.issue
      : null;

  // bottega: The computer is paused; the phone cannot fix that, so no retry is offered.
  if (useRemoteControlPaused(props.environmentId)) {
    return <RemoteControlPausedNotice />;
  }

  return (
    <View className="flex-1 items-center justify-center px-8">
      <View className="max-w-[320px] items-center gap-3">
        {isRetrying ? (
          <AppActivityIndicator size="small" colorClassName={"accent-icon-muted"} />
        ) : (
          <SymbolView
            name={props.connection.phase === "offline" ? "wifi.slash" : "bolt.horizontal.circle"}
            size={24}
            tintColorClassName={"accent-icon-muted"}
            type="monochrome"
          />
        )}

        <Text className="text-center text-lg font-t3-bold text-foreground">
          {/* bottega: A route error does not mean the remote computer is offline. */}
          {connectionRecoveryText(props.connection, m) ??
            noticeTitle(
              props.connection.phase,
              props.environmentLabel,
              props.connection.awaitingApproval === true,
              m,
            )}
        </Text>
        <Text className="text-center text-sm leading-normal text-foreground-muted">
          {/* bottega: Give the same recovery guidance as the computer sheet. */}
          {issue === "authorization"
            ? gt`Connection authorization is unavailable. Bottega will retry automatically.`
            : noticeDetail(
                props.connection.phase,
                props.resource,
                // bottega: Keep technical errors out of routine recovery progress.
                isRetrying && !props.connection.awaitingApproval
                  ? null
                  : connectionErrorText(props.connection, m),
                props.connection.awaitingApproval === true,
                m,
              )}
          {/* bottega: Keep diagnostics out of ordinary progress. */}
          {!isRetrying && props.connection.traceId ? (
            <ConnectionTraceId traceId={props.connection.traceId} />
          ) : null}
        </Text>

        {/* bottega: A second connection attempt cannot help while progress is syncing. */}
        {issue !== "syncing" &&
        issue !== "authorization" &&
        props.connection.phase !== "offline" &&
        props.connection.phase !== "unsupported" ? (
          <View className="mt-1">
            <Button label={gt`Retry now`} tone="secondary" onPress={props.onRetry} />
          </View>
        ) : null}
      </View>
    </View>
  );
}
