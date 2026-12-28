/**
 * [INPUT]: Managed host snapshots, device notice receipts and explicit user gestures.
 * [OUTPUT]: A sign-in toast with on-demand review of the selected sign-in.
 * [POS]: Shared by the desktop renderer and the web app, independent of task notification modes.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useAtomValue } from "@effect/atom-react";
import {
  deviceNotices,
  deviceNoticeText,
  type DeviceNoticeEntry,
  type DeviceNoticeReview,
} from "@t3tools/client-runtime/connect-device-notices";
import { AuthSettingsWriteScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { msg, useMessages } from "gt-react";
import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from "react";

import { DialogWindow } from "~/components/DialogWindow";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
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

function confirmDevice(entry: DeviceNoticeEntry, failure: string) {
  void deviceNotices.confirm(entry).then((ok) => {
    if (!ok) toastManager.add({ type: "error", title: failure });
  });
}

export function DeviceNoticeToast() {
  const { pending, review } = useSyncExternalStore(
    deviceNotices.subscribe,
    deviceNotices.getSnapshot,
  );
  const group = review.length ? undefined : pending[0];
  const m = useMessages();
  const locale = useFormattingLocale();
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
        "aria-haspopup": "dialog",
        onClick: () => void deviceNotices.read(group, "review"),
      },
      data: {
        hideCopyButton: true,
        onClose: () => void deviceNotices.read(group),
        ...(first.canConfirm
          ? {
              secondaryActionProps: {
                children: text.confirm,
                onClick: () => confirmDevice(first, text.failed),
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
  }, [group, m, locale]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- close without sending a read receipt when the renderer unmounts
  useEffect(
    () => () => {
      if (shown.current) toastManager.close(shown.current.id);
      shown.current = null;
    },
    [],
  );
  if (!review.length) return null;
  return (
    <DialogWindow onWindowClosed={deviceNotices.closeReview}>
      <Dialog
        open
        onOpenChange={(open) => {
          if (!open) deviceNotices.closeReview();
        }}
      >
        <DialogPopup showCloseButton={!review.some((entry) => entry.busy)}>
          <DialogHeader>
            <DialogTitle>{m(msg("Devices"))}</DialogTitle>
          </DialogHeader>
          <DialogPanel>
            <ul className="divide-y divide-border">
              {review.map((entry) => (
                <DeviceSignIn key={entry.key} entry={entry} />
              ))}
            </ul>
          </DialogPanel>
        </DialogPopup>
      </Dialog>
    </DialogWindow>
  );
}

function DeviceSignIn({ entry }: { entry: DeviceNoticeReview }) {
  const m = useMessages();
  const text = deviceNoticeText(entry, m, useFormattingLocale());
  const canDisconnect = useEnvironmentScope(entry.environmentId, AuthSettingsWriteScope);
  const [disconnecting, setDisconnecting] = useState(false);
  const busy = !!entry.busy;
  const revoke = useAtomCommand(authEnvironment.disconnectDeviceNotice, { reportFailure: false });
  const disconnect = async () => {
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
            onClick={() => confirmDevice(entry, text.failed)}
          >
            {text.confirm}
          </Button>
        ) : null}
        {canDisconnect ? (
          <Button
            size="xs"
            disabled={busy}
            variant={disconnecting ? "destructive" : "ghost"}
            onClick={() => {
              if (disconnecting) void deviceNotices.disconnect(entry, disconnect);
              else setDisconnecting(true);
            }}
          >
            {text.disconnect}
          </Button>
        ) : null}
      </div>
    </li>
  );
}
