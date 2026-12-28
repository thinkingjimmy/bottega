/**
 * [INPUT]: Managed host snapshots, device notice receipts and explicit user gestures.
 * [OUTPUT]: A nonblocking sign-in toast and the review actions on the Connect page.
 * [POS]: Shared by the desktop renderer and the web app, independent of task notification modes.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useAtomValue } from "@effect/atom-react";
import { useLocation, useNavigate } from "@tanstack/react-router";
import {
  deviceNotices,
  deviceNoticeText,
  type DeviceNoticeEntry,
} from "@t3tools/client-runtime/connect-device-notices";
import { AuthSettingsWriteScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { msg, useMessages } from "gt-react";
import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from "react";

import { Button } from "~/components/ui/button";
import { toastManager } from "~/components/ui/toast";
import { stackedThreadToast } from "~/components/ui/toastHelpers";
import { useFormattingLocale } from "~/i18n/I18nProvider";
import { useEnvironmentScope } from "~/state/session";
import { authEnvironment } from "~/state/auth";
import { useEnvironmentQuery } from "~/state/query";
import { useAtomCommand } from "~/state/use-atom-command";

const STORAGE_KEY = "bottega.connect.device-notices";
deviceNotices.persist({
  read: () => localStorage.getItem(STORAGE_KEY),
  write: (value) => localStorage.setItem(STORAGE_KEY, value),
});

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

export function DeviceNoticeToast() {
  const group = useNotices().pending[0];
  const m = useMessages();
  const locale = useFormattingLocale();
  const navigate = useNavigate();
  const shown = useRef<{ id: string; key: string } | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keep one imperative toast in sync with the next outstanding event
  useEffect(() => {
    const first = group?.entries[0];
    // A close click removes the old toast after calling onClose. The next event needs its own id.
    if (shown.current && shown.current.key !== group?.key) {
      toastManager.close(shown.current.id);
      shown.current = null;
    }
    if (!group || !first) return;
    const text = deviceNoticeText(first, m, locale);
    const read = () => void deviceNotices.read(group);
    const options = stackedThreadToast({
      type: group.light ? "info" : "warning",
      title: <span data-broadcast-private>{text.title}</span>,
      description: (
        <span data-broadcast-private>
          {group.light ? text.time : text.detail}
          {group.entries.length > 1 ? `  +${group.entries.length - 1}` : null}
        </span>
      ),
      timeout: 0,
      actionProps: {
        children: text.view,
        onClick: () => {
          read();
          void navigate({
            to: "/settings/access",
            search: { machine: first.environmentId },
            hash: "device-sign-ins",
          });
        },
      },
      data: {
        hideCopyButton: true,
        onClose: read,
        ...(first.canConfirm
          ? {
              secondaryActionProps: {
                children: text.confirm,
                onClick: () => {
                  void deviceNotices.confirm(first).then((ok) => {
                    if (!ok) toastManager.add({ type: "error", title: text.failed });
                  });
                },
              },
            }
          : {}),
      },
    });
    if (shown.current) toastManager.update(shown.current.id, options);
    else shown.current = { key: group.key, id: toastManager.add(options) };
    if (!group.light) return;
    const timer = window.setTimeout(() => deviceNotices.hide(group), 6000);
    return () => window.clearTimeout(timer);
  }, [group, m, locale, navigate]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- close without sending a read receipt when the renderer unmounts
  useEffect(
    () => () => {
      if (shown.current) toastManager.close(shown.current.id);
      shown.current = null;
    },
    [],
  );
  return null;
}

function DeviceSignIn({ entry }: { entry: DeviceNoticeEntry }) {
  const m = useMessages();
  const text = deviceNoticeText(entry, m, useFormattingLocale());
  const canDisconnect = useEnvironmentScope(entry.environmentId, AuthSettingsWriteScope);
  const [disconnecting, setDisconnecting] = useState(false);
  const [busy, setBusy] = useState(false);
  const revoke = useAtomCommand(authEnvironment.disconnectDeviceNotice, { reportFailure: false });
  const disconnect = async () => {
    if (!deviceNotices.getSnapshot().history.some((item) => item.key === entry.key)) return;
    setBusy(true);
    const result = await revoke({
      environmentId: entry.environmentId,
      input: {
        proofKeyThumbprint: entry.thumbprint,
        eventId: entry.eventId,
        occurredAt: entry.occurredAt,
      },
    });
    if (result._tag !== "Success" || !result.value.revoked) {
      toastManager.add({ type: "error", title: text.disconnectFailed });
    }
    setBusy(false);
    setDisconnecting(false);
  };
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 py-3" data-broadcast-private>
      <div className="min-w-0 flex-1 basis-48 wrap-anywhere">
        <p className="text-sm font-medium">
          {disconnecting ? text.disconnectQuestion : text.signIn}
        </p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {text.time}
          {entry.confirmed ? (
            <span role="status" className="ms-2 text-success-foreground">
              {text.confirmed}
            </span>
          ) : null}
        </p>
      </div>
      <div
        role="group"
        aria-label={text.signIn}
        className="ms-auto flex flex-wrap items-center justify-end gap-2"
      >
        {disconnecting ? (
          <Button size="xs" variant="ghost" disabled={busy} onClick={() => setDisconnecting(false)}>
            {m(msg("Cancel"))}
          </Button>
        ) : entry.canConfirm ? (
          <Button
            size="xs"
            variant="outline"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void deviceNotices
                .confirm(entry)
                .then((ok) => {
                  if (!ok) toastManager.add({ type: "error", title: text.failed });
                })
                .finally(() => setBusy(false));
            }}
          >
            {text.confirm}
          </Button>
        ) : null}
        {canDisconnect ? (
          <Button
            size="xs"
            disabled={busy}
            variant={disconnecting ? "destructive" : "ghost"}
            onClick={() => (disconnecting ? void disconnect() : setDisconnecting(true))}
          >
            {text.disconnect}
          </Button>
        ) : null}
      </div>
    </li>
  );
}

export function DeviceNoticeHistory() {
  const { history } = useNotices();
  const m = useMessages();
  const review = useLocation({ select: (location) => location.hash === "device-sign-ins" });
  if (!history.length) return null;
  return (
    <details
      id="device-sign-ins"
      open={review}
      className="scroll-mt-4 rounded-xl border border-border bg-card px-4"
    >
      <summary className="cursor-pointer rounded-md py-3 text-sm font-medium focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset focus-visible:outline-none">
        {m(msg("Device sign-ins"))}
      </summary>
      <ul className="divide-y divide-border">
        {history.map((entry) => (
          <DeviceSignIn key={entry.key} entry={entry} />
        ))}
      </ul>
    </details>
  );
}
