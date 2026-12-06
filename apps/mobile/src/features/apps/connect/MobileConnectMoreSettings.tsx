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
import { Linking, Pressable, Switch, View } from "react-native";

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
import { PullRequestRoutingSettings } from "../../connection/PullRequestRoutingSettings";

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
    <View className="gap-2.5">
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        onPress={() => {
          const next = !expanded;
          setExpanded(next);
          if (next) refreshOsNotificationPermission();
        }}
        className="flex-row items-center justify-between rounded-[24px] bg-grouped-card px-4 py-4 active:opacity-80"
      >
        <Text className="text-[15px] font-t3-medium text-foreground">{gt`More settings`}</Text>
        <View className="flex-row items-center gap-1.5">
          <Text className="text-[12.5px] text-foreground-muted">
            {expanded ? gt`Hide` : gt`Notifications & sharing`}
          </Text>
          <SymbolView
            name={expanded ? "chevron.up" : "chevron.down"}
            size={13}
            tintColorClassName="accent-foreground-muted"
            type="monochrome"
          />
        </View>
      </Pressable>

      {expanded ? (
        <View className="overflow-hidden rounded-[24px] bg-grouped-card">
          {/* 1. Notify this phone when an agent finishes */}
          <View className="gap-2.5 px-4 py-3.5">
            <View className="flex-row items-start gap-3">
              <View className="mt-0.5">
                <SymbolView
                  name="bell.badge"
                  size={20}
                  tintColorClassName="accent-foreground"
                  type="monochrome"
                />
              </View>
              <View className="min-w-0 flex-1">
                <Text className="text-[15px] font-t3-medium text-foreground">
                  {gt`Notify this phone when an agent finishes`}
                </Text>
                <Text className="mt-0.5 text-[12.5px] leading-[18px] text-foreground-muted">
                  {gt`Alert you when a task completes or needs your reply.`}
                </Text>
              </View>
              <Switch
                accessibilityLabel={gt`Notify this phone when an agent finishes`}
                value={notificationsOn}
                disabled={busy}
                onValueChange={(next) => void handleToggleNotifications(next)}
              />
            </View>

            {osPermStatus === "denied" ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => void Linking.openSettings()}
                className="ml-8 flex-row items-center justify-between gap-2 rounded-xl bg-screen px-3 py-2.5 active:opacity-75"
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
                  <Text className="text-xs text-foreground-muted">
                    {gt`System notifications are off`}
                  </Text>
                </View>
                <Text className="text-xs font-t3-semibold text-foreground">
                  {gt`Open Settings ›`}
                </Text>
              </Pressable>
            ) : null}
          </View>

          <View className="ml-12 h-px bg-border/60" />

          {/* 2. Show agent progress on the Lock Screen */}
          <View className="flex-row items-start gap-3 px-4 py-3.5">
            <View className="mt-0.5">
              <SymbolView
                name="iphone"
                size={20}
                tintColorClassName="accent-foreground"
                type="monochrome"
              />
            </View>
            <View className="min-w-0 flex-1">
              <Text className="text-[15px] font-t3-medium text-foreground">
                {gt`Show agent progress on the Lock Screen`}
              </Text>
              <Text className="mt-0.5 text-[12.5px] leading-[18px] text-foreground-muted">
                {gt`See live updates without opening the app.`}
              </Text>
            </View>
            <Switch
              accessibilityLabel={gt`Show agent progress on the Lock Screen`}
              value={liveActivityOn}
              disabled={busy}
              onValueChange={(next) => void handleToggleLiveActivity(next)}
            />
          </View>

          {/* 3. Share code hosting logins across computers (only when 2+ computers connected) */}
          {connectedComputerCount >= 2 ? (
            <>
              <View className="ml-12 h-px bg-border/60" />
              <Pressable
                accessibilityRole="button"
                onPress={() => setPrRoutingExpanded((open) => !open)}
                className="flex-row items-start gap-3 px-4 py-3.5 active:opacity-80"
              >
                <View className="mt-0.5">
                  <SymbolView
                    name="arrow.triangle.branch"
                    size={20}
                    tintColorClassName="accent-foreground"
                    type="monochrome"
                  />
                </View>
                <View className="min-w-0 flex-1">
                  <Text className="text-[15px] font-t3-medium text-foreground">
                    {gt`Share code hosting logins across my computers`}
                  </Text>
                  <Text className="mt-0.5 text-[12.5px] leading-[18px] text-foreground-muted">
                    {gt`If one computer is signed in to GitHub, your other computers can use it too.`}
                  </Text>
                </View>
                <View className="mt-1">
                  <SymbolView
                    name={prRoutingExpanded ? "chevron.down" : "chevron.right"}
                    size={14}
                    tintColorClassName="accent-foreground-muted"
                    type="monochrome"
                  />
                </View>
              </Pressable>
              {prRoutingExpanded ? (
                <View className="px-3 pb-3">
                  <PullRequestRoutingSettings />
                </View>
              ) : null}
            </>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
