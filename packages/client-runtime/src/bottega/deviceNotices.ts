/**
 * [INPUT]: Host access snapshots, this client's key, its own storage and an authenticated notice command.
 * [OUTPUT]: Pending sign-in notices and the live entries from the notice opened for review.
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
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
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
  readonly confirmed: boolean;
  readonly lightGroup: string | null;
}

export interface DeviceNoticeGroup {
  readonly key: string;
  readonly light: boolean;
  readonly entries: readonly DeviceNoticeEntry[];
}

export interface DeviceNoticeReview extends DeviceNoticeEntry {
  readonly busy: "confirm" | "disconnect" | undefined;
}

/** This client's own memory of what it showed. A relay receipt is not always possible. */
interface NoticeStorage {
  readonly read: () => string | null;
  readonly write: (value: string) => void;
}

// Per computer, the logins that are not news. "light" covers only a recognized arrival.
const NoticeMemory = Schema.Record(
  Schema.String,
  Schema.Record(Schema.String, Schema.Literals(["seen", "light"])),
);
type NoticeMemory = typeof NoticeMemory.Type;
const decodeMemory = Schema.decodeUnknownOption(Schema.fromJsonString(NoticeMemory));

// The same login keeps this when its computer gives it an event, or verifies it, after an update.
// A new sign-in, a renewed trust and a login that was replaced and came back do not.
const loginOf = ({ proofKeyThumbprint, client, approvedAt, notice }: AuthConnectDevice) =>
  JSON.stringify([
    proofKeyThumbprint,
    client?.signInId,
    approvedAt.epochMilliseconds,
    notice?.reauthorized ? notice.eventId : null,
  ]);

interface RecordState {
  readonly login: string;
  readonly entry: DeviceNoticeEntry;
  readonly sync: Sync | null;
  readonly read: boolean;
}
interface Snapshot {
  readonly pending: readonly DeviceNoticeGroup[];
  readonly review: readonly DeviceNoticeReview[];
}

export function deviceNoticeText(entry: DeviceNoticeEntry, m: M, locale: string | undefined) {
  const device = entry.device ?? m(msg("Unknown device"));
  const computer = entry.computer;
  const time = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(entry.occurredAt);
  return {
    title: entry.lightGroup
      ? m(msg`${{ device }} first connected to ${{ computer }}`)
      : m(msg`New device signed in to ${{ computer }}`),
    time,
    detail: `${device} · ${time}`,
    signIn: m(msg`${{ device }} signed in to ${{ computer }}`),
    confirmed: m(msg("Device confirmed")),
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
  const confirmations = new Map<string, Promise<boolean>>();
  const disconnecting = new Set<string>();
  // Local dismissals survive a transport change. Never mark a remote event read on a timer.
  const dismissed = new Map<string, { expires: number; lightOnly: boolean; confirmed?: true }>();
  let snapshot: Snapshot = { pending: [], review: [] };
  let storage: NoticeStorage | undefined;
  let memory: NoticeMemory = {};
  const looked = new Map<EnvironmentId, ReadonlySet<string>>();

  /** Undefined when the storage cannot be read, as on a phone that is still locked. */
  function recall(): NoticeMemory | undefined {
    if (!storage) return undefined;
    try {
      return Option.getOrElse(decodeMemory(storage.read()), () => ({}));
    } catch {
      return undefined;
    }
  }
  function remember(
    id: EnvironmentId,
    change: (known: NoticeMemory[string]) => NoticeMemory[string],
  ) {
    // Another window of this client can have written since.
    const saved = recall();
    const known = { ...memory[id] };
    for (const [login, value] of Object.entries(saved?.[id] ?? {}))
      if (known[login] !== "seen") known[login] = value;
    memory = { ...memory, ...saved, [id]: change(known) };
    if (!saved || JSON.stringify(saved) === JSON.stringify(memory)) return;
    try {
      storage?.write(JSON.stringify(memory));
    } catch {
      // The warning shows again after a restart.
    }
  }

  function publish(review: readonly DeviceNoticeEntry[] = snapshot.review) {
    const now = DateTime.nowUnsafe().epochMilliseconds;
    for (const [key, { expires }] of dismissed) if (expires <= now) dismissed.delete(key);
    const records = [...hosts.values()]
      .flat()
      .sort((a, b) => b.entry.occurredAt - a.entry.occurredAt);
    const groups = new Map<string, DeviceNoticeEntry[]>();
    for (const { entry, read, login } of records) {
      const known = memory[entry.environmentId]?.[login];
      if (known === "seen" || (known === "light" && entry.lightGroup)) continue;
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
    // Follow changes to the selected events, never a later login on the same device.
    snapshot = {
      pending,
      review: review.flatMap((entry) => {
        const row = current(entry);
        if (!row) return [];
        const busy = confirmations.has(entry.key)
          ? "confirm"
          : disconnecting.has(entry.key)
            ? "disconnect"
            : undefined;
        return { ...row.entry, busy };
      }),
    };
    for (const listener of listeners) listener();
  }

  async function observe(host: Host, sync: Sync) {
    const { environmentId, ownKey } = host;
    const version = Symbol();
    versions.set(environmentId, version);
    // The logins a computer already has when this client first sees it are history, not news. A
    // storage that was locked at the first look starts no history later.
    const logins = new Set(host.devices.map(loginOf));
    const before = looked.get(environmentId);
    const saved = recall();
    const isFirst = before === undefined && saved !== undefined && !saved[environmentId];
    looked.set(environmentId, logins);
    remember(environmentId, (known) =>
      isFirst
        ? Object.fromEntries([...logins].map((login) => [login, "seen"]))
        : // Later in a run, another window can know a login that this snapshot does not have yet.
          Object.fromEntries(
            Object.entries(known).filter(
              ([login]) => logins.has(login) || (before !== undefined && !before.has(login)),
            ),
          ),
    );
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
        // A read receipt alone never means the user confirmed this device.
        const confirmed =
          result?.confirmed === true ||
          result?.status === "recognized" ||
          dismissed.get(key)?.confirmed === true;
        return {
          login: loginOf(device),
          entry: {
            key,
            environmentId,
            thumbprint,
            eventId,
            occurredAt,
            computer: host.label,
            device: client?.label ?? client?.browser ?? client?.os,
            confirmed,
            canConfirm:
              !confirmed &&
              !!result?.canConfirm &&
              (result.status === "unread" || result.status === "read"),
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

  function dismiss(group: DeviceNoticeGroup, reason: "timeout" | "dismiss" | "review") {
    const expires = DateTime.nowUnsafe().epochMilliseconds + CONNECT_NOTICE_LIFETIME_MS;
    const lightOnly = reason === "timeout";
    for (const entry of group.entries) {
      dismissed.set(entry.key, { expires, lightOnly });
      const login = current(entry)?.login;
      if (login)
        remember(entry.environmentId, (known) => ({
          ...known,
          [login]: lightOnly && known[login] !== "seen" ? "light" : "seen",
        }));
    }
    publish(reason === "review" ? group.entries : snapshot.review);
  }

  function current(entry: DeviceNoticeEntry) {
    return hosts.get(entry.environmentId)?.find((row) => row.entry.key === entry.key);
  }

  async function read(group: DeviceNoticeGroup, intent: "dismiss" | "review" = "dismiss") {
    dismiss(group, intent);
    await Promise.all(
      group.entries.map(async (entry) => {
        const row = current(entry);
        if (!row?.sync || !entry.eventId || row.read) return;
        await row.sync({ eventId: entry.eventId, action: "read" }).catch(() => null);
      }),
    );
  }

  async function confirmOnce(entry: DeviceNoticeEntry) {
    const row = current(entry);
    if (!row?.sync || !row.entry.canConfirm || !entry.eventId) return false;
    const reply = await row.sync({ eventId: entry.eventId, action: "confirm" }).catch(() => null);
    if (reply?.eventId !== entry.eventId || reply.status !== "read" || !current(entry))
      return false;
    hosts.set(
      entry.environmentId,
      hosts.get(entry.environmentId)!.map((record) =>
        record.entry.key === entry.key
          ? {
              ...record,
              read: true,
              entry: { ...record.entry, confirmed: true, canConfirm: false },
            }
          : record,
      ),
    );
    dismissed.set(entry.key, {
      expires: DateTime.nowUnsafe().epochMilliseconds + CONNECT_NOTICE_LIFETIME_MS,
      lightOnly: false,
      confirmed: true,
    });
    remember(entry.environmentId, (known) => ({ ...known, [row.login]: "seen" }));
    return true;
  }

  return {
    /** Set once by the platform, before the first snapshot. */
    persist(next: NoticeStorage) {
      storage = next;
    },
    observe,
    remove,
    read,
    hide: (group: DeviceNoticeGroup) => dismiss(group, "timeout"),
    // Keep the only retry path open while a request is in flight.
    closeReview() {
      if (!snapshot.review.some((entry) => entry.busy)) publish([]);
    },
    async disconnect(entry: DeviceNoticeReview, run: () => Promise<void>) {
      if (!snapshot.review.some((item) => item.key === entry.key && !item.busy)) return;
      disconnecting.add(entry.key);
      publish();
      try {
        await run();
      } finally {
        disconnecting.delete(entry.key);
        publish();
      }
    },
    confirm(entry: DeviceNoticeEntry) {
      const active = confirmations.get(entry.key);
      if (active) return active;
      if (disconnecting.has(entry.key)) return Promise.resolve(false);
      const result = confirmOnce(entry).finally(() => {
        confirmations.delete(entry.key);
        publish();
      });
      confirmations.set(entry.key, result);
      publish();
      return result;
    },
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
