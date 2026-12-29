/**
 * [INPUT]: Two private device profiles, scoped endpoints and a table with an independent chart.
 * [OUTPUT]: Tests for local view ownership, bridge capabilities and offline revocation delivery.
 * [POS]: Verifies behavior shared by native apps and the web client.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  generateBaseKeys,
  identifyBase,
  sealBase,
  openBase,
  parseBaseEnvelope,
  type BaseIdentity,
} from "@t3tools/shared/bottega/baseEnvelope";
import { connectBase } from "./baseClient.ts";
import { vi } from "vite-plus/test";
import { expect, it } from "@effect/vitest";
import { ThreadId, ProjectId } from "@t3tools/contracts/baseSchemas";
import {
  AppDataId,
  type BaseCatalog,
  type BaseClientCommand,
  type BaseGrantInfo,
} from "@t3tools/contracts/bottega";
import {
  describeBaseQuery,
  describeBasePeriod,
  referenceSelection,
  makeBaseBridge,
  type BaseEndpoint,
  type DeviceStore,
} from "./baseAccess.ts";
import { refreshBaseDraft } from "./baseDrafts.ts";
import * as Effect from "effect/Effect";
import { AuthAccessWriteScope, AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import {
  authorizeProject,
  pendingRevocations,
  revokeGrant,
  syncRevocations,
} from "./baseManagement.ts";
const storage = (map = new Map<string, string>()): DeviceStore => ({
  read: async (key) => map.get(key) ?? null,
  write: async (key, value) => {
    map.set(key, value);
  },
});
function endpoint(id: string, profile: string, calls: BaseClientCommand[]): BaseEndpoint {
  return {
    identity: { id } as BaseEndpoint["identity"],
    profile,
    scopes: [],
    routes: [],
    call: async <T>(cmd: BaseClientCommand) => {
      calls.push(cmd);
      return { revoked: true, suspended: true, selectionId: "source-selection" } as T;
    },
  };
}
const source = {
  sourceId: "original",
  generation: 1,
  environmentId: "pro",
  target: { kind: "appData" as const, dataId: AppDataId.make("appdata_books") },
};
const tableId = "books";
const catalog: BaseCatalog = {
  source,
  label: "Library",
  snapshot: "v1",
  timeZone: "UTC",
  keepDays: null,
  tables: [
    { id: tableId, version: "edition", name: "Books", events: false, editable: false, fields: [] },
  ],
};
const view = {
  version: 1,
  id: "chart",
  name: "Daily",
  columns: { author: "column" },
  widths: { author: 144 },
  query: { aggregate: { fn: "count", group: "author" } },
  chart: "bar",
};
it("keeps personal edits local across reopen, deletion, user changes and table replacement", async () => {
  const device = new Map<string, string>();
  const calls: BaseClientCommand[] = [];
  const open = (profile: string, generation = 1) =>
    makeBaseBridge({
      endpoint: endpoint("pro", profile, calls),
      catalog: { ...catalog, source: { ...source, generation } },
      tableId,
      store: storage(device),
      locale: "en",
      theme: "light",
      ask: async () => {},
    });
  const first = open("reader");
  await first({ op: "save", view });
  expect(await open("reader")({ op: "init" })).toMatchObject({ views: [view] });
  expect(await open("second")({ op: "init" })).toMatchObject({ views: [] });
  expect(await open("reader", 2)({ op: "init" })).toMatchObject({ views: [] });
  const next = { ...view, name: "Authors", chart: "pie" };
  await open("reader")({ op: "save", view: next });
  expect(await first({ op: "init" })).toMatchObject({ views: [next] });
  await first({ op: "delete", id: view.id });
  expect(await open("reader")({ op: "init" })).toMatchObject({ views: [] });
  await expect(
    first({ op: "save", view: { ...view, rows: ["not configuration"] } }),
  ).rejects.toThrow();
  await expect(first({ op: "page", query: {}, tableId: "other" })).rejects.toThrow();
  expect(calls).toEqual([]);
  await first({ op: "ask", query: view.query });
  expect(calls).toEqual([{ op: "selection", scope: { source, tableId, query: view.query } }]);
});
it("serializes edits to the same view list from two open frames", async () => {
  const shared = storage();
  const open = () =>
    makeBaseBridge({
      endpoint: endpoint("pro", "reader", []),
      catalog,
      tableId,
      store: shared,
      locale: "en",
      theme: "light",
      ask: async () => {},
    });
  const two = { ...view, id: "other" };
  await Promise.all([open()({ op: "save", view }), open()({ op: "save", view: two })]);
  expect(await open()({ op: "init" })).toMatchObject({ views: [view, two] });
});
it("suspends on the first returning recipient, then revokes at the source after a client restart", async () => {
  const device = new Map<string, string>();
  const calls: BaseClientCommand[] = [];
  const pro = endpoint("pro", "profile", calls);
  const mini = endpoint("mini", "recipient", calls);
  const grant: BaseGrantInfo = {
    grantId: "g",
    version: 1,
    mini: "mini",
    projectId: ProjectId.make("reading"),
    table: "Books",
    tableId,
    expires: null,
    taskId: null,
    scope: {},
    scheduled: 0,
  };
  const connections = new Map<string, BaseEndpoint>();
  const open = async (id: string) => {
    const current = connections.get(id);
    if (!current) throw new Error("offline");
    return current;
  };
  expect(await revokeGrant(storage(device), pro, grant, mini.profile, open)).toBe("offline");
  expect(await pendingRevocations(storage(device), pro)).toEqual(["g"]);
  connections.set("mini", endpoint("mini", "other", calls));
  await syncRevocations(storage(device), "mini", open);
  expect(calls).toHaveLength(0);
  connections.set("mini", mini);
  await syncRevocations(storage(device), "mini", open);
  expect(calls).toEqual([{ op: "suspend", grantId: "g", version: 1, pro: "pro" }]);
  connections.clear();
  connections.set("pro", pro);
  await syncRevocations(storage(device), "pro", open);
  expect(calls.at(-1)).toEqual({ op: "revoke", grantId: "g", version: 1 });
  expect(await pendingRevocations(storage(device), pro)).toEqual([]);
});

it("re-pins a changed computer only after live verification with the new device code", async () => {
  const privateKeys = await generateBaseKeys();
  const identity = await identifyBase("pro", privateKeys);
  const device = new Map([["base-client:pro:pin", "old-pin"]]);
  const store = storage(device);
  const prefix = identity.fingerprint.slice(0, 12);
  const rpc = async ({ packet }: { packet: string }) => {
    if (packet === "identity") return { version: 1 as const, packet: JSON.stringify(identity) };
    const { peer, body } = JSON.parse(packet) as { peer: BaseIdentity; body: string };
    const now = vi.getRealSystemTime();
    const host = { identity, privateKeys };
    const message = await openBase(host, peer, parseBaseEnvelope(body), {
      direction: "request",
      purposes: ["client"],
      now,
    });
    const accepted = (message.data as { code?: string }).code === "device-code";
    const reply = await sealBase(
      host,
      peer,
      "client",
      "response",
      message.requestId,
      accepted
        ? {
            ok: true,
            value: {
              identity,
              routes: [],
              scopes: [],
              profile: "profile",
              protocol: "baseAccess.v1",
            },
          }
        : { ok: false, error: "denied" },
      now,
    );
    return { version: 1 as const, packet: JSON.stringify(reply) };
  };
  await expect(connectBase("pro", true, rpc, store)).rejects.toMatchObject({ code: "changed" });
  await expect(connectBase("pro", false, rpc, store, "other device-code")).rejects.toMatchObject({
    code: "changed",
  });
  await expect(connectBase("pro", false, rpc, store, prefix + " wrong")).rejects.toMatchObject({
    code: "denied",
  });
  expect(device.get("base-client:pro:pin")).toBe("old-pin");
  await expect(
    connectBase("pro", false, rpc, store, prefix + " device-code"),
  ).resolves.toMatchObject({ identity });
  expect(device.get("base-client:pro:pin")).toBe(identity.fingerprint);
});

it("stops on an incompatible wire version before asking the user for access", async () => {
  await expect(
    connectBase("pro", true, async () => ({ version: 2 as 1, packet: "unsupported" }), storage()),
  ).rejects.toMatchObject({ code: "unsupported" });
});

it("shows the full approved aggregate and filters without presenting them as detail access", () => {
  const labels = {
    today: "Today",
    yesterday: "Yesterday",
    last7: "Last 7 days",
    last30: "Last 30 days",
    all: "All dates",
    day: "Day viewed",
    posts: "Post summary",
    count: "Count",
    sum: "Sum",
  };
  expect(
    describeBaseQuery(
      {
        fields: ["merchant", "memo"],
        date: "last30",
        dateField: "date",
        filters: [{ field: "currency", op: "eq", value: "EUR" }],
        aggregate: { group: "category", fn: "sum", field: "amount" },
      },
      labels,
    ),
  ).toBe("Last 30 days · date · currency eq EUR · category · Sum · amount");
  expect(
    describeBaseQuery(
      {
        date: { start: "2026-12-29", end: "2026-12-29" },
        aggregate: { group: "@viewed", fn: "count" },
      },
      labels,
    ),
  ).toBe("2026-12-29 · Day viewed · Count");
});

it.effect("renews only a selection present in the original outgoing draft", () =>
  Effect.gen(function* () {
    const calls: BaseClientCommand[] = [];
    const pro = endpoint("pro", "reader", calls);
    const mini: BaseEndpoint = {
      ...endpoint("mini", "writer", []),
      call: async <T>(cmd: BaseClientCommand) =>
        (cmd.op === "bindings" ? [] : { ref: "base_test" }) as T,
    };
    const thread = ThreadId.make("draft-thread");
    const link = yield* Effect.promise(() =>
      referenceSelection(mini, thread, source, tableId, "chosen", "My books", pro),
    );
    yield* refreshBaseDraft(thread, "No selection");
    yield* refreshBaseDraft(ThreadId.make("another"), link);
    expect(calls).toEqual([]);
    yield* refreshBaseDraft(thread, link);
    expect(calls).toEqual([{ op: "resolveSelection", selectionId: "chosen" }]);
    expect(link).not.toContain("chosen");
    expect(link).not.toContain("My books");
  }),
);

it("adds resolved dates only when the query uses a relative date", () => {
  const days = [{ day: "2026-12-29", available: true }];
  const timeZone = "America/New_York";
  expect(describeBasePeriod({ timeZone, current: { query: { date: "today" }, days } })).toBe(
    "America/New_York · 2026-12-29",
  );
  expect(
    describeBasePeriod({
      timeZone,
      current: { query: { date: { start: "2026-12-29", end: "2026-12-29" } }, days },
    }),
  ).toBe(timeZone);
});

it("pins a long-term X grant to the exact table and fields shown before approval", async () => {
  const likes = {
    ...catalog.tables[0]!,
    name: "x_likes",
    id: "likes",
    fields: [
      {
        name: "account",
        id: "account-id",
        label: "Account",
        type: "TEXT",
        key: 1,
        writable: false,
        automatic: false,
        required: true,
      },
    ],
  };
  const shown = { ...catalog, tables: [likes] };
  const original = {
    tableId: likes.id,
    tableVersion: likes.version,
    fields: { account: "account-id" },
  };
  for (const plan of [
    { ...original, fields: { ...original.fields, body: "new-id" } },
    { ...original, fields: { account: "replacement" } },
    { ...original, tableVersion: "other-version" },
    { ...original, tableId: "bookmarks" },
    original,
  ]) {
    const calls: BaseClientCommand[] = [];
    const fake = (
      id: string,
      scope: typeof AuthAccessWriteScope | typeof AuthOrchestrationOperateScope,
    ): BaseEndpoint => ({
      ...endpoint(id, id, calls),
      scopes: [scope],
      call: async <T>(cmd: BaseClientCommand) => {
        calls.push(cmd);
        const live = { ...plan, query: { fields: Object.keys(plan.fields) } };
        if (cmd.op === "preview")
          return { current: live, persistent: live, scope: cmd.scope, digest: "digest" } as T;
        if (cmd.op === "setup") return { caller: { asked: 1 } } as T;
        if (cmd.op === "start") return { mini: {}, pro: {} } as T;
        return { state: "approved" } as T;
      },
    });
    const recipient = {
      mini: fake("mini", AuthOrchestrationOperateScope),
      projectId: ProjectId.make("p"),
      label: "Test",
      title: "Test",
    };
    const grant = authorizeProject(
      fake("pro", AuthAccessWriteScope),
      recipient,
      shown,
      likes.id,
      {},
      false,
    );
    if (plan === original) {
      await grant;
      expect(calls.at(-1)?.op).toBe("confirm");
    } else {
      await expect(grant).rejects.toMatchObject({ code: "stale" });
      expect(calls.some((c) => c.op === "start")).toBe(false);
    }
  }
});
