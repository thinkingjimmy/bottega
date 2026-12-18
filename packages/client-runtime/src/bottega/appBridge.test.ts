/**
 * [INPUT]: App requests that name a different project or ask for a Base-only operation.
 * [OUTPUT]: Checks that host-selected scope and write attribution survive incoming SDK requests.
 * [POS]: Unit tests for the App bridge shared by web and mobile.
 * [PROTOCOL]: Update this header when making changes.
 */

import { BOTTEGA_BASE_APP_ID, EnvironmentId, ProjectId, type AppDetail } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { Atom, AtomRegistry } from "effect/reactivity";
import { expect, it } from "vite-plus/test";
import { EnvironmentRegistry } from "../connection/registry.ts";
import { createAppBridge } from "./appBridge.ts";
import { createAppRpc } from "./appRpc.ts";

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
      entryUrl: "/app",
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
    rpc.migrate.run = (_registry, target) =>
      Effect.succeed({
        id: target.input.projectId === projectId && target.input.source === `app:${appId}` ? 1 : 0,
      });
    rpc.migrationWarnings.run = () => Effect.succeed(["Expenses depends on balance"]);
    const registry = AtomRegistry.make();
    using _registry = { [Symbol.dispose]: () => registry.dispose() };
    const headers: unknown[] = [];
    const docks: unknown[] = [];
    const menus: unknown[] = [];
    const searches: unknown[] = [];
    let pinToggles = 0;
    let windowOpens = 0;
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
                setHeader: true,
                setDock: true,
                setMenu: true,
                setSearch: true,
                togglePin: true,
                openInNewWindow: true,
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
      await call("db.query", { projectId: other, sql: "SELECT balance FROM expenses" }),
    ).toMatchObject({
      result: { rows: [{ balance: 35 }], hasMore: false },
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
    bridge.updateContext({
      route: "",
      routeRevision: 0,
      locale: "en",
      canWrite: true,
      headerInsets: { left: 36, right: 68, height: 40 },
    });
    expect(messages.at(-1)).toEqual({
      bottega: 1,
      type: "event",
      event: "headerinsetschange",
      payload: { left: 36, right: 68, height: 40 },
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
