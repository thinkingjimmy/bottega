/**
 * [INPUT]: Notification permissions, Live Activity preference, connected computer count, and computer list.
 * [OUTPUT]: External collapsible "Advanced" heading revealing icon-free "Alerts" and "Share PR access" cards.
 * [POS]: Bottom of MobileConnectRouteScreen.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAuth } from "@clerk/expo";
import { useAtomValue } from "@effect/atom-react";
import { managedCapabilityDenial } from "@t3tools/client-runtime/contract-labels";
import {
  createEnvironmentCommand,
  settleAsyncResult,
  settlePromise,
} from "@t3tools/client-runtime/state/runtime";
import { AuthRelayConfigureScope, AuthRelayWriteScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Schema from "effect/Schema";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Notifications from "expo-notifications";
import { useGT } from "gt-react-native";
import { useEffect, useState } from "react";
import { Linking, Pressable, View } from "react-native";

import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import * as Dialog from "../../../components/ui/Dialog";
import { connectionAtomRuntime } from "../../../connection/runtime";
import { runtime } from "../../../lib/runtime";
import { appAtomRegistry } from "../../../state/atom-registry";
import { mobilePreferencesAtom, saveMobilePreferences } from "../../../state/preferences";
import { serverEnvironment } from "../../../state/server";
import { readEnvironmentScope } from "../../../state/session";
import { useSavedRemoteConnections } from "../../../state/use-remote-environment-registry";
import {
  CloudEnvironmentLinkError,
  linkEnvironmentToCloudWithPreference,
  updateLinkedEnvironmentLiveActivityPreference,
} from "../../cloud/linkEnvironment";
import { refreshManagedRelayEnvironments } from "../../cloud/managedRelayState";
import { resolveRelayClerkTokenOptions } from "../../cloud/publicConfig";
import { setLiveActivityUpdatesEnabled } from "../../agent-awareness/liveActivityPreferences";
import { requestAgentNotificationPermission } from "../../agent-awareness/notificationPermissions";
import { refreshAgentAwarenessRegistration } from "../../agent-awareness/remoteRegistration";
import { SettingsSection } from "../../settings/components/SettingsSection";
import { SettingsSwitchRow } from "../../settings/components/SettingsSwitchRow";
import { MobileConnectCodeHostingSharingSection } from "./MobileConnectCodeHostingSharingSection";
import type { MobileConnectComputer } from "./mobileConnect.logic";

const updateLiveActivityPreference = createEnvironmentCommand(connectionAtomRuntime, {
  label: "mobileConnect:updateLiveActivityPreference",
  execute: updateLinkedEnvironmentLiveActivityPreference,
});

const linkLiveActivityEnvironment = createEnvironmentCommand(connectionAtomRuntime, {
  label: "mobileConnect:linkLiveActivityEnvironment",
  execute: linkEnvironmentToCloudWithPreference,
});

const isCloudEnvironmentLinkError = Schema.is(CloudEnvironmentLinkError);

function toCloudLinkError(cause: unknown, message: string) {
  return isCloudEnvironmentLinkError(cause)
    ? cause
    : new CloudEnvironmentLinkError({ message, cause });
}

const updateEnvironmentLiveActivity = Effect.fn("mobileConnect:updateEnvironmentLiveActivity")(
  function* (environmentId: EnvironmentId, enabled: boolean) {
    const exit = yield* Effect.exit(
      updateLiveActivityPreference.run(appAtomRegistry, { environmentId, input: enabled }),
    );
    if (Exit.isSuccess(exit)) return exit.value;
    return yield* toCloudLinkError(
      Cause.squash(exit.cause),
      "Could not update Lock Screen progress preference.",
    );
  },
);

const linkEnvironmentLiveActivity = Effect.fn("mobileConnect:linkEnvironmentLiveActivity")(
  function* (
    environmentId: EnvironmentId,
    input: { readonly clerkToken: string; readonly liveActivitiesEnabled: boolean },
  ) {
    const exit = yield* Effect.exit(
      linkLiveActivityEnvironment.run(appAtomRegistry, { environmentId, input }),
    );
    if (Exit.isSuccess(exit)) return;
    return yield* toCloudLinkError(
      Cause.squash(exit.cause),
      "Could not configure Lock Screen progress updates.",
    );
  },
);

const saveLocalLiveActivityPreference = (liveActivitiesEnabled: boolean) =>
  saveMobilePreferences.run(appAtomRegistry, { liveActivitiesEnabled });

function canManageConnectScope(
  environmentId: EnvironmentId,
  scope: typeof AuthRelayConfigureScope | typeof AuthRelayWriteScope,
) {
  const policy = appAtomRegistry.get(
    serverEnvironment.configValueAtom(environmentId),
  )?.managedPolicy;
  return (
    readEnvironmentScope(environmentId, scope) &&
    managedCapabilityDenial(policy, "connect") === undefined
  );
}

export function MobileConnectMoreSettings({
  connectedComputerCount,
  computers,
}: {
  readonly connectedComputerCount: number;
  readonly computers: ReadonlyArray<MobileConnectComputer>;
}) {
  const gt = useGT();
  const { isSignedIn, getToken } = useAuth({ treatPendingAsSignedOut: false });
  const { savedConnectionsById } = useSavedRemoteConnections();
  const preferencesResult = useAtomValue(mobilePreferencesAtom);
  const [expanded, setExpanded] = useState(false);
  const [osPermStatus, setOsPermStatus] = useState<"granted" | "denied" | "undetermined">(
    "undetermined",
  );
  const [notificationsOn, setNotificationsOn] = useState(true);
  const [busy, setBusy] = useState(false);

  const liveActivityOn = AsyncResult.isSuccess(preferencesResult)
    ? preferencesResult.value.liveActivitiesEnabled !== false
    : true;

  const refreshOsNotificationPermission = () => {
    void Notifications.getPermissionsAsync()
      .then((perm) => {
        const status = String(perm.status);
        const granted = perm.granted || status === "granted";
        setOsPermStatus(granted ? "granted" : status === "denied" ? "denied" : "undetermined");
        setNotificationsOn(granted);
      })
      .catch(() => {});
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads initial native OS notification permission status when mounted
  useEffect(() => {
    let active = true;
    void Notifications.getPermissionsAsync()
      .then((perm) => {
        if (!active) return;
        const status = String(perm.status);
        const granted = perm.granted || status === "granted";
        setOsPermStatus(granted ? "granted" : status === "denied" ? "denied" : "undetermined");
        setNotificationsOn(granted);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const handleToggleNotifications = async (next: boolean) => {
    if (!next) {
      Dialog.alert(
        gt`Turn off notifications`,
        gt`Open system Settings to turn off notifications for Bottega.`,
        [
          { text: gt`Cancel`, style: "cancel" },
          { text: gt`Open Settings`, onPress: () => void Linking.openSettings() },
        ],
      );
      return;
    }
    setNotificationsOn(true);
    setBusy(true);
    const result = await settleAsyncResult(() =>
      runtime.runPromiseExit(
        requestAgentNotificationPermission.pipe(
          Effect.tap((perm) =>
            perm.type === "granted" ? refreshAgentAwarenessRegistration() : Effect.void,
          ),
        ),
      ),
    );
    if (result._tag === "Success" && result.value.type === "granted") {
      setOsPermStatus("granted");
    } else {
      setOsPermStatus("denied");
      setNotificationsOn(false);
    }
    setBusy(false);
  };

  const handleToggleLiveActivity = async (next: boolean) => {
    setBusy(true);
    let clerkToken: string | null = null;
    if (isSignedIn) {
      const tokenResult = await settlePromise(() => getToken(resolveRelayClerkTokenOptions()));
      if (tokenResult._tag === "Success") {
        clerkToken = tokenResult.value;
      }
    }
    const connections = Object.values(savedConnectionsById);
    await settleAsyncResult(() =>
      runtime.runPromiseExit(
        setLiveActivityUpdatesEnabled({
          enabled: next,
          previousEnabled: liveActivityOn,
          clerkToken,
          connections,
          updateEnvironment: updateEnvironmentLiveActivity,
          linkEnvironment: linkEnvironmentLiveActivity,
          saveLocalPreference: saveLocalLiveActivityPreference,
          canConfigureEnvironment: (id) =>
            canManageConnectScope(id, AuthRelayConfigureScope) &&
            canManageConnectScope(id, AuthRelayWriteScope),
          canUpdateEnvironment: (id) => canManageConnectScope(id, AuthRelayWriteScope),
        }),
      ),
    );
    refreshManagedRelayEnvironments();
    setBusy(false);
  };

  const collapsedSummary =
    connectedComputerCount >= 2 ? gt`Notifications & sharing` : gt`Notifications`;

  return (
    <View className="gap-2">
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        onPress={() => {
          const next = !expanded;
          setExpanded(next);
          if (next) refreshOsNotificationPermission();
        }}
        className="min-h-11 flex-row items-center justify-between px-2 active:opacity-70"
      >
        <Text textRole="body" className="font-t3-semibold text-foreground">
          {gt`Advanced`}
        </Text>
        <View className="flex-row items-center gap-1">
          <Text textRole="label" className="text-foreground-muted">
            {expanded ? gt`Collapse` : collapsedSummary}
          </Text>
          <SymbolView
            name={expanded ? "chevron.up" : "chevron.down"}
            size={13}
            tintColorClassName="accent-icon-muted"
            type="monochrome"
            weight="semibold"
          />
        </View>
      </Pressable>

      {expanded ? (
        <View className="gap-5">
          {/* Group 1: Alerts (flush-left, icon-free) */}
          <SettingsSection title={gt({ context: "settings section title" })`Alerts`}>
            {/* 1. Notify this phone when an Agent finishes */}
            <SettingsSwitchRow
              label={gt`Notify this phone when an Agent finishes`}
              subtitle={gt`Alert you when a task completes or needs your reply.`}
              value={notificationsOn}
              disabled={busy}
              onValueChange={(next) => void handleToggleNotifications(next)}
            />

            {osPermStatus === "denied" ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => void Linking.openSettings()}
                className="mx-4 mb-2 flex-row items-center justify-between gap-2 rounded-xl bg-screen px-3 py-2.5 active:opacity-75"
              >
                <View className="flex-row items-center gap-2">
                  <View
                    style={{
                      width: 6,
                      height: 6,
                      borderRadius: 3,
                      backgroundColor: "#f59e0b",
                    }}
                  />
                  <Text textRole="footnote" className="text-foreground-muted">
                    {gt`System notifications are off`}
                  </Text>
                </View>
                <Text textRole="footnote" className="font-t3-semibold text-foreground">
                  {gt`Open Settings ›`}
                </Text>
              </Pressable>
            ) : null}

            {/* 2. Show Agent progress on the Lock Screen */}
            <SettingsSwitchRow
              label={gt`Show Agent progress on the Lock Screen`}
              subtitle={gt`See live updates without opening the app.`}
              separated
              value={liveActivityOn}
              disabled={busy}
              onValueChange={(next) => void handleToggleLiveActivity(next)}
            />
          </SettingsSection>

          {/* Group 2: Share PR access (only when 2+ computers connected) */}
          {connectedComputerCount >= 2 ? (
            <MobileConnectCodeHostingSharingSection computers={computers} />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
