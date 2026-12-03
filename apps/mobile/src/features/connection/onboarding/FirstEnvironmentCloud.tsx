/**
 * [INPUT]: Native Bottega account sign-in, relay discovery, and existing connection commands.
 * [OUTPUT]: The Bottega Connect sign-in, device picker, and first connection status.
 * [POS]: The managed relay branch of first-environment setup.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAuth } from "@clerk/expo";
import { AuthView } from "@clerk/expo/native-components";
import { useAtomValue } from "@effect/atom-react";
import { BOTTEGA_CONNECT_NAME } from "@t3tools/shared/bottega/brand";
import type { RelayClientEnvironmentRecord } from "@t3tools/contracts/relay";
import { errorDisplayMessage } from "@t3tools/client-runtime/errors";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { useGT, useMessages } from "gt-react-native";
import { useState } from "react";
import { View } from "react-native";

import { AppActivityIndicator } from "../../../components/ui/AppActivityIndicator";
import { AppText as Text } from "../../../components/ui/AppText";
import { Button } from "../../../components/ui/Button";
import { EnvironmentMachineSymbol } from "../../../components/EnvironmentMachineSymbol";
import { relayEnvironmentDiscovery } from "../../../state/relay";
import type { WorkspaceEnvironment } from "../../../state/workspaceModel";
import { availableCloudEnvironmentPresentation } from "../../cloud/cloudEnvironmentPresentation";
import { useConnectionController } from "../useConnectionController";
import { FirstEnvironmentScreen, SetupNotice } from "./FirstEnvironmentScreen";
import { FirstEnvironmentStatus } from "./FirstEnvironmentStatus";

export function FirstEnvironmentCloud(props: {
  readonly busy: boolean;
  readonly setupError: string | null;
  readonly environment: WorkspaceEnvironment | undefined;
  readonly onBack: () => void;
  readonly onCancelConnection: () => void;
  readonly runConnection: (operation: () => Promise<void>) => Promise<void>;
}) {
  const gt = useGT();
  const messages = useMessages();
  const { isLoaded, isSignedIn, signOut } = useAuth({ treatPendingAsSignedOut: false });
  const [error, setError] = useState<string | null>(null);
  const discovery = useAtomValue(relayEnvironmentDiscovery.stateValueAtom);
  const controller = useConnectionController();

  const switchAccount = () => {
    void props.runConnection(async () => {
      setError(null);
      try {
        await signOut();
      } catch {
        setError(gt("Could not sign out. Try again."));
      }
    });
  };
  if (!isLoaded) {
    return (
      <FirstEnvironmentScreen onBack={props.onBack} title={BOTTEGA_CONNECT_NAME}>
        <AppActivityIndicator colorClassName="accent-foreground-muted" />
      </FirstEnvironmentScreen>
    );
  }
  if (!isSignedIn) {
    return (
      <FirstEnvironmentScreen onBack={props.onBack} nativeContent>
        <AuthView isDismissible={false} onHostBack={props.onBack} />
      </FirstEnvironmentScreen>
    );
  }
  if (props.environment) {
    return (
      <FirstEnvironmentStatus
        environment={props.environment}
        setupError={error ?? props.setupError}
        busy={props.busy}
        onCancel={props.onCancelConnection}
        onSignInAgain={switchAccount}
      />
    );
  }

  const available = controller.availableRelayEnvironments;
  const listingError = controller.relayDiscovery.error;
  const offline = controller.relayDiscovery.isOffline;
  const loading =
    controller.relayDiscovery.isRefreshing || (!discovery.listed && !listingError && !offline);
  const hasListingError = listingError !== null || offline;
  const showEmptyState = !loading && available.length === 0;
  const refresh = () => {
    setError(null);
    void controller.refreshRelayEnvironments();
  };
  const connect = (environment: RelayClientEnvironmentRecord) => {
    void props.runConnection(async () => {
      setError(null);
      const result = await controller.connectRelayEnvironment(environment);
      if (result._tag === "Failure") {
        setError(
          errorDisplayMessage(squashAtomCommandFailure(result), messages) ??
            gt("Could not connect"),
        );
      }
    });
  };

  return (
    <FirstEnvironmentScreen
      title={gt("Choose a device")}
      detail={gt("Connect to a Bottega device on the same account.")}
      onBack={props.onBack}
      busy={props.busy}
      footer={
        <>
          <Button
            fullWidth
            tone="secondary"
            label={hasListingError ? gt("Try again") : gt("Refresh environments")}
            loading={loading && available.length === 0}
            disabled={props.busy}
            onPress={refresh}
          />
          <Button
            fullWidth
            tone="text"
            label={gt("Switch account")}
            onPress={switchAccount}
            disabled={props.busy}
          />
          {hasListingError || showEmptyState ? (
            <Button
              fullWidth
              tone="text"
              label={gt("Use Wi-Fi instead")}
              onPress={props.onBack}
              disabled={props.busy}
            />
          ) : null}
        </>
      }
    >
      {props.busy ? <SetupNotice title={gt("Connecting…")} /> : null}
      {available.map((entry) => {
        const availability = availableCloudEnvironmentPresentation(
          {
            isStatusPending: entry.availability === "checking",
            status: entry.status,
            statusError: entry.error,
            statusErrorTraceId: entry.traceId,
          },
          messages,
        );
        const unavailable =
          entry.availability !== "online" || availability.connectionState === "unsupported";
        return (
          <View
            key={entry.environment.environmentId}
            className="flex-row items-center gap-3 rounded-[20px] border border-border bg-card px-3 py-3"
          >
            <View className="size-11 items-center justify-center rounded-xl bg-subtle">
              <EnvironmentMachineSymbol kind="desktop" size={22} tintColorClassName="accent-icon" />
            </View>
            <View className="min-w-0 flex-1 gap-0.5">
              <Text className="font-t3-semibold">{entry.environment.label}</Text>
              <Text className="text-sm text-foreground-muted">
                {unavailable ? availability.statusText : gt("Available")}
              </Text>
            </View>
            {!unavailable ? (
              <Button
                size="compact"
                tone="primary"
                label={gt("Connect")}
                disabled={props.busy}
                onPress={() => connect(entry.environment)}
              />
            ) : null}
          </View>
        );
      })}
      {hasListingError ? (
        <SetupNotice
          kind="error"
          title={gt("Could not load devices")}
          detail={
            offline
              ? gt("Check this device’s internet connection and try again.")
              : (listingError ?? undefined)
          }
        />
      ) : showEmptyState ? (
        <SetupNotice
          title={gt("No devices found")}
          detail={gt(
            "Sign in to the same Bottega account in Settings → Sharing & access on your computer.",
          )}
          icon="cloud"
        />
      ) : null}
      {error || props.setupError ? (
        <SetupNotice kind="error" title={error ?? props.setupError!} />
      ) : null}
    </FirstEnvironmentScreen>
  );
}
