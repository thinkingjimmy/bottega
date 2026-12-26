/**
 * [INPUT]: Host access snapshots, this client's key and an authenticated notice command.
 * [OUTPUT]: Current device history, persistent warnings and grouped, recognized arrivals.
 * [POS]: Both clients share the exact-event rules. Names and addresses never identify events.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { AuthConnectDevice } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import {
  CONNECT_NOTICE_LIFETIME_MS,
  type ConnectNoticeRequest,
  type ConnectNoticeResult,
} from "@t3tools/contracts/bottega";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import * as DateTime from "effect/DateTime";
import { msg, type M } from "gt-i18n";

type Sync = (request: ConnectNoticeRequest) => Promise<ConnectNoticeResult | null>;
interface Host {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly devices: ReadonlyArray<AuthConnectDevice>;
  readonly ownKey: string | null;
}

export interface DeviceNoticeEntry {
  readonly key: string;
  readonly eventId: string | null;
  readonly environmentId: EnvironmentId;
  readonly computer: string;
  readonly device: string | undefined;
  readonly thumbprint: string;
  readonly occurredAt: number;
  readonly canConfirm: boolean;
  readonly lightGroup: string | null;
}

export interface DeviceNoticeGroup {
  readonly key: string;
  readonly light: boolean;
  readonly entries: readonly DeviceNoticeEntry[];
}

interface RecordState {
  readonly entry: DeviceNoticeEntry;
  readonly sync: Sync | null;
  readonly read: boolean;
}
interface Snapshot {
  readonly pending: readonly DeviceNoticeGroup[];
  readonly history: readonly DeviceNoticeEntry[];
}

export function deviceNoticeText(entry: DeviceNoticeEntry, m: M) {
  const device = entry.device ?? m(msg("Unknown device"));
  const computer = entry.computer;
  const time = new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(entry.occurredAt);
  return {
    title: entry.lightGroup
      ? m(msg`${{ device }} first connected to ${{ computer }}`)
      : m(msg`New device signed in to ${{ computer }}`),
    time,
    detail: `${device} · ${time}`,
    view: m(msg("View devices")),
    disconnect: m(msg("Disconnect")),
    disconnectQuestion: m(msg`Disconnect ${{ device }} from ${{ computer }}?`),
    disconnectFailed: m(msg("Could not disconnect this device. Try again.")),
    confirm: m(msg("This is my device")),
    failed: m(msg("Could not confirm this device. Try again.")),
  };
}

export function createDeviceNotices(enabled = !isHidden("connect-notice-sync")) {
  const listeners = new Set<() => void>();
  const hosts = new Map<EnvironmentId, ReadonlyArray<RecordState>>();
  const versions = new Map<EnvironmentId, symbol>();
  // Local dismissals survive a transport change. Never mark a remote event read on a timer.
  const dismissed = new Map<string, { expires: number; lightOnly: boolean }>();
  let snapshot: Snapshot = { pending: [], history: [] };

  function publish() {
    const now = DateTime.nowUnsafe().epochMilliseconds;
    for (const [key, { expires }] of dismissed) if (expires <= now) dismissed.delete(key);
    const records = [...hosts.values()]
      .flat()
      .sort((a, b) => b.entry.occurredAt - a.entry.occurredAt);
    const groups = new Map<string, DeviceNoticeEntry[]>();
    for (const { entry, read } of records) {
      const hidden = dismissed.get(entry.key);
      if (read || (hidden && (!hidden.lightOnly || entry.lightGroup))) continue;
      const key = entry.lightGroup ?? entry.key;
      const group = groups.get(key) ?? [];
      group.push(entry);
      groups.set(key, group);
    }
    const pending = [...groups].map(([key, entries]) => ({
      key,
      light: entries[0]!.lightGroup !== null,
      entries,
    }));
    pending.sort((a, b) => Number(a.light) - Number(b.light));
    snapshot = { pending, history: records.map((record) => record.entry) };
    for (const listener of listeners) listener();
  }

  async function observe(host: Host, sync: Sync) {
    const { environmentId, ownKey } = host;
    const version = Symbol();
    versions.set(environmentId, version);
    const devices = host.devices.filter(
      (d) => d.proofKeyThumbprint !== ownKey && !d.notice?.approved,
    );
    const keyOf = (device: AuthConnectDevice) =>
      JSON.stringify([
        environmentId,
        ownKey,
        device.proofKeyThumbprint,
        device.client?.signInId,
        device.notice?.eventId ?? device.approvedAt.epochMilliseconds,
        device.notice?.verified,
      ]);
    // Remove obsolete actions before awaiting any network response for the next snapshot.
    const previous = hosts.get(environmentId);
    if (previous) {
      const active = new Set(devices.map(keyOf));
      const retained = previous.filter((row) => active.has(row.entry.key));
      if (retained.length !== previous.length) {
        hosts.set(environmentId, retained);
        publish();
      }
    }
    const rows = await Promise.all(
      devices.map(async (device): Promise<RecordState> => {
        const { notice, client, proofKeyThumbprint: thumbprint } = device;
        const occurredAt = notice?.occurredAt ?? device.approvedAt.epochMilliseconds;
        const eventId = notice?.eventId ?? null;
        const login = client?.signInId;
        const key = keyOf(device);
        const command = enabled && notice?.verified && login ? sync : null;
        const reply =
          command && eventId
            ? await command({ eventId, action: "inspect" }).catch(() => null)
            : null;
        const result = reply?.eventId === eventId ? reply : null;
        return {
          entry: {
            key,
            environmentId,
            thumbprint,
            eventId,
            occurredAt,
            computer: host.label,
            device: client?.label ?? client?.browser ?? client?.os,
            canConfirm:
              !!result?.canConfirm && (result.status === "unread" || result.status === "read"),
            lightGroup:
              result?.status === "recognized" && !notice?.reauthorized
                ? JSON.stringify([thumbprint, login])
                : null,
          },
          read: result?.status === "read",
          sync: result && result.status !== "unavailable" ? command : null,
        };
      }),
    );
    if (versions.get(environmentId) !== version) return;
    hosts.set(environmentId, rows);
    publish();
  }

  function remove(environmentId: EnvironmentId) {
    versions.delete(environmentId);
    if (hosts.delete(environmentId)) publish();
  }

  function hide(group: DeviceNoticeGroup, lightOnly = true) {
    const expires = DateTime.nowUnsafe().epochMilliseconds + CONNECT_NOTICE_LIFETIME_MS;
    for (const entry of group.entries) dismissed.set(entry.key, { expires, lightOnly });
    publish();
  }

  function current(entry: DeviceNoticeEntry) {
    return hosts.get(entry.environmentId)?.find((row) => row.entry.key === entry.key);
  }

  async function read(group: DeviceNoticeGroup) {
    hide(group, false);
    await Promise.all(
      group.entries.map(async (entry) => {
        const row = current(entry);
        if (!row?.sync || !entry.eventId || row.read) return;
        await row.sync({ eventId: entry.eventId, action: "read" }).catch(() => null);
      }),
    );
  }

  async function confirm(entry: DeviceNoticeEntry) {
    const row = current(entry);
    if (!row?.sync || !row.entry.canConfirm || !entry.eventId) return false;
    const reply = await row.sync({ eventId: entry.eventId, action: "confirm" }).catch(() => null);
    if (reply?.eventId !== entry.eventId || reply.status !== "read" || !current(entry))
      return false;
    hosts.set(
      entry.environmentId,
      hosts
        .get(entry.environmentId)!
        .map((record) =>
          record.entry.key === entry.key
            ? { ...record, read: true, entry: { ...record.entry, canConfirm: false } }
            : record,
        ),
    );
    dismissed.set(entry.key, {
      expires: DateTime.nowUnsafe().epochMilliseconds + CONNECT_NOTICE_LIFETIME_MS,
      lightOnly: false,
    });
    publish();
    return true;
  }

  return {
    observe,
    remove,
    read,
    hide,
    confirm,
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export const deviceNotices = createDeviceNotices();
