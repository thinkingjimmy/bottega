/**
 * [INPUT]: Host access snapshots, this client's key, its own storage and an authenticated notice command.
 * [OUTPUT]: One pending notice per sign-in, whatever computers it reached, and the live entries of the notice opened for review.
 * [POS]: Both clients share the exact-event rules. Names and addresses never identify events.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { AuthConnectDevice } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { type ConnectNoticeRequest, type ConnectNoticeResult } from "@t3tools/contracts/bottega";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { msg, part, plural, type M } from "gt-i18n";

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
}

/** One sign-in, with the computers it reached. The newest arrival is first. */
export interface DeviceNoticeGroup {
  readonly key: string;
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

// The devices of the account reach a computer that just joined, so its first minutes are no news.
const SETTLE_MS = 10 * 60_000;

// Per computer, when this client first saw it and the logins that are not news. "read" is this
// user's own answer here and holds on every computer. A number is when this client first saw the
// computer that reported the login, and LOCAL holds only where it was reported.
const LOCAL = Number.MAX_SAFE_INTEGER;
const NoticeMemory = Schema.Record(
  Schema.String,
  Schema.Struct({
    since: Schema.optionalKey(Schema.Number),
    logins: Schema.Record(Schema.String, Schema.Union([Schema.Literal("read"), Schema.Number])),
  }),
);
type NoticeMemory = typeof NoticeMemory.Type;
type ComputerMemory = NoticeMemory[string];
type Known = ComputerMemory["logins"][string];
const decodeMemory = Schema.decodeUnknownOption(Schema.fromJsonString(NoticeMemory));
// Until 0.2.13: no time, and the trust time in each login. Its unread warnings must not get lost.
const decodeUntimedMemory = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Record(Schema.String, Schema.Record(Schema.String, Schema.Literals(["seen", "light"]))),
  ),
);

// The same login keeps this on every computer, and when a computer gives it an event, or verifies
// it, after an update. A new sign-in, a renewed trust and a login without an id are on their own.
const loginOf = ({ proofKeyThumbprint, client, notice, approvedAt }: AuthConnectDevice) =>
  JSON.stringify([
    proofKeyThumbprint,
    client?.signInId ?? approvedAt.epochMilliseconds,
    notice?.reauthorized ? notice.eventId : null,
  ]);

interface RecordState {
  readonly login: string;
  readonly entry: DeviceNoticeEntry;
  readonly sync: Sync | null;
}
interface Snapshot {
  readonly pending: readonly DeviceNoticeGroup[];
  readonly review: readonly DeviceNoticeReview[];
}

const formatTime = (time: number, locale: string | undefined) =>
  new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(time);

export function deviceNoticeText({ entries }: DeviceNoticeGroup, m: M, locale: string | undefined) {
  const device = entries[0]!.device ?? m(msg("Unknown device"));
  const count = entries.length;
  const reach =
    count === 1
      ? m(msg`Can use ${{ computer: entries[0]!.computer }}`)
      : m(
          msg`${plural({ count }, { one: part`Can use ${{ count }} computer`, other: part`Can use ${{ count }} computers` })}`,
        );
  return {
    title: m(msg`${{ device }} signed in to your account`),
    detail: `${reach} · ${formatTime(Math.min(...entries.map((entry) => entry.occurredAt)), locale)}`,
    view: m(msg("View devices")),
    confirm: m(msg("This is my device")),
    failed: m(msg("Could not confirm this device. Try again.")),
  };
}

export function deviceSignInText(entry: DeviceNoticeEntry, m: M, locale: string | undefined) {
  const device = entry.device ?? m(msg("Unknown device"));
  const computer = entry.computer;
  return {
    signIn: m(msg`${{ device }} signed in to ${{ computer }}`),
    time: formatTime(entry.occurredAt, locale),
    confirmed: m(msg("Device confirmed")),
    disconnect: m(msg("Disconnect")),
    disconnectQuestion: m(msg`Disconnect ${{ device }} from ${{ computer }}?`),
    disconnectFailed: m(msg("Could not disconnect this device. Try again.")),
    confirm: m(msg("This is my device")),
    failed: m(msg("Could not confirm this device. Try again.")),
  };
}

/** What holds on more computers: the user's own answer, then the computer seen first. */
const stronger = (a: Known | undefined, b: Known): Known =>
  a === "read" || b === "read" ? "read" : Math.min(a ?? b, b);

function parseMemory(text: string | null): NoticeMemory {
  const memory = Option.getOrUndefined(decodeMemory(text));
  if (memory) return memory;
  const untimed = Option.getOrElse(decodeUntimedMemory(text), () => ({}));
  return Object.fromEntries(
    Object.entries(untimed).map(([id, logins]) => [
      id,
      {
        since: 0,
        logins: Object.fromEntries(
          Object.keys(logins).map((login) => {
            const [key, signInId, approvedAt, event] = JSON.parse(login) as unknown[];
            return [JSON.stringify([key, signInId ?? approvedAt, event ?? null]), 0];
          }),
        ),
      },
    ]),
  );
}

export function createDeviceNotices(enabled = !isHidden("connect-notice-sync")) {
  const listeners = new Set<() => void>();
  const hosts = new Map<EnvironmentId, ReadonlyArray<RecordState>>();
  const versions = new Map<EnvironmentId, symbol>();
  const confirmations = new Map<string, Promise<boolean>>();
  const disconnecting = new Set<string>();
  // The login that is open for review. Its later computers join it, a later login does not.
  let reviewed: string | undefined;
  let snapshot: Snapshot = { pending: [], review: [] };
  let storage: NoticeStorage | undefined;
  let memory: NoticeMemory = {};
  const looked = new Map<EnvironmentId, ReadonlySet<string>>();

  /** Undefined when the storage cannot be read, as on a phone that is still locked. */
  function recall(): NoticeMemory | undefined {
    if (!storage) return undefined;
    try {
      return parseMemory(storage.read());
    } catch {
      return undefined;
    }
  }
  function remember(id: EnvironmentId, change: (known: ComputerMemory) => ComputerMemory) {
    // Another window of this client can have written since.
    const saved = recall();
    const logins = { ...memory[id]?.logins };
    for (const [login, value] of Object.entries(saved?.[id]?.logins ?? {}))
      logins[login] = stronger(logins[login], value);
    memory = { ...memory, ...saved, [id]: change({ ...memory[id], ...saved?.[id], logins }) };
    if (!saved || JSON.stringify(saved) === JSON.stringify(memory)) return;
    try {
      storage?.write(JSON.stringify(memory));
    } catch {
      // The warning shows again after a restart.
    }
  }
  const mark = (id: EnvironmentId, login: string, value: Known) => {
    if (stronger(memory[id]?.logins[login], value) === memory[id]?.logins[login]) return;
    remember(id, (known) => ({ ...known, logins: { ...known.logins, [login]: value } }));
  };

  /**
   * Carries what is known of a login to the other computers that have it. A computer vouches only
   * for computers that joined with it or later, also through others: one that someone adds to the
   * account must not be able to hide a login from the ones that were there before.
   */
  function shareMemory() {
    for (const [id, records] of hosts) {
      for (const { login } of records) {
        if (isKnown(id, login)) continue;
        const since = memory[id]?.since;
        for (const other of Object.values(memory)) {
          const value = other.logins[login];
          if (
            value === "read" ||
            (value !== undefined && since !== undefined && value <= since + SETTLE_MS)
          )
            mark(id, login, value);
        }
      }
    }
  }
  const isKnown = (id: EnvironmentId, login: string) => memory[id]?.logins[login] !== undefined;

  function publish() {
    shareMemory();
    const groups = new Map<string, DeviceNoticeEntry[]>();
    const rows = [...hosts.values()].flat().sort((a, b) => b.entry.occurredAt - a.entry.occurredAt);
    for (const { entry, login } of rows) {
      if (isKnown(entry.environmentId, login)) continue;
      groups.set(login, [...(groups.get(login) ?? []), entry]);
    }
    const review = rows.filter((row) => row.login === reviewed);
    if (!review.length) reviewed = undefined;
    snapshot = {
      pending: [...groups].map(([key, entries]) => ({ key, entries })),
      review: review.map(({ entry, login }) => ({
        ...entry,
        busy: confirmations.has(login)
          ? "confirm"
          : disconnecting.has(entry.key)
            ? "disconnect"
            : undefined,
      })),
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
    const now = DateTime.nowUnsafe().epochMilliseconds;
    const isFirst = before === undefined && saved !== undefined && !saved[environmentId];
    looked.set(environmentId, logins);
    remember(environmentId, (known) => {
      const since = isFirst ? now : known.since;
      const isSettling = since !== undefined && since <= now && now < since + SETTLE_MS;
      // Later in a run, another window can know a login that this snapshot does not have yet.
      const kept = Object.entries(known.logins).filter(
        ([login]) => logins.has(login) || (before !== undefined && !before.has(login)),
      );
      return {
        ...(since === undefined ? {} : { since }),
        logins: {
          ...(isSettling ? Object.fromEntries([...logins].map((login) => [login, since])) : {}),
          ...Object.fromEntries(kept),
        },
      };
    });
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
    const rows = devices.map((device): RecordState => {
      const { notice, client, proofKeyThumbprint: thumbprint } = device;
      return {
        login: loginOf(device),
        entry: {
          key: keyOf(device),
          environmentId,
          thumbprint,
          eventId: notice?.eventId ?? null,
          occurredAt: notice?.occurredAt ?? device.approvedAt.epochMilliseconds,
          computer: host.label,
          device: client?.label ?? client?.browser ?? client?.os,
          confirmed: false,
          canConfirm: false,
        },
        sync: enabled && notice?.verified && client?.signInId ? sync : null,
      };
    });
    const inspected = await Promise.all(
      rows.map(async (row): Promise<RecordState> => {
        const { eventId, key } = row.entry;
        // A settled login has nothing to ask the relay, unless the user has it open.
        if (
          !row.sync ||
          !eventId ||
          (isKnown(environmentId, row.login) && row.login !== reviewed)
        ) {
          return { ...row, sync: null };
        }
        const before = previous?.find((old) => old.entry.key === key)?.entry;
        const reply = await row.sync({ eventId, action: "inspect" }).catch(() => null);
        const isConfirmed =
          before?.confirmed === true || (reply?.status === "read" && reply.confirmed === true);
        if (reply?.eventId !== eventId || reply.status === "unavailable") {
          return {
            ...row,
            sync: null,
            entry: { ...row.entry, confirmed: before?.confirmed === true },
          };
        }
        // Only an answer for this event settles it: any computer of the account can confirm a
        // login, also one that was added to hide it ("recognized"). A confirmation counts for the
        // computers that this one can vouch for, a read receipt for this computer alone.
        if (versions.get(environmentId) === version && reply.status === "read") {
          mark(
            environmentId,
            row.login,
            isConfirmed ? (memory[environmentId]?.since ?? LOCAL) : LOCAL,
          );
        }
        return {
          ...row,
          entry: {
            ...row.entry,
            confirmed: isConfirmed,
            canConfirm: !isConfirmed && reply.canConfirm,
          },
        };
      }),
    );
    if (versions.get(environmentId) !== version) return;
    hosts.set(environmentId, inspected);
    publish();
  }

  function remove(environmentId: EnvironmentId) {
    versions.delete(environmentId);
    if (hosts.delete(environmentId)) publish();
  }

  function current(entry: DeviceNoticeEntry) {
    return hosts.get(entry.environmentId)?.find((row) => row.entry.key === entry.key);
  }

  async function read(group: DeviceNoticeGroup, intent: "dismiss" | "review" = "dismiss") {
    const rows = group.entries.flatMap((entry) => current(entry) ?? []);
    for (const row of rows) mark(row.entry.environmentId, row.login, "read");
    if (intent === "review") reviewed = group.key;
    publish();
    await Promise.all(
      rows.map(({ entry: { eventId }, sync }) =>
        eventId ? sync?.({ eventId, action: "read" }).catch(() => null) : null,
      ),
    );
  }

  /** The relay recognizes the sign-in everywhere once one computer saved the answer. */
  async function confirmOnce(login: string) {
    const rows = [...hosts.values()].flat().filter((row) => row.login === login);
    const saved = await Promise.all(
      rows.map(async ({ entry, sync }) => {
        const { eventId } = entry;
        if (!sync || !entry.canConfirm || !eventId) return false;
        const reply = await sync({ eventId, action: "confirm" }).catch(() => null);
        return reply?.eventId === eventId && reply.status === "read" && !!current(entry);
      }),
    );
    if (!saved.includes(true)) return false;
    for (const [id, records] of hosts) {
      if (!records.some((row) => row.login === login)) continue;
      mark(id, login, "read");
      hosts.set(
        id,
        records.map((row) =>
          row.login === login
            ? { ...row, entry: { ...row.entry, confirmed: true, canConfirm: false } }
            : row,
        ),
      );
    }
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
    // Keep the only retry path open while a request is in flight.
    closeReview() {
      if (snapshot.review.some((entry) => entry.busy)) return;
      reviewed = undefined;
      publish();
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
    /** Confirms the sign-in of this entry on every computer it reached. */
    confirm(entry: DeviceNoticeEntry) {
      const login = current(entry)?.login;
      if (login === undefined || disconnecting.has(entry.key)) return Promise.resolve(false);
      const active = confirmations.get(login);
      if (active) return active;
      const result = confirmOnce(login).finally(() => {
        confirmations.delete(login);
        publish();
      });
      confirmations.set(login, result);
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
