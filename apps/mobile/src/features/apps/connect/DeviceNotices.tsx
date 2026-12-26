/**
 * [INPUT]: The phone's managed host snapshots and the user's review gestures.
 * [OUTPUT]: A swipeable sign-in banner and per-host review actions under Connect.
 * [POS]: Approval prompts stay in their own queue. A sign-in never opens a dialog.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useAtomValue } from "@effect/atom-react";
import {
  deviceNotices,
  deviceNoticeText,
  type DeviceNoticeEntry,
} from "@t3tools/client-runtime/connect-device-notices";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { msg, useMessages } from "gt-react-native";
import { useEffect, useEffectEvent, useSyncExternalStore } from "react";
import { View } from "react-native";

import { AppText } from "../../../components/ui/AppText";
import { Button } from "../../../components/ui/Button";
import * as Dialog from "../../../components/ui/Dialog";
import { authEnvironment } from "../../../state/auth";
import { useEnvironmentQuery } from "../../../state/query";
import { useAtomCommand } from "../../../state/use-atom-command";
import { SettingsSection } from "../../settings/components/SettingsSection";
import { TopPushBanner, TopPushOverlayHost } from "../notifications/TopPushBanner";
import { useTopNoticeSlot } from "../notifications/topNoticeSlot";

export function DeviceNoticeWatcher({
  environmentId,
  label,
}: {
  environmentId: EnvironmentId;
  label: string;
}) {
  const access = useEnvironmentQuery(authEnvironment.accessChanges({ environmentId, input: null }));
  const devices = access.data?.type === "snapshot" ? access.data.payload.connectDevices : undefined;
  const ownKey = useAtomValue(authEnvironment.ownConnectKey);
  const sync = useAtomCommand(authEnvironment.syncDeviceNotice, { reportFailure: false });
  const observe = useEffectEvent((host: Parameters<typeof deviceNotices.observe>[0]) => {
    void deviceNotices.observe(host, async (input) => {
      const result = await sync({ environmentId: host.environmentId, input });
      return result._tag === "Success" ? result.value : null;
    });
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- publish new access snapshots to the cross-host notice store
  useEffect(() => {
    if (devices && ownKey !== undefined) observe({ environmentId, label, devices, ownKey });
  }, [devices, ownKey, environmentId, label]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- losing management scope must also remove the host's actions
  useEffect(() => () => deviceNotices.remove(environmentId), [environmentId]);
  return null;
}

const useNotices = () => useSyncExternalStore(deviceNotices.subscribe, deviceNotices.getSnapshot);

export function DeviceNoticeBanner({ onView }: { onView: () => void }) {
  const group = useNotices().pending[0];
  const m = useMessages();
  const visible = useTopNoticeSlot("device", !!group);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- only recognized arrivals time out while the banner owns the top slot
  useEffect(() => {
    if (!visible || !group?.light) return;
    const timer = setTimeout(() => deviceNotices.hide(group), 6000);
    return () => clearTimeout(timer);
  }, [visible, group]);
  const first = group?.entries[0];
  if (!visible || !group || !first) return null;
  const text = deviceNoticeText(first, m);
  const read = () => void deviceNotices.read(group);
  const view = () => {
    read();
    onView();
  };
  return (
    <TopPushOverlayHost>
      <TopPushBanner
        key={group.key}
        title={text.title}
        description={group.light ? text.time : text.detail}
        {...(group.light ? {} : { badge: { kind: "warning" as const } })}
        {...(group.entries.length > 1 ? { meta: `+${group.entries.length - 1}` } : {})}
        onPress={view}
        onDismiss={read}
        action={{ label: text.view, onPress: view }}
      />
    </TopPushOverlayHost>
  );
}

function DeviceSignIn({ entry }: { entry: DeviceNoticeEntry }) {
  const m = useMessages();
  const text = deviceNoticeText(entry, m);
  const revoke = useAtomCommand(authEnvironment.revokeConnectDevice, { reportFailure: false });
  const disconnect = () =>
    Dialog.confirm({
      title: text.disconnectQuestion,
      confirmText: text.disconnect,
      destructive: true,
      onConfirm: () => {
        if (!deviceNotices.getSnapshot().history.some((item) => item.key === entry.key)) return;
        void revoke({
          environmentId: entry.environmentId,
          input: { proofKeyThumbprint: entry.thumbprint },
        }).then((result) => {
          if (result._tag !== "Success" || !result.value.revoked)
            Dialog.alert(text.disconnectFailed);
        });
      },
    });
  return (
    <View className="gap-2 p-4">
      <AppText textRole="body" className="font-t3-medium text-foreground">
        {entry.computer}
      </AppText>
      <AppText textRole="footnote" className="text-foreground-muted">
        {text.detail}
      </AppText>
      <View className="flex-row flex-wrap gap-2">
        {entry.canConfirm ? (
          <Button
            size="compact"
            label={text.confirm}
            onPress={() => {
              void deviceNotices.confirm(entry).then((ok) => {
                if (!ok) Dialog.alert(text.failed);
              });
            }}
          />
        ) : null}
        <Button size="compact" tone="text" label={text.disconnect} onPress={disconnect} />
      </View>
    </View>
  );
}

export function DeviceNoticeHistory() {
  const { history } = useNotices();
  const m = useMessages();
  if (!history.length) return null;
  return (
    <SettingsSection title={m(msg("Device sign-ins"))}>
      {history.map((entry) => (
        <DeviceSignIn key={entry.key} entry={entry} />
      ))}
    </SettingsSection>
  );
}
