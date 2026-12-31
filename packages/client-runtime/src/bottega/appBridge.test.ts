/**
 * [INPUT]: App requests that name a different project or ask for a Base-only operation.
 * [OUTPUT]: Checks that host-selected scope and write attribution survive incoming SDK requests.
 * [POS]: Unit tests for the App bridge shared by web and mobile.
 * [PROTOCOL]: Update this header when making changes.
 */

import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import {
  BASE_TABLE_LIST_ROUTE,
  BOTTEGA_BASE_APP_ID,
  type AppDetail,
  type InstalledProjectOpen,
  type ProjectFileAccess,
  InstalledAppError,
} from "@t3tools/contracts/bottega";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { expect, it, vi } from "vite-plus/test";
import { EnvironmentRegistry } from "../connection/registry.ts";
import {
  createAppBridge,
  type AppAccess,
  type AppAttachmentDownloadRequest,
  type AppAttachmentDownloadStatus,
} from "./appBridge.ts";
import { createAppRpc } from "./appRpc.ts";

it("keeps project installations on structured records with a host-selected binding", async () => {
  const registry = AtomRegistry.make();
  using _registry = { [Symbol.dispose]: () => registry.dispose() };
  const { bridgeRpc: rpc } = createAppRpc(
    Atom.runtime(Layer.effect(EnvironmentRegistry, Effect.die("unexpected live RPC"))),
    Atom.make([]),
  );
  const projectId = ProjectId.make("project");
  const ref: InstalledProjectOpen = {
    projectId,
    installationId: "inst_notebook",
    snapshotId: "notes-snapshot",
    bindingId: "binding-1",
    activationId: "activation-1",
  };
  const workspace: ProjectFileAccess = {
    version: { activationId: ref.activationId, snapshotId: ref.snapshotId, grantRevision: 4 },
    prompt: "none",
    read: [{ directory: ".", effect: "include" }],
    write: [],
    writeLimits: [],
    canManage: true,
    declinedReads: [],
    declinedWrites: [{ directory: "videos", effect: "include" }],
    pendingReads: [],
    pendingWrites: [],
  };
  const transfers: string[] = [];
  rpc.workspaceRead.run = (_, target) => {
    const { request, version, ref: owner } = target.input;
    expect(owner).toEqual({
      kind: "installedProject",
      bindingId: ref.bindingId,
      installationId: ref.installationId,
      projectId,
    });
    expect(version).toEqual(workspace.version);
    transfers.push(request.operation);
    return request.operation === "cancel"
      ? Effect.succeed({ status: "cancelled" as const })
      : Effect.succeed({
          status: "ok" as const,
          transferId: "part",
          offset: 1,
          size: 2,
          data: "YQ==",
          done: false,
          mime: "image/png",
        });
  };
  const request = { table: "notes", operation: "get", args: { key: "notes/one.md" } };
  let calls = 0;
  rpc.installedRecords.run = (_, target) => {
    expect(target.input).toEqual({ ref, request });
    calls++;
    if (calls === 2)
      return Effect.fail(new InstalledAppError({ code: "conflict", message: "Changed" }));
    return Effect.succeed({ storage: "memory", records: [] });
  };
  const app: AppDetail = {
    projectId,
    projectName: "Notes",
    appId: "notebook",
    name: "Notes",
    description: "",
    icon: "book",
    pinned: false,
    builtIn: false,
    version: 1,
    snapshotId: ref.snapshotId,
    activationId: ref.activationId,
    accessExpiresAt: 100,
    runtimeVersion: "1",
    entryUrl: "/api/installed-apps/inst/snap/~grant/index.html",
    fileUrlPrefix: "/",
    desktopChannel: "x".repeat(43),
    manifest: {
      id: "notebook",
      name: "Notes",
      description: "",
      version: 1,
      entry: "index.html",
      tables: ["notes"],
      projectFiles: { read: ["."] },
      ai: {
        functions: [
          {
            name: "review",
            description: "Review",
            prompt: "Review",
            access: "none",
            input: { type: "object" },
            output: { type: "object" },
          },
        ],
      },
      sdk: "1",
    },
  };
  let visible = false;
  const expectedSelection = {
    instanceId: ProviderInstanceId.make("codex"),
    model: "confirmed",
    selectionRevision: "secret-revision",
  };
  let allowAi = false;
  const aiHost = {
    authorize: async () => allowAi,
    document: {
      ref: {
        kind: "installedProject" as const,
        projectId,
        installationId: ref.installationId,
        bindingId: ref.bindingId,
      },
      version: workspace.version,
    },
    selections: [
      {
        configuration: "opaque",
        provider: "Codex",
        account: "private@example.test",
        reason: "api_fallback" as const,
        access: "none" as const,
        expectedSelection,
      },
    ],
    visible: () => visible,
    refresh: () => {},
  };
  let sentToAgent = 0;
  rpc.aiCall.run = (_, target) => {
    expect(target.input).toEqual({
      ...aiHost.document,
      name: "review",
      input: { text: "sample" },
      expectedSelection,
    });
    sentToAgent++;
    return Effect.succeed({ result: { status: "agent_unavailable" } });
  };
  const bridge = createAppBridge({
    app,
    rpc,
    registry,
    environmentId: EnvironmentId.make("test"),
    dbTarget: { kind: "installedProject", ref, projectId, canWrite: false, storage: "memory" },
    messages: { invalidRequest: "Invalid", forbidden: "Forbidden", unavailable: "Unavailable" },
    taskStatus: () => Atom.make(undefined),
    context: () => ({
      route: "",
      routeRevision: 0,
      locale: "en",
      canWrite: false,
      workspace,
      aiHost,
      theme: "light",
      surface: "page",
    }),
    access: () => undefined,
    renewAccess: async () => undefined,
    onReady: () => {},
    onTask: () => {},
  });
  using _bridge = { [Symbol.dispose]: () => bridge.close() };
  const sent: unknown[] = [];
  let next = Promise.withResolvers<unknown>();
  const receive = bridge.connect(
    { bottega: 1, type: "request", id: 1, method: "init", params: { sdk: "1" } },
    {
      send: (value) => {
        sent.push(value);
        next.resolve(value);
      },
      close: () => {},
    },
  )!;
  expect(sent[0]).toMatchObject({ result: { storage: "memory", canWrite: false } });
  expect(JSON.stringify(sent[0])).not.toContain("desktopChannel");
  let id = 1;
  async function call(method: string, params: unknown) {
    next = Promise.withResolvers<unknown>();
    receive({ bottega: 1, type: "request", method, params, id: ++id });
    return next.promise;
  }
  expect(sent[0]).toMatchObject({ result: { aiConfigurations: { review: "opaque" } } });
  for (const privateField of ["confirmed", "private@example.test", "secret-revision", "aiHost"])
    expect(JSON.stringify(sent[0])).not.toContain(privateField);
  const requestAi = {
    name: "review",
    configuration: "opaque",
    input: { text: "sample" },
    expectedSelection: { model: "not-allowed" },
    ref: { projectId: "other" },
  };
  expect(await call("ai.call", requestAi)).toMatchObject({
    result: { status: "selection_changed" },
  });
  visible = true;
  expect(await call("ai.call", { ...requestAi, configuration: "old" })).toMatchObject({
    result: { status: "selection_changed" },
  });
  expect(await call("ai.call", { ...requestAi, name: "absent" })).toMatchObject({
    result: { status: "permission_denied" },
  });
  expect(await call("ai.call", requestAi)).toMatchObject({
    result: { status: "permission_denied" },
  });
  expect(sentToAgent).toBe(0);
  allowAi = true;
  expect(await call("ai.call", requestAi)).toMatchObject({
    result: { result: { status: "agent_unavailable" } },
  });
  expect(sentToAgent).toBe(1);
  expect(sent[0]).toMatchObject({ result: { workspace: { read: workspace.read, write: [] } } });
  for (const key of [
    "grantRevision",
    "activationId",
    "pendingReads",
    "declinedWrites",
    "canManage",
    "bindingId",
  ])
    expect(JSON.stringify(sent[0])).not.toContain(key);
  expect(await call("workspace.list", { path: ".", ref })).toMatchObject({
    error: { code: "invalid_request" },
  });
  expect(await call("workspace.readChunk", { transferId: "other-port", offset: 1 })).toMatchObject({
    result: { status: "transfer_expired" },
  });
  expect(await call("workspace.readBlob", { path: "demo.png" })).toMatchObject({
    result: { transferId: "part" },
  });
  expect(
    await call("workspace.writeText", { path: "demo.md", text: "x", expectedRevision: "1" }),
  ).toMatchObject({ result: { status: "permission_denied" } });
  bridge.updateContext({
    route: "",
    routeRevision: 0,
    locale: "en",
    canWrite: false,
    workspace: { ...workspace, version: { ...workspace.version, grantRevision: 5 } },
  });
  expect(transfers).toEqual(["readBlob", "cancel"]);
  expect(sent.at(-1)).toMatchObject({
    event: "workspacepermissionschange",
    payload: { write: [] },
  });
  expect(await call("workspace.readChunk", { transferId: "part", offset: 1 })).toMatchObject({
    result: { status: "transfer_expired" },
  });
  for (const method of [
    "db.query",
    "db.transaction",
    "db.migrate",
    "db.exec",
    "db.updateRow",
    "db.tables",
    "db.getMetadata",
    "agent.run",
    "files.put",
  ]) {
    expect(await call(method, {})).toMatchObject({ error: { code: "NOT_GRANTED" } });
  }
  expect(await call("db.records", { ...request, projectId: "other" })).toMatchObject({
    error: { code: "invalid_request" },
  });
  expect(
    await call("db.records", { ...request, args: { ...request.args, sql: "SELECT 1" } }),
  ).toMatchObject({ error: { code: "invalid_request" } });
  expect(
    await call("db.records", {
      ...request,
      operation: "put",
      args: { ...request.args, values: {}, expectedRevision: null },
    }),
  ).toMatchObject({ error: { code: "NOT_GRANTED" } });
  expect(await call("db.records", request)).toMatchObject({ result: { storage: "memory" } });
  expect(await call("db.records", request)).toMatchObject({ error: { code: "conflict" } });
  expect(calls).toBe(2);
});

it.each(["expenses", BOTTEGA_BASE_APP_ID])(
  "binds %s to its own project and App permissions",
  async (appId) => {
    const projectId = ProjectId.make("expenses-project");
    const other = ProjectId.make("other-project");
    const environmentId = EnvironmentId.make("first-environment");
    const app: AppDetail = {
      projectId,
      projectName: "Expenses",
      appId,
      name: "Expenses",
      description: "Track expenses",
      icon: "wallet",
      pinned: false,
      builtIn: appId === BOTTEGA_BASE_APP_ID,
      version: 1,
      snapshotId: "snapshot",
      accessExpiresAt: 0,
      runtimeVersion: "1",
      entryUrl: "/api/apps/expenses-project/expenses/~signed.grant/index.html",
      fileUrlPrefix: "/files/",
      manifest: {
        id: appId,
        name: "Expenses",
        description: "Track expenses",
        version: 1,
        entry: "index.html",
        tables: [],
        sdk: "1",
      },
    };
    const balances = new Map([
      [projectId, 35],
      [other, 100],
    ]);
    const runtime = Atom.runtime(
      Layer.effect(EnvironmentRegistry, Effect.die("Unexpected live App RPC")),
    );
    const { bridgeRpc: rpc } = createAppRpc(runtime, Atom.make([]));
    rpc.query.run = (_registry, target) =>
      Effect.succeed({
        rows: [{ balance: balances.get(target.input.projectId) ?? null }],
        hasMore: false,
      });
    rpc.exec.run = (_registry, target) =>
      Effect.sync(() => {
        const allowed = target.environmentId === environmentId && target.input.source === "app";
        if (allowed) balances.set(target.input.projectId, 40);
        return { changes: allowed ? 1 : 0, lastInsertRowid: 1 };
      });
    rpc.updateRow.run = (_registry, target) =>
      Effect.succeed(
        target.environmentId === environmentId &&
          target.input.projectId === projectId &&
          target.input.source === "app"
          ? {
              status: "updated" as const,
              record: {
                table: target.input.table,
                tableId: target.input.tableId,
                recordRevision: target.input.recordRevision,
                key: target.input.key,
              },
              committed: {
                key: target.input.key,
                recordRevision: target.input.recordRevision,
                cells: { balance: { storage: "integer" as const, value: 45 } },
              },
            }
          : { status: "conflict" as const },
      );
    rpc.migrate.run = (_registry, target) =>
      Effect.succeed({
        id: target.input.projectId === projectId && target.input.source === `app:${appId}` ? 1 : 0,
      });
    const expectDocument = (doc: unknown) =>
      expect(doc).toEqual({ projectId, appId, snapshotId: app.snapshotId, mount: "~signed.grant" });
    rpc.appDbQuery.run = (r, t) => {
      expectDocument(t.input.document);
      return rpc.query.run(r, { environmentId: t.environmentId, input: t.input.request });
    };
    rpc.appDbExec.run = (r, t) => {
      expectDocument(t.input.document);
      return rpc.exec.run(r, { environmentId: t.environmentId, input: t.input.request });
    };
    rpc.appDbUpdateRow.run = (r, t) => {
      expectDocument(t.input.document);
      return rpc.updateRow.run(r, { environmentId: t.environmentId, input: t.input.request });
    };
    rpc.appDbMigrate.run = (r, t) => {
      expectDocument(t.input.document);
      return rpc.migrate.run(r, { environmentId: t.environmentId, input: t.input.request });
    };
    rpc.migrationWarnings.run = () => Effect.succeed(["Expenses depends on balance"]);
    const registry = AtomRegistry.make();
    using _registry = { [Symbol.dispose]: () => registry.dispose() };
    const questions: unknown[] = [];
    const headers: unknown[] = [];
    const docks: unknown[] = [];
    const menus: unknown[] = [];
    const searches: unknown[] = [];
    const routes: string[] = [];
    let pinToggles = 0;
    let windowOpens = 0;
    let cardCloses = 0;
    const headerHovers: boolean[] = [];
    const bridge = createAppBridge({
      rpc,
      registry,
      environmentId,
      app,
      context: () => ({
        route: "",
        routeRevision: 0,
        locale: "en",
        theme: "light",
        canWrite: true,
        surface: "page",
      }),
      messages: {
        invalidRequest: "Invalid request",
        forbidden: "Forbidden",
        unavailable: "Unavailable",
      },
      access: () => undefined,
      renewAccess: async () => undefined,
      taskStatus: () => Atom.make(undefined),
      onReady: () => {},
      onTask: () => {},
      onRoute: (route) => routes.push(route),
      onAskBase: async (question) => {
        questions.push(question);
      },
      onHeader: (header) => headers.push(header),
      onDock: (dock) => docks.push(dock),
      onMenu: (menu) => menus.push(menu),
      onSearch: (state) => searches.push(state),
      onTogglePin: () => {
        pinToggles += 1;
      },
      onOpenInNewWindow: () => {
        windowOpens += 1;
      },
      onCloseCard: () => {
        cardCloses += 1;
      },
      onHeaderHover: (hovered) => {
        headerHovers.push(hovered);
      },
    });
    using _bridge = { [Symbol.dispose]: () => bridge.close() };
    let pending: ((response: unknown) => void) | undefined;
    const messages: unknown[] = [];
    const receive = bridge.connect(
      { bottega: 1, type: "request", id: 1, method: "init", params: { sdk: "1" } },
      {
        send: (response) => {
          messages.push(response);
          pending?.(response);
        },
        close: () => {},
      },
    );
    expect(receive).toBeDefined();
    expect(messages[0]).toMatchObject({
      result:
        appId === BOTTEGA_BASE_APP_ID
          ? {
              capabilities: {
                askBase: true,
                setHeader: true,
                setDock: true,
                setMenu: true,
                setSearch: true,
                togglePin: true,
                openInNewWindow: true,
                closeCard: true,
                headerHover: true,
              },
            }
          : { appId },
    });
    if (appId !== BOTTEGA_BASE_APP_ID) {
      expect(
        (messages[0] as { result?: { capabilities?: unknown } }).result?.capabilities,
      ).toBeUndefined();
    }
    let id = 1;
    const call = (method: string, params: unknown) => {
      const response = Promise.withResolvers<unknown>();
      pending = response.resolve;
      receive!({ bottega: 1, type: "request", id: ++id, method, params });
      return response.promise;
    };

    expect(
      await call("db.query", {
        projectId: other,
        sql: "SELECT balance FROM expenses",
        withRecordIdentity: "expenses",
      }),
    ).toMatchObject({
      result: { rows: [{ balance: 35 }], hasMore: false },
    });
    expect(
      await call("db.updateRow", {
        projectId: other,
        source: "agent",
        table: "expenses",
        tableId: "tbl-expenses",
        key: [{ column: "id", storage: "integer", value: 1 }],
        recordRevision: "0:1",
        columns: [
          {
            column: "balance",
            expected: { storage: "integer", value: 40 },
            next: { storage: "integer", value: 45 },
            kind: "non_attachment",
          },
        ],
      }),
    ).toMatchObject({
      result: {
        status: "updated",
        committed: { cells: { balance: { storage: "integer", value: 45 } } },
      },
    });
    expect(
      await call("db.exec", {
        projectId: other,
        source: "user",
        sql: "UPDATE expenses SET balance = 40",
      }),
    ).toMatchObject({
      result: { changes: 1 },
    });
    expect([...balances.values()]).toEqual([40, 100]);
    expect(
      await call("db.migrate", {
        projectId: other,
        source: "user",
        name: "notes",
        sql: "ALTER TABLE expenses ADD COLUMN note TEXT",
      }),
    ).toMatchObject({
      result: { id: 1 },
    });
    expect(
      await call("db.migrationWarnings", { table: "expenses", column: "balance" }),
    ).toMatchObject(
      appId === BOTTEGA_BASE_APP_ID
        ? { result: ["Expenses depends on balance"] }
        : { error: { code: "invalid_request" } },
    );
    const selection = {
      tableId: "expenses",
      query: { fields: ["balance"] },
      records: [{ key: "x", revision: 2 }],
    };
    expect(await call("ui.askBase", selection)).toMatchObject(
      appId === BOTTEGA_BASE_APP_ID ? { result: {} } : { error: { code: "method_not_found" } },
    );
    if (appId === BOTTEGA_BASE_APP_ID) {
      expect(
        await call("ui.askBase", { ...selection, source: { projectId: other } }),
      ).toMatchObject({ error: { code: "invalid_request" } });
      expect(await call("ui.askBase", { ...selection, records: [] })).toMatchObject({
        error: { code: "invalid_request" },
      });
    }
    expect(questions).toEqual(appId === BOTTEGA_BASE_APP_ID ? [selection] : []);
    expect(
      await call("ui.setHeader", { title: "Expenses", subtitle: "2 rows", narrow: true }),
    ).toMatchObject(
      appId === BOTTEGA_BASE_APP_ID ? { result: {} } : { error: { code: "method_not_found" } },
    );
    expect(
      await call("ui.setDock", {
        mode: "actions",
        items: [
          { id: "find" },
          { id: "filter", active: true, count: 1 },
          { id: "fields", active: true, count: 2 },
        ],
        canAdd: true,
      }),
    ).toMatchObject(
      appId === BOTTEGA_BASE_APP_ID ? { result: {} } : { error: { code: "method_not_found" } },
    );
    expect(
      await call("ui.setMenu", {
        mode: "table",
        tableName: "Expenses",
        description: "Track expenses",
        canSwitchTable: true,
        canWrite: true,
        writable: true,
      }),
    ).toMatchObject(
      appId === BOTTEGA_BASE_APP_ID ? { result: {} } : { error: { code: "method_not_found" } },
    );
    expect(
      await call("ui.setSearch", {
        requestId: 1,
        tableName: "Expenses",
        query: "coffee",
        offset: 0,
        items: [{ id: "1", title: "Coffee", subtitle: "Food · $5", meta: "#1" }],
        hasMore: false,
        filtered: false,
        canAdd: true,
      }),
    ).toMatchObject(
      appId === BOTTEGA_BASE_APP_ID ? { result: {} } : { error: { code: "method_not_found" } },
    );
    expect(await call("ui.togglePin", {})).toMatchObject(
      appId === BOTTEGA_BASE_APP_ID ? { result: {} } : { error: { code: "method_not_found" } },
    );
    expect(await call("ui.openInNewWindow", {})).toMatchObject(
      appId === BOTTEGA_BASE_APP_ID ? { result: {} } : { error: { code: "method_not_found" } },
    );
    expect(await call("ui.closeCard", {})).toMatchObject(
      appId === BOTTEGA_BASE_APP_ID ? { result: {} } : { error: { code: "method_not_found" } },
    );
    expect(await call("ui.setHeaderHover", { hovered: true })).toMatchObject(
      appId === BOTTEGA_BASE_APP_ID ? { result: {} } : { error: { code: "method_not_found" } },
    );
    expect(await call("ui.setHeaderHover", { hovered: false })).toMatchObject(
      appId === BOTTEGA_BASE_APP_ID ? { result: {} } : { error: { code: "method_not_found" } },
    );
    expect(headerHovers).toEqual(appId === BOTTEGA_BASE_APP_ID ? [true, false] : []);
    expect(await call("ui.routeChanged", { route: BASE_TABLE_LIST_ROUTE })).toMatchObject(
      appId === BOTTEGA_BASE_APP_ID ? { result: {} } : { error: { code: "invalid_request" } },
    );
    expect(await call("ui.routeChanged", { route: "table/Expenses" })).toMatchObject(
      appId === BOTTEGA_BASE_APP_ID ? { result: {} } : { error: { code: "invalid_request" } },
    );
    expect(await call("ui.routeChanged", { route: "invalid/route" })).toMatchObject({
      error: { code: "invalid_request" },
    });
    expect(routes).toEqual(
      appId === BOTTEGA_BASE_APP_ID ? [BASE_TABLE_LIST_ROUTE, "table/Expenses"] : [],
    );
    expect(headers).toEqual(
      appId === BOTTEGA_BASE_APP_ID
        ? [{ title: "Expenses", subtitle: "2 rows", narrow: true }]
        : [],
    );
    expect(docks).toEqual(
      appId === BOTTEGA_BASE_APP_ID
        ? [
            {
              mode: "actions",
              items: [
                { id: "find" },
                { id: "filter", active: true, count: 1 },
                { id: "fields", active: true, count: 2 },
              ],
              canAdd: true,
            },
          ]
        : [],
    );
    expect(menus).toEqual(
      appId === BOTTEGA_BASE_APP_ID
        ? [
            {
              mode: "table",
              tableName: "Expenses",
              description: "Track expenses",
              canSwitchTable: true,
              canWrite: true,
              writable: true,
            },
          ]
        : [],
    );
    expect(searches).toEqual(
      appId === BOTTEGA_BASE_APP_ID
        ? [
            {
              requestId: 1,
              tableName: "Expenses",
              query: "coffee",
              offset: 0,
              items: [{ id: "1", title: "Coffee", subtitle: "Food · $5", meta: "#1" }],
              hasMore: false,
              filtered: false,
              canAdd: true,
            },
          ]
        : [],
    );
    expect(pinToggles).toBe(appId === BOTTEGA_BASE_APP_ID ? 1 : 0);
    expect(windowOpens).toBe(appId === BOTTEGA_BASE_APP_ID ? 1 : 0);
    expect(cardCloses).toBe(appId === BOTTEGA_BASE_APP_ID ? 1 : 0);
    bridge.updateContext({
      route: "",
      routeRevision: 0,
      locale: "en",
      canWrite: true,
      headerInsets: { left: 36, right: 68, height: 40, focused: false, headerHovered: false },
    });
    expect(messages.at(-1)).toEqual({
      bottega: 1,
      type: "event",
      event: "headerinsetschange",
      payload: { left: 36, right: 68, height: 40, focused: false, headerHovered: false },
    });
    bridge.updateContext({
      route: "",
      routeRevision: 0,
      locale: "en",
      canWrite: true,
      headerInsets: { left: 36, right: 68, height: 40, focused: false, headerHovered: true },
    });
    expect(messages.at(-1)).toEqual({
      bottega: 1,
      type: "event",
      event: "headerinsetschange",
      payload: { left: 36, right: 68, height: 40, focused: false, headerHovered: true },
    });
    bridge.updateContext({
      route: "",
      routeRevision: 0,
      locale: "en",
      canWrite: true,
    });
    expect(messages.at(-1)).toEqual({
      bottega: 1,
      type: "event",
      event: "headerinsetschange",
      payload: { left: 0, right: 0 },
    });
    bridge.dockAction("filter");
    expect(messages.at(-1)).toEqual({
      bottega: 1,
      type: "event",
      event: "dockaction",
      payload: "filter",
    });
    bridge.menuAction("rename-table");
    expect(messages.at(-1)).toEqual({
      bottega: 1,
      type: "event",
      event: "menuaction",
      payload: "rename-table",
    });
    bridge.searchCommand({ kind: "query", requestId: 2, query: "tea", offset: 0, limit: 50 });
    expect(messages.at(-1)).toEqual({
      bottega: 1,
      type: "event",
      event: "searchcommand",
      payload: { kind: "query", requestId: 2, query: "tea", offset: 0, limit: 50 },
    });
    bridge.goBack();
    expect(messages.at(-1)).toEqual({
      bottega: 1,
      type: "event",
      event: "back",
      payload: undefined,
    });
  },
);

it("propagates accessExpiresAt and handles read-only ui.downloadAttachment with single 401 retry", async () => {
  const projectId = ProjectId.make("media-project");
  const environmentId = EnvironmentId.make("env-1");
  const fileId = `${"a".repeat(64)}.mp4`;
  const now = 1_800_000_000_000;
  using _now = vi.spyOn(Date, "now").mockReturnValue(now);

  const initialAccess: AppAccess = {
    entryUrl: "https://host.example/api/apps/media-project/bottega.base/~grant1.sig/index.html",
    fileUrlPrefix: "https://host.example/api/app-files/media-project/~grant1.sig/",
    expiresAt: now + 3_600_000,
  };
  const renewedAccess: AppAccess = {
    entryUrl: "https://host.example/api/apps/media-project/bottega.base/~grant2.sig/index.html",
    fileUrlPrefix: "https://host.example/api/app-files/media-project/~grant2.sig/",
    expiresAt: now + 7_200_000,
  };
  let currentAccess: AppAccess = initialAccess;

  const app: AppDetail = {
    projectId,
    projectName: "Media",
    appId: BOTTEGA_BASE_APP_ID,
    name: "Base",
    description: "Project tables",
    icon: "table-2",
    pinned: false,
    builtIn: true,
    version: 0,
    snapshotId: "snapshot",
    accessExpiresAt: initialAccess.expiresAt,
    runtimeVersion: "1",
    entryUrl: "/api/apps/media-project/bottega.base/~grant1.sig/index.html",
    fileUrlPrefix: "/api/app-files/media-project/~grant1.sig/",
    manifest: {
      id: BOTTEGA_BASE_APP_ID,
      name: "Base",
      description: "Project tables",
      version: 1,
      entry: "index.html",
      tables: [],
      sdk: "1",
    },
  };
  const runtime = Atom.runtime(
    Layer.effect(EnvironmentRegistry, Effect.die("Unexpected live App RPC")),
  );
  const { bridgeRpc: rpc } = createAppRpc(runtime, Atom.make([]));
  const registry = AtomRegistry.make();
  using _registry = { [Symbol.dispose]: () => registry.dispose() };

  const requests: AppAttachmentDownloadRequest[] = [];
  const nextStatuses: AppAttachmentDownloadStatus[] = [];
  const renewAccess = vi.fn(async (): Promise<AppAccess | undefined> => {
    currentAccess = renewedAccess;
    return renewedAccess;
  });
  const onDownloadAttachment = vi.fn(async (request: AppAttachmentDownloadRequest) => {
    requests.push(request);
    return nextStatuses.shift() ?? "started";
  });

  const bridge = createAppBridge({
    rpc,
    registry,
    environmentId,
    app,
    context: () => ({
      route: "",
      routeRevision: 0,
      locale: "en",
      theme: "light",
      canWrite: false,
      surface: "page",
    }),
    messages: {
      invalidRequest: "Invalid request",
      forbidden: "Forbidden",
      unavailable: "Unavailable",
    },
    access: () => currentAccess,
    renewAccess,
    taskStatus: () => Atom.make(undefined),
    onReady: () => {},
    onTask: () => {},
    onDownloadAttachment,
  });
  using _bridge = { [Symbol.dispose]: () => bridge.close() };

  let pending: ((response: unknown) => void) | undefined;
  const messages: unknown[] = [];
  const receive = bridge.connect(
    { bottega: 1, type: "request", id: 1, method: "init", params: { sdk: "1" } },
    {
      send: (response) => {
        messages.push(response);
        pending?.(response);
      },
      close: () => {},
    },
  );
  expect(messages[0]).toMatchObject({
    result: {
      canWrite: false,
      entryUrl: initialAccess.entryUrl,
      fileUrlPrefix: initialAccess.fileUrlPrefix,
      expiresAt: initialAccess.expiresAt,
    },
  });

  bridge.setAccess(renewedAccess);
  expect(messages.at(-1)).toEqual({
    bottega: 1,
    type: "event",
    event: "app.access",
    payload: renewedAccess,
  });

  let id = 1;
  const call = (method: string, params: unknown) => {
    const response = Promise.withResolvers<unknown>();
    pending = response.resolve;
    receive!({ bottega: 1, type: "request", id: ++id, method, params });
    return response.promise;
  };

  // Rejects invalid AppFileId without touching the host handler.
  expect(
    await call("ui.downloadAttachment", { id: "../secret.mp4", name: "clip.mp4" }),
  ).toMatchObject({ error: { code: "invalid_request" } });
  expect(onDownloadAttachment).not.toHaveBeenCalled();

  // Allows empty, omitted, and >255-char legacy names so the server/host can truncate or fall back to id.
  currentAccess = initialAccess;
  const legacyLongName = `${"a".repeat(300)}.mp4`;
  nextStatuses.push("started", "started", "started");
  expect(await call("ui.downloadAttachment", { id: fileId, name: "" })).toMatchObject({
    result: { status: "started" },
  });
  expect(await call("ui.downloadAttachment", { id: fileId })).toMatchObject({
    result: { status: "started" },
  });
  expect(await call("ui.downloadAttachment", { id: fileId, name: legacyLongName })).toMatchObject({
    result: { status: "started" },
  });
  expect(requests).toEqual([
    {
      id: fileId,
      name: "",
      url: `${initialAccess.fileUrlPrefix}${fileId}?download=1`,
    },
    {
      id: fileId,
      name: "",
      url: `${initialAccess.fileUrlPrefix}${fileId}?download=1`,
    },
    {
      id: fileId,
      name: legacyLongName,
      url: `${initialAccess.fileUrlPrefix}${fileId}?download=1&name=${encodeURIComponent(legacyLongName)}`,
    },
  ]);
  requests.length = 0;

  // Read-only session constructs download URL from host fileUrlPrefix and retries once on 401.
  currentAccess = initialAccess;
  nextStatuses.push("unauthorized", "started");
  expect(
    await call("ui.downloadAttachment", {
      id: fileId,
      name: "镜头03.mp4",
      mimeType: "video/mp4",
      url: "https://evil.example/ignored",
    }),
  ).toMatchObject({ result: { status: "started" } });
  expect(renewAccess).toHaveBeenCalledTimes(1);
  expect(requests).toEqual([
    {
      id: fileId,
      name: "镜头03.mp4",
      mimeType: "video/mp4",
      url: `${initialAccess.fileUrlPrefix}${fileId}?download=1&name=${encodeURIComponent("镜头03.mp4")}`,
    },
    {
      id: fileId,
      name: "镜头03.mp4",
      mimeType: "video/mp4",
      url: `${renewedAccess.fileUrlPrefix}${fileId}?download=1&name=${encodeURIComponent("镜头03.mp4")}`,
    },
  ]);

  // Persistent 401 stops after a single retry.
  renewAccess.mockClear();
  requests.length = 0;
  currentAccess = initialAccess;
  nextStatuses.push("unauthorized", "unauthorized");
  expect(await call("ui.downloadAttachment", { id: fileId, name: "clip.mp4" })).toMatchObject({
    result: { status: "unauthorized" },
  });
  expect(renewAccess).toHaveBeenCalledTimes(1);
  expect(requests).toHaveLength(2);

  // Near-expiry access renews proactively before the first download attempt.
  renewAccess.mockClear();
  requests.length = 0;
  currentAccess = { ...initialAccess, expiresAt: now + 30_000 };
  nextStatuses.push("started");
  expect(await call("ui.downloadAttachment", { id: fileId, name: "clip.mp4" })).toMatchObject({
    result: { status: "started" },
  });
  expect(renewAccess).toHaveBeenCalledTimes(1);
  expect(requests).toHaveLength(1);
  expect(requests[0]?.url.startsWith(renewedAccess.fileUrlPrefix)).toBe(true);

  // A failed proactive renewal while the existing grant is still unexpired does not consume the 401 retry.
  renewAccess.mockClear();
  requests.length = 0;
  currentAccess = { ...initialAccess, expiresAt: now + 30_000 };
  renewAccess.mockResolvedValueOnce(undefined);
  nextStatuses.push("unauthorized", "started");
  expect(await call("ui.downloadAttachment", { id: fileId, name: "clip.mp4" })).toMatchObject({
    result: { status: "started" },
  });
  expect(renewAccess).toHaveBeenCalledTimes(2);
  expect(requests).toHaveLength(2);
  expect(requests[0]?.url.startsWith(initialAccess.fileUrlPrefix)).toBe(true);
  expect(requests[1]?.url.startsWith(renewedAccess.fileUrlPrefix)).toBe(true);

  // Non-401 terminal statuses never renew or retry (protects mobile share sheet from reopening).
  for (const terminal of [
    "not_found",
    "dismissed",
    "cancelled",
    "unavailable",
    "failed",
  ] as const) {
    renewAccess.mockClear();
    requests.length = 0;
    currentAccess = initialAccess;
    nextStatuses.push(terminal);
    expect(await call("ui.downloadAttachment", { id: fileId, name: "clip.mp4" })).toMatchObject({
      result: { status: terminal },
    });
    expect(renewAccess).not.toHaveBeenCalled();
    expect(requests).toHaveLength(1);
  }
});

it.each(["expenses", BOTTEGA_BASE_APP_ID])(
  "gates, updates, and cancels ui.openProjectFile and ui.searchProjectFiles (%s)",
  async (appId) => {
    const projectId = ProjectId.make("project-files");
    const environmentId = EnvironmentId.make("env-1");
    const app: AppDetail = {
      projectId,
      projectName: "Files",
      appId,
      name: "Files",
      description: "Project files",
      icon: "table-2",
      pinned: false,
      builtIn: appId === BOTTEGA_BASE_APP_ID,
      version: 1,
      snapshotId: "snap",
      accessExpiresAt: 0,
      runtimeVersion: "1",
      entryUrl: "/app",
      fileUrlPrefix: "/files/",
      manifest: {
        id: appId,
        name: "Files",
        description: "Project files",
        version: 1,
        entry: "index.html",
        tables: [],
        sdk: "1",
      },
    };
    const runtime = Atom.runtime(
      Layer.effect(EnvironmentRegistry, Effect.die("Unexpected live App RPC")),
    );
    const { bridgeRpc: rpc } = createAppRpc(runtime, Atom.make([]));
    const resolveCalls: unknown[] = [];
    let pendingResolve:
      | {
          readonly path: string;
          readonly deferred: ReturnType<
            typeof Promise.withResolvers<{ status: "ok"; relativePath: string }>
          >;
        }
      | undefined;
    rpc.resolveProjectFile.run = (_registry, target) => {
      resolveCalls.push(target);
      if (target.input.path === "missing.md") {
        return Effect.succeed({ status: "not_found" as const });
      }
      if (target.input.path === "slow.md" || target.input.path === "close-while-pending.md") {
        const deferred = Promise.withResolvers<{ status: "ok"; relativePath: string }>();
        pendingResolve = { path: target.input.path, deferred };
        return Effect.promise(() => deferred.promise);
      }
      return Effect.succeed({
        status: "ok" as const,
        relativePath: target.input.path,
      });
    };
    rpc.searchProjectFiles.run = (_registry, target) =>
      Effect.succeed({
        entries:
          target.input.projectId === projectId
            ? [{ path: ".agents/skills/demo/SKILL.md", parentPath: ".agents/skills/demo" }]
            : [],
        truncated: false,
      });

    const opened: unknown[] = [];
    const registry = AtomRegistry.make();
    using _registry = { [Symbol.dispose]: () => registry.dispose() };
    const bridge = createAppBridge({
      rpc,
      registry,
      environmentId,
      app,
      context: () => ({
        route: "",
        routeRevision: 0,
        locale: "en",
        theme: "light",
        canWrite: false,
        surface: "panel",
      }),
      messages: {
        invalidRequest: "Invalid request",
        forbidden: "Forbidden",
        unavailable: "Unavailable",
      },
      access: () => undefined,
      renewAccess: async () => undefined,
      taskStatus: () => Atom.make(undefined),
      onReady: () => {},
      onTask: () => {},
      canOpenProjectFile: false,
      canSearchProjectFiles: false,
      onOpenProjectFile: (request) => {
        opened.push(request);
        return "opened";
      },
    });
    using _bridge = { [Symbol.dispose]: () => bridge.close() };

    const pendingById = new Map<number, (response: unknown) => void>();
    const messages: unknown[] = [];
    const receive = bridge.connect(
      { bottega: 1, type: "request", id: 1, method: "init", params: { sdk: "1" } },
      {
        send: (response) => {
          messages.push(response);
          if (response && typeof response === "object" && "id" in response) {
            const id = Number(response.id);
            const resolver = pendingById.get(id);
            if (resolver) {
              pendingById.delete(id);
              resolver(response);
            }
          }
        },
        close: () => {},
      },
    );
    // Capabilities start disabled when grants have not arrived yet.
    expect(
      (messages[0] as { result?: { capabilities?: unknown } }).result?.capabilities,
    ).toBeUndefined();

    let id = 1;
    const call = (method: string, params: unknown) => {
      const requestId = ++id;
      const response = Promise.withResolvers<unknown>();
      pendingById.set(requestId, response.resolve);
      receive!({ bottega: 1, type: "request", id: requestId, method, params });
      return response.promise;
    };

    expect(
      await call("ui.openProjectFile", { path: ".agents/skills/demo/SKILL.md" }),
    ).toMatchObject({ error: { code: "method_not_found" } });

    // Delayed grant arrives after mount and emits capabilitieschange.
    bridge.updateCapabilities({ openProjectFile: true, searchProjectFiles: true });
    expect(messages.at(-1)).toEqual({
      bottega: 1,
      type: "event",
      event: "capabilitieschange",
      payload:
        appId === BOTTEGA_BASE_APP_ID
          ? { openProjectFile: true, searchProjectFiles: true }
          : { openProjectFile: true },
    });

    // Lexical traversal & absolute paths are blocked before RPC or host callback.
    expect(await call("ui.openProjectFile", { path: "../secret.md" })).toMatchObject({
      result: { status: "outside_workspace" },
    });
    expect(await call("ui.openProjectFile", { path: "/etc/passwd" })).toMatchObject({
      result: { status: "outside_workspace" },
    });
    expect(await call("ui.openProjectFile", { path: "bad\0.md" })).toMatchObject({
      result: { status: "invalid_path" },
    });
    expect(resolveCalls).toHaveLength(0);
    expect(opened).toHaveLength(0);

    // Missing file propagates not_found without opening host viewer.
    expect(await call("ui.openProjectFile", { path: "missing.md" })).toMatchObject({
      result: { status: "not_found" },
    });
    expect(resolveCalls).toHaveLength(1);
    expect(opened).toHaveLength(0);

    // Valid file resolves against host-bound projectId and invokes host callback.
    expect(
      await call("ui.openProjectFile", {
        path: "./.agents/skills/demo/SKILL.md",
        projectId: "ignored-project",
      }),
    ).toMatchObject({
      result: { status: "opened" },
    });
    expect(resolveCalls.at(-1)).toMatchObject({
      environmentId,
      input: {
        projectId,
        path: ".agents/skills/demo/SKILL.md",
      },
    });
    expect(opened).toEqual([{ relativePath: ".agents/skills/demo/SKILL.md" }]);

    // A slower open request superseded by a newer one must not invoke the host callback.
    const slowRequest = call("ui.openProjectFile", { path: "slow.md" });
    const slowPending = pendingResolve!;
    expect(slowPending.path).toBe("slow.md");
    expect(await call("ui.openProjectFile", { path: "fast.md" })).toMatchObject({
      result: { status: "opened" },
    });
    slowPending.deferred.resolve({ status: "ok", relativePath: "slow.md" });
    expect(await slowRequest).toMatchObject({ result: { status: "unavailable" } });
    expect(opened).toEqual([
      { relativePath: ".agents/skills/demo/SKILL.md" },
      { relativePath: "fast.md" },
    ]);

    // Project file search is restricted to built-in Base.
    expect(await call("ui.searchProjectFiles", { query: "skill", limit: 5 })).toMatchObject(
      appId === BOTTEGA_BASE_APP_ID
        ? {
            result: {
              entries: [
                { path: ".agents/skills/demo/SKILL.md", parentPath: ".agents/skills/demo" },
              ],
              truncated: false,
            },
          }
        : { error: { code: "method_not_found" } },
    );

    // Closing the bridge while resolution is pending prevents the late host callback.
    opened.length = 0;
    pendingResolve = undefined;
    receive!({
      bottega: 1,
      type: "request",
      id: ++id,
      method: "ui.openProjectFile",
      params: { path: "close-while-pending.md" },
    });
    const closingPending = pendingResolve!;
    expect(closingPending.path).toBe("close-while-pending.md");
    bridge.close();
    closingPending.deferred.resolve({ status: "ok", relativePath: "close-while-pending.md" });
    await Promise.resolve();
    await Promise.resolve();
    expect(opened).toHaveLength(0);
  },
);

it("prefetches Base catalog tables and metadata once, invalidating on db.changed and cleaning up on close", async () => {
  const projectId = ProjectId.make("base-prefetch-project");
  const environmentId = EnvironmentId.make("first-environment");
  const app: AppDetail = {
    projectId,
    projectName: "Base",
    appId: BOTTEGA_BASE_APP_ID,
    name: "Base",
    description: "Project tables",
    icon: "table-2",
    pinned: false,
    builtIn: true,
    version: 1,
    snapshotId: "snapshot-base",
    accessExpiresAt: 0,
    runtimeVersion: "1",
    entryUrl: "/app",
    fileUrlPrefix: "/files/",
    manifest: {
      id: BOTTEGA_BASE_APP_ID,
      name: "Base",
      description: "Project tables",
      version: 1,
      entry: "index.html",
      tables: [],
      sdk: "1",
    },
  };
  const runtime = Atom.runtime(
    Layer.effect(EnvironmentRegistry, Effect.die("Unexpected live App RPC")),
  );
  const { bridgeRpc: rpc } = createAppRpc(runtime, Atom.make([]));
  const dbChangeAtom = Atom.make<
    AsyncResult.AsyncResult<{
      readonly projectId: ProjectId;
      readonly tables: ReadonlyArray<string>;
      readonly schemaChanged: boolean;
      readonly source: "agent" | "app" | "user";
      readonly at: string;
    }>
  >(AsyncResult.initial());
  let tablesCalls = 0;
  const queryCalls: string[] = [];
  const sampleTables = [
    { name: "Orders", columns: [], rowCount: 2, primaryKey: ["id"] },
    { name: "_base_fields", columns: [], rowCount: 1, primaryKey: ["table_name", "column_name"] },
    { name: "_base_views", columns: [], rowCount: 1, primaryKey: ["id"] },
  ] as never;
  rpc.tables.run = () =>
    Effect.sync(() => {
      tablesCalls += 1;
      return sampleTables;
    });
  rpc.query.run = (_registry, target) =>
    Effect.sync(() => {
      queryCalls.push(target.input.sql);
      return { rows: [{ source: target.input.sql }], hasMore: false };
    });
  const testRpc = {
    ...rpc,
    dbChanges: (() => dbChangeAtom) as typeof rpc.dbChanges,
  };

  const registry = AtomRegistry.make();
  using _registry = { [Symbol.dispose]: () => registry.dispose() };
  const makeBaseBridge = () =>
    createAppBridge({
      rpc: testRpc,
      registry,
      environmentId,
      app,
      prefetchBaseCatalog: true,
      context: () => ({
        route: "",
        routeRevision: 0,
        locale: "en",
        theme: "light",
        canWrite: true,
        surface: "panel",
      }),
      messages: {
        invalidRequest: "Invalid request",
        forbidden: "Forbidden",
        unavailable: "Unavailable",
      },
      access: () => undefined,
      renewAccess: async () => undefined,
      taskStatus: () => Atom.make(undefined),
      onReady: () => {},
      onTask: () => {},
    });

  // 1. Prefetch executes db.tables + _base_fields + _base_views once and satisfies Base's initial reads.
  const bridge = makeBaseBridge();
  using _bridge = { [Symbol.dispose]: () => bridge.close() };
  let pending: ((response: unknown) => void) | undefined;
  const receive = bridge.connect(
    { bottega: 1, type: "request", id: 1, method: "init", params: { sdk: "1" } },
    { send: (response) => pending?.(response), close: () => {} },
  )!;
  let id = 1;
  const call = (method: string, params: unknown) => {
    const response = Promise.withResolvers<unknown>();
    pending = response.resolve;
    receive({ bottega: 1, type: "request", id: ++id, method, params });
    return response.promise;
  };

  expect(await call("db.tables", {})).toMatchObject({ result: sampleTables });
  expect(
    await call("db.query", {
      sql: 'SELECT * FROM "_base_fields" ORDER BY position, column_name',
      params: [],
      limit: 500,
      offset: 0,
    }),
  ).toMatchObject({
    result: { rows: [{ source: 'SELECT * FROM "_base_fields" ORDER BY position, column_name' }] },
  });
  expect(
    await call("db.query", {
      sql: 'SELECT * FROM "_base_views" ORDER BY position, id',
      params: [],
      limit: 500,
      offset: 0,
    }),
  ).toMatchObject({
    result: { rows: [{ source: 'SELECT * FROM "_base_views" ORDER BY position, id' }] },
  });
  expect(tablesCalls).toBe(1);
  expect(queryCalls).toHaveLength(2);

  // Subsequent reads bypass the consumed one-shot prefetch cache.
  await call("db.tables", {});
  expect(tablesCalls).toBe(2);

  // 2. A db.changed event before consumption invalidates the prefetched results so Base reads fresh data.
  tablesCalls = 0;
  queryCalls.length = 0;
  const bridge2 = makeBaseBridge();
  using _bridge2 = { [Symbol.dispose]: () => bridge2.close() };
  registry.set(
    dbChangeAtom,
    AsyncResult.success({
      projectId,
      tables: ["Orders"],
      schemaChanged: true,
      source: "app",
      at: "2026-12-22T00:00:00.000Z",
    }),
  );
  let pending2: ((response: unknown) => void) | undefined;
  const receive2 = bridge2.connect(
    { bottega: 1, type: "request", id: 1, method: "init", params: { sdk: "1" } },
    { send: (response) => pending2?.(response), close: () => {} },
  )!;
  const call2 = (method: string, params: unknown) => {
    const response = Promise.withResolvers<unknown>();
    pending2 = response.resolve;
    receive2({ bottega: 1, type: "request", id: ++id, method, params });
    return response.promise;
  };
  await call2("db.tables", {});
  expect(tablesCalls).toBe(2);

  // 3. A rejected table prefetch disposes its dbChanges subscription immediately and falls back to live db.tables.
  tablesCalls = 0;
  let activeDbChangeSubscribers = 0;
  const trackedRegistry = {
    get: registry.get.bind(registry),
    set: registry.set.bind(registry),
    subscribe: ((atom: unknown, listener: unknown) => {
      if (atom === dbChangeAtom) activeDbChangeSubscribers += 1;
      const stop = registry.subscribe(atom as never, listener as never);
      return () => {
        if (atom === dbChangeAtom) activeDbChangeSubscribers -= 1;
        stop();
      };
    }) as typeof registry.subscribe,
  } as typeof registry;
  rpc.tables.run = () =>
    Effect.suspend(() => {
      tablesCalls += 1;
      return tablesCalls === 1
        ? Effect.fail(new Error("transient tables failure") as never)
        : Effect.succeed(sampleTables);
    });
  const bridge3 = createAppBridge({
    rpc: testRpc,
    registry: trackedRegistry,
    environmentId,
    app,
    prefetchBaseCatalog: true,
    context: () => ({
      route: "",
      routeRevision: 0,
      locale: "en",
      theme: "light",
      canWrite: true,
      surface: "panel",
    }),
    messages: {
      invalidRequest: "Invalid request",
      forbidden: "Forbidden",
      unavailable: "Unavailable",
    },
    access: () => undefined,
    renewAccess: async () => undefined,
    taskStatus: () => Atom.make(undefined),
    onReady: () => {},
    onTask: () => {},
  });
  using _bridge3 = { [Symbol.dispose]: () => bridge3.close() };
  await vi.waitFor(() => {
    expect(activeDbChangeSubscribers).toBe(0);
  });
  let pending3: ((response: unknown) => void) | undefined;
  const receive3 = bridge3.connect(
    { bottega: 1, type: "request", id: 1, method: "init", params: { sdk: "1" } },
    { send: (response) => pending3?.(response), close: () => {} },
  )!;
  const call3 = (method: string, params: unknown) => {
    const response = Promise.withResolvers<unknown>();
    pending3 = response.resolve;
    receive3({ bottega: 1, type: "request", id: ++id, method, params });
    return response.promise;
  };
  expect(await call3("db.tables", {})).toMatchObject({ result: sampleTables });
  expect(tablesCalls).toBe(2);
});
