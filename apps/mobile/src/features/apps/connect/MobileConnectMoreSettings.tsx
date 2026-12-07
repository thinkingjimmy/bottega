/**
 * [INPUT]: Notification permissions, Live Activity preference, and connected computer count.
 * [OUTPUT]: Collapsed "More settings" disclosure card with all 3 mobile Connect controls (PRD §6.6).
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
import {
  AuthRelayConfigureScope,
  AuthRelayWriteScope,
  type EnvironmentId,
} from "@t3tools/contracts";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Schema from "effect/Schema";
import { AsyncResult } from "effect/reactivity";
import * as Notifications from "expo-notifications";
import { useGT } from "gt-react-native";
import { useEffect, useState } from "react";
import { Linking, Pressable, View } from "react-native";

import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import * as Dialog from "../../../components/ui/Dialog";
import { ListRowLayout } from "../../../components/ui/ListRowLayout";
import { RowPressable } from "../../../components/ui/RowPressable";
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
import { PullRequestRoutingSettings } from "../../connection/PullRequestRoutingSettings";
import { SettingsSection } from "../../settings/components/SettingsSection";
import { SettingsSwitchRow } from "../../settings/components/SettingsSwitchRow";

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
}: {
  readonly connectedComputerCount: number;
}) {
  const gt = useGT();
  const { isSignedIn, getToken } = useAuth({ treatPendingAsSignedOut: false });
  const { savedConnectionsById } = useSavedRemoteConnections();
  const preferencesResult = useAtomValue(mobilePreferencesAtom);
  const [expanded, setExpanded] = useState(false);
  const [prRoutingExpanded, setPrRoutingExpanded] = useState(false);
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
        const granted = perm.granted || perm.status === "granted";
        setOsPermStatus(granted ? "granted" : perm.status === "denied" ? "denied" : "undetermined");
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
        const granted = perm.granted || perm.status === "granted";
        setOsPermStatus(granted ? "granted" : perm.status === "denied" ? "denied" : "undetermined");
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

  return (
    <>
      <SettingsSection>
        <RowPressable
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          onPress={() => {
            const next = !expanded;
            setExpanded(next);
            if (next) refreshOsNotificationPermission();
          }}
          className="bg-grouped-card"
        >
          <ListRowLayout
            icon="slider.horizontal.3"
            label={gt`More settings`}
            detail={expanded ? gt`Hide` : gt`Notifications & sharing`}
            accessory={
              <SymbolView
                name={expanded ? "chevron.up" : "chevron.down"}
                size={16}
                tintColorClassName="accent-chevron"
                type="monochrome"
                weight="semibold"
              />
            }
          />
        </RowPressable>

        {expanded ? (
          <View>
            {/* 1. Notify this phone when an agent finishes */}
            <SettingsSwitchRow
              icon="bell.badge"
              label={gt`Notify this phone when an agent finishes`}
              subtitle={gt`Alert you when a task completes or needs your reply.`}
              separated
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

            {/* 2. Show agent progress on the Lock Screen */}
            <SettingsSwitchRow
              icon="iphone"
              label={gt`Show agent progress on the Lock Screen`}
              subtitle={gt`See live updates without opening the app.`}
              separated
              value={liveActivityOn}
              disabled={busy}
              onValueChange={(next) => void handleToggleLiveActivity(next)}
            />

            {/* 3. Share code hosting logins across computers (only when 2+ computers connected) */}
            {connectedComputerCount >= 2 ? (
              <RowPressable
                accessibilityRole="button"
                accessibilityState={{ expanded: prRoutingExpanded }}
                onPress={() => setPrRoutingExpanded((open) => !open)}
                className="bg-grouped-card"
              >
                <ListRowLayout
                  icon="arrow.triangle.branch"
                  label={gt`Share code hosting logins across my computers`}
                  description={gt`If one computer is signed in to GitHub, your other computers can use it too.`}
                  separated
                  accessory={
                    <SymbolView
                      name={prRoutingExpanded ? "chevron.up" : "chevron.down"}
                      size={16}
                      tintColorClassName="accent-chevron"
                      type="monochrome"
                      weight="semibold"
                    />
                  }
                />
              </RowPressable>
            ) : null}
          </View>
        ) : null}
      </SettingsSection>
      {expanded && connectedComputerCount >= 2 && prRoutingExpanded ? (
        <PullRequestRoutingSettings />
      ) : null}
    </>
  );
}
