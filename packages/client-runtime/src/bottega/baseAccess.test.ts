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
import { EnvironmentId, ThreadId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { AuthAccessWriteScope, AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import {
  AppDataId,
  BASE_X_SUMMARY_FIELDS,
  type BaseCatalog,
  type BaseApprovalCard,
  type BaseClientCommand,
  type BaseGrantInfo,
} from "@t3tools/contracts/bottega";
import {
  BaseProblem,
  baseConversationChoices,
  baseTableLabel,
  completedBaseSources,
  baseSelectionLabel,
  describeBaseQuery,
  describeBasePeriod,
  referenceSelection,
  distinguishBaseSources,
  matchingSources,
  resolveReview,
  makeBaseBridge,
  type BaseEndpoint,
  type DeviceStore,
} from "./baseAccess.ts";
import { inspectBaseDraft, refreshBaseDraft } from "./baseDrafts.ts";
import * as Effect from "effect/Effect";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import {
  appDataManagement,
  managementStatus,
  authorizeProject,
  pendingRevocations,
  revokeGrant,
  syncRevocations,
} from "./baseManagement.ts";
it("distinguishes same-title conversations by project on the correct host and searches the displayed names", () => {
  const a = EnvironmentId.make("a"),
    b = EnvironmentId.make("b");
  const projectId = ProjectId.make("shared");
  const base = {
    title: "New thread",
    projectId,
    archivedAt: null,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-02T00:00:00Z",
  };
  const threads = [
    { ...base, environmentId: a, id: ThreadId.make("first") },
    { ...base, environmentId: b, id: ThreadId.make("second"), updatedAt: "2026-01-03T00:00:00Z" },
    { ...base, environmentId: a, id: ThreadId.make("archived"), archivedAt: base.updatedAt },
  ];
  const list = (search: string) =>
    baseConversationChoices(
      threads,
      [
        { environmentId: a, id: projectId, title: "Book Club" },
        { environmentId: b, id: projectId, title: "Private scratch name", isScratch: true },
      ],
      [
        { environmentId: a, label: "Studio" },
        { environmentId: b, label: "Laptop" },
      ],
      search,
      { noProject: "No project", newThread: "New thread" },
    );
  expect(list("new")).toMatchObject([
    { id: "second", project: "No project", host: "Laptop" },
    { id: "first", project: "Book Club", host: "Studio" },
  ]);
  expect(list("  bOoK cLuB ")).toMatchObject([{ id: "first" }]);
  expect(list("Laptop")).toMatchObject([{ id: "second" }]);
  expect(list("private scratch")).toEqual([]);
});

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
it("uses the same X names in Space, questions and access without relabeling other sources", () => {
  const names = ["x_history", "x_opened", "x_bookmarks", "x_likes"];
  const tables = names.map((name) => ({
    ...catalog.tables[0]!,
    id: name,
    name,
    events: name === "x_history",
  }));
  const x = { ...catalog, tables };
  const resolve = (message: string) => "translated " + message;
  expect(names.map((name) => baseTableLabel(x, name, resolve))).toEqual([
    "translated Posts",
    "translated Opened posts",
    "translated Bookmarks",
    "translated Likes",
  ]);
  const other = { ...catalog, tables: tables.map((t) => ({ ...t, events: false })) };
  expect(names.map((name) => baseTableLabel(other, name, resolve))).toEqual(names);
});

it("resumes management with an unchanged dataset after a disconnect and stops on deletion", async () => {
  vi.useFakeTimers();
  const registry = AtomRegistry.make();
  try {
    let failure: string | undefined;
    const management = appDataManagement(async () => ({
      ...endpoint("pro", "reader", []),
      call: async <T>() => {
        if (failure) throw new BaseProblem({ code: failure });
        return { dataVersion: 7 } as T;
      },
    }));
    const summary = management.summaryAtom(EnvironmentId.make("pro"), source.target.dataId);
    registry.mount(summary);
    const poll = async (code?: string) => {
      failure = code;
      await vi.advanceTimersByTimeAsync(5000);
      return registry.get(summary);
    };
    await vi.advanceTimersByTimeAsync(0);
    const online = { _tag: "Success", value: { dataVersion: 7 } };
    expect(registry.get(summary)).toMatchObject(online);
    expect(managementStatus(await poll("offline"))).toBe("retrying");
    expect(managementStatus(await poll("unavailable"))).toBe("retrying");
    expect(await poll()).toMatchObject(online);
    expect(managementStatus(await poll("missing"))).toBe("missing");
    expect(managementStatus(await poll())).toBe("missing");
  } finally {
    registry.dispose();
    vi.useRealTimers();
  }
});
it("retries interrupted table and row reads only while the management view is active", async () => {
  vi.useFakeTimers();
  try {
    const host = EnvironmentId.make("pro");
    const dataId = source.target.dataId;
    const controller = new AbortController();
    const { signal } = controller;
    let failure: string | null = "offline";
    const management = appDataManagement(async () => ({
      ...endpoint(host, "reader", []),
      call: async <T>(cmd: BaseClientCommand) => {
        if (failure) throw new BaseProblem({ code: failure });
        if (cmd.op !== "manageRead") throw new Error("Unexpected mutation");
        return (
          cmd.action === "tables" ? [{ name: "Books" }] : { rows: [{ title: "Ferns" }] }
        ) as T;
      },
    }));
    const tables = () => management.loadTables(host, dataId, signal);
    const rows = () =>
      management.queryRows(
        host,
        { dataId, sql: "SELECT title FROM Books", params: [], limit: 1, offset: 0 },
        signal,
      );
    const reads = Promise.all([tables(), rows()]).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(0);
    failure = null;
    await vi.advanceTimersByTimeAsync(5000);
    expect(await reads).toEqual([[{ name: "Books" }], { rows: [{ title: "Ferns" }] }]);
    failure = "denied";
    await expect(tables()).rejects.toMatchObject({ code: "denied" });
    failure = "unavailable";
    const exhausted = tables().catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await exhausted).toMatchObject({ code: "unavailable" });
    const abandoned = rows().then(
      () => "read",
      () => "cancelled",
    );
    await vi.advanceTimersByTimeAsync(0);
    controller.abort();
    failure = null;
    await vi.advanceTimersByTimeAsync(5000);
    expect(await abandoned).toBe("cancelled");
  } finally {
    vi.useRealTimers();
  }
});
function managementGrant(displayed: readonly string[], events = false) {
  const calls: BaseClientCommand[] = [];
  const mini = { ...endpoint("mini", "reader", calls), scopes: [AuthOrchestrationOperateScope] };
  const pro = { ...endpoint("pro", "owner", calls), scopes: [AuthAccessWriteScope] };
  const fields = displayed.map((name) => ({
    name,
    label: name,
    id: name + "-id",
    key: 0,
    type: "TEXT",
    required: false,
    automatic: false,
    writable: false,
  }));
  const table = { ...catalog.tables[0]!, fields, events };
  const live = {
    tableId,
    tableVersion: table.version,
    fields: Object.fromEntries(fields.map((f) => [f.name, f.id])),
  };
  mini.call = pro.call = async <T>(cmd: BaseClientCommand) => {
    calls.push(cmd);
    switch (cmd.op) {
      case "setup":
        return { requestId: "grant", version: 1, caller: { asked: 1 } } as T;
      case "preview": {
        const resolve = (query: typeof cmd.scope.query) => {
          const names = query.fields ?? (events ? BASE_X_SUMMARY_FIELDS : Object.keys(live.fields));
          return {
            ...live,
            fields: Object.fromEntries(names.map((name) => [name, live.fields[name]])),
            query: { ...query, fields: names },
          };
        };
        return {
          scope: cmd.scope,
          current: resolve(cmd.scope.query),
          persistent: resolve(cmd.longTerm ?? cmd.scope.query),
          digest: "preview",
          timeZone: "UTC",
        } as T;
      }
      case "start":
        return { attemptId: "one", mini: mini.identity, pro: pro.identity } as T;
      case "prepare":
      case "confirm":
        return { state: "approved" } as T;
      default:
        throw new Error(cmd.op);
    }
  };
  const grant = () =>
    authorizeProject(
      pro,
      { mini, projectId: ProjectId.make("reading"), title: "Book Club", label: "Studio" },
      { ...catalog, tables: [table] },
      tableId,
      events ? { date: "today" } : {},
      false,
    );
  return { grant, live, calls };
}

it.each(["added column", "replaced column", "new table generation", "different table"])(
  "refuses a management grant before starting a decision after a %s",
  async (change) => {
    const { grant, live, calls } = managementGrant(["title"]);
    if (change === "added column") live.fields.notes = "notes-id";
    if (change === "replaced column") live.fields.title = "new-id";
    if (change === "new table generation") live.tableVersion = "new-edition";
    if (change === "different table") live.tableId = "other";
    await expect(grant()).rejects.toMatchObject({ code: "stale" });
    expect(calls.map((c) => c.op)).toEqual(["setup", "preview"]);
  },
);

it("approves the displayed fields once and limits X to its summary fields", async () => {
  for (const events of [false, true]) {
    const fields = events ? BASE_X_SUMMARY_FIELDS : ["title"];
    const { grant, calls } = managementGrant(events ? [...fields, "view_count"] : fields, events);
    await grant();
    expect(calls.map((c) => c.op)).toEqual(["setup", "preview", "start", "prepare", "confirm"]);
    expect(calls.find((c) => c.op === "prepare")).toMatchObject({
      scope: { query: { fields } },
      longTerm: { fields, ...(events ? { date: "today" } : {}) },
    });
  }
});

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
    miniProfile: mini.profile,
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
  expect(await revokeGrant(storage(device), pro, grant, undefined, open)).toBe("offline");
  expect(await pendingRevocations(storage(device), pro)).toEqual(["g"]);
  connections.set("mini", endpoint("mini", "other", calls));
  await syncRevocations(storage(device), "mini", open);
  expect(calls).toHaveLength(0);
  connections.set("mini", { ...mini, call: async <T>() => ({ suspended: false }) as T });
  await syncRevocations(storage(device), "mini", open);
  expect(await pendingRevocations(storage(device), pro)).toEqual(["g"]);
  connections.set("mini", mini);
  await syncRevocations(storage(device), "mini", open);
  expect(await pendingRevocations(storage(device), pro)).toEqual(["g"]);
  expect(calls).toEqual([{ op: "suspend", grantId: "g", version: 1, pro: "pro" }]);
  connections.clear();
  connections.set("pro", pro);
  await syncRevocations(storage(device), "pro", open);
  expect(calls.at(-1)).toEqual({ op: "revoke", grantId: "g", version: 1 });
  expect(await pendingRevocations(storage(device), pro)).toEqual([]);
  // The source owns the delivery outbox, even if the recipient has been removed.
  expect(
    await revokeGrant(storage(device), pro, { ...grant, grantId: "next" }, undefined, open),
  ).toBe("revoked");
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
  await expect(
    connectBase("pro", true, rpc, store, prefix + " device-code"),
  ).resolves.toMatchObject({ identity });
  await expect(connectBase("pro", true, rpc, store, "wrong device-code")).rejects.toMatchObject({
    code: "verify",
  });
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
    searchIn: (term: string, fields: string) => `Search for ${term} in ${fields}`,
    count: "Count",
    countDistinct: (field: string) => `Count distinct values in ${field}`,
    distinctRows: (field: string) => `One row per value in ${field}`,
    sum: "Sum",
    avg: "Average",
    empty: "is empty",
    notEmpty: "is not empty",
  };
  for (const field of [undefined, "title"]) {
    expect(
      describeBaseQuery(
        {
          distinct: "title",
          aggregate: { group: "subject", fn: "count", ...(field ? { field } : {}) },
        },
        labels,
      ),
    ).toBe("All dates · subject · Count distinct values in title");
  }
  expect(describeBaseQuery({ distinct: "title", fields: ["author"] }, labels)).toBe(
    "All dates · One row per value in title · author",
  );
  expect(
    describeBaseQuery({ fields: ["title"], sort: [{ field: "amount", desc: true }] }, labels),
  ).toContain("amount ↓");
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
        fields: ["merchant", "memo"],
        search: "book",
        aggregate: { group: "category", fn: "count" },
      },
      labels,
    ),
  ).toBe("All dates · Search for book in merchant, memo · category · Count");
  expect(
    describeBaseQuery(
      {
        fields: ["post_id"],
        search: "A",
        distinct: "account",
        aggregate: { group: "post_id", fn: "count" },
      },
      labels,
    ),
  ).toBe("All dates · Search for A in post_id · post_id · Count distinct values in account");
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

it("keeps all sources on their original message alongside a newer approval", () => {
  const rows = [
    { messageId: "old", state: "complete", requestId: "first" },
    { messageId: "old", state: "complete", requestId: "second" },
    { messageId: "new", state: "complete", requestId: "third" },
    { messageId: "new", state: "pending", requestId: "approval" },
  ];
  expect(completedBaseSources(rows, "old")).toEqual(rows.slice(0, 2));
  expect(completedBaseSources(rows, "new")).toEqual([rows[2]]);
});
it("never preselects another dataset with the same table or a replacement generation", async () => {
  const card: BaseApprovalCard = {
    requestId: "question",
    version: 1,
    messageId: "message",
    expires: 1,
    state: "pending",
    intent: { source: "Books", purpose: "New titles", query: { date: "last7" } },
    selectionId: null,
    attemptId: null,
    choices: [],
    caller: {
      environmentId: "mini",
      projectId: ProjectId.make("project"),
      generation: "1",
      threadId: ThreadId.make("thread"),
      taskId: "task",
      origin: "user",
      asked: 1,
      scratch: false,
    },
    binding: {
      source,
      tableId,
      pro: "pro",
      table: "Books",
      label: "Library",
      query: { date: "today" },
    },
  };
  const candidate = {
    id: "original",
    environmentId: "pro",
    label: "Library",
    target: source.target,
    tableId,
    name: "Books",
  };
  const copy = {
    ...candidate,
    id: "copy",
    target: { ...source.target, dataId: AppDataId.make("appdata_copy") },
  };
  const project = {
    ...candidate,
    id: "project",
    target: { kind: "project" as const, projectId: ProjectId.make("library") },
  };
  const labels = { appData: "App", project: "Project" };
  const options = [copy, candidate, project];
  const tables = [candidate, { ...candidate, name: "Authors", id: "authors" }];
  expect(distinguishBaseSources(tables, labels)).toEqual(tables);
  const named = distinguishBaseSources(options, labels);
  expect(new Set(named.map((c) => c.label)).size).toBe(3);
  expect(named[0]?.label).toContain("App");
  expect(named[2]?.label).toContain("Project");
  expect(distinguishBaseSources(options.toReversed(), labels)).toEqual(named.toReversed());
  expect(matchingSources(card, named)).toEqual([named[1]]);
  expect(matchingSources(card, [copy, candidate])).toEqual([candidate]);
  expect(
    matchingSources({ ...card, selectionId: "selected" }, [copy, candidate], {
      source,
      tableId,
      query: {},
    }),
  ).toEqual([candidate]);
  expect(
    matchingSources(
      {
        ...card,
        binding: null,
        choices: [
          {
            pro: "pro",
            label: "Library",
            table: "Books",
            bindingId: "one",
            target: source.target,
            covered: false,
          },
        ],
      },
      [candidate],
    ),
  ).toEqual([]);
  const pro: BaseEndpoint = {
    ...endpoint("pro", "reader", []),
    call: async <T>() => ({ ...catalog, source: { ...source, generation: 2 } }) as T,
  };
  await expect(
    resolveReview(card, candidate, pro, endpoint("mini", "owner", [])),
  ).rejects.toMatchObject({ code: "stale" });
});

it.effect("renews only a selection present in the original outgoing draft", () =>
  Effect.gen(function* () {
    const calls: BaseClientCommand[] = [];
    const pro = endpoint("pro", "reader", calls);
    const mini: BaseEndpoint = {
      ...endpoint("mini", "writer", []),
      call: async <T>(cmd: BaseClientCommand) => {
        if (cmd.op === "renewReference" || cmd.op === "attach") calls.push(cmd);
        return (
          cmd.op === "bindings"
            ? [
                { bindingId: "other", source: { ...source, generation: 2 }, tableId },
                { bindingId: "first", source, tableId },
                { bindingId: "second", source, tableId },
              ]
            : cmd.op === "renewReference"
              ? { renewed: true }
              : { ref: "base_test" }
        ) as T;
      },
    };
    const thread = ThreadId.make("draft-thread");
    const link = yield* Effect.promise(() =>
      referenceSelection(mini, thread, source, tableId, "chosen", "My books", pro, "Books · 2"),
    );
    expect(calls.splice(0)).toEqual([
      { op: "attach", selectionId: "chosen", threadId: thread, bindingId: "first" },
    ]);
    expect(baseSelectionLabel("base_test")).toBe("Books · 2");
    expect(baseSelectionLabel("base_test", "detail")).toBe("My books");
    expect(link).not.toContain("Books · 2");
    yield* refreshBaseDraft(thread, "No selection");
    expect(yield* Effect.isFailure(refreshBaseDraft(ThreadId.make("another"), link))).toBe(true);
    expect(yield* Effect.isFailure(refreshBaseDraft(thread, link + " " + link))).toBe(true);
    expect(
      yield* Effect.isFailure(refreshBaseDraft(thread, link.replace("base_test", "base_expired"))),
    ).toBe(true);
    expect(calls).toEqual([]);
    expect(yield* Effect.promise(() => inspectBaseDraft("missing"))).toBeNull();
    yield* Effect.promise(() => inspectBaseDraft("base_test"));
    expect(calls.splice(0)).toEqual([{ op: "resolveSelection", selectionId: "chosen" }]);
    yield* refreshBaseDraft(thread, link);
    expect(calls).toEqual([
      { op: "resolveSelection", selectionId: "chosen" },
      { op: "renewReference", threadId: thread, ref: "base_test", selectionId: "chosen" },
    ]);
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
