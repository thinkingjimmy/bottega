/**
 * [INPUT]: The standalone App SDK and an isolated host that speaks its MessagePort protocol.
 * [OUTPUT]: Checks initialization, database request forms, subscription cleanup, failures, and attachment renewal.
 * [POS]: Unit tests for sdk.js on web and native transports.
 * [PROTOCOL]: Update this header when making changes.
 */
/// <reference lib="esnext.disposable" />

import * as NodeEvents from "node:events";
import * as NodeFS from "node:fs";
import * as NodeVM from "node:vm";
import * as NodeWorkerThreads from "node:worker_threads";
import { expect, it } from "vite-plus/test";

const source = NodeFS.readFileSync(new URL("./sdk.js", import.meta.url), "utf8");
const origin = "https://host.example";
const entry = origin + "/api/apps/project/expenses/~original.signature/index.html";
const filePrefix = origin + "/api/app-files/project/~original.signature/";
const initialExpiresAt = 4_102_444_800_000;
const nextExpiresAt = initialExpiresAt + 3_600_000;
const nextEntry = entry.replace("original", "renewed");
const nextPrefix = filePrefix.replace("original", "renewed");
const fileId = "a".repeat(64) + ".bin";

class FileReaderFixture {
  readAsDataURL(blob) {
    void blob.arrayBuffer().then(
      (buffer) => {
        this.result =
          "data:application/octet-stream;base64," + Buffer.from(buffer).toString("base64");
        this.onload();
      },
      (error) => {
        this.error = error;
        this.onerror();
      },
    );
  }
}

function setup({ native = false, capabilities, aiConfigurations, results = {} } = {}) {
  const channel = new NodeWorkerThreads.MessageChannel();
  const host = channel.port2;
  const calls = [];
  const timers = new Map();
  let nextTimerId = 0;
  const location = {
    href: entry + "?bottega=session" + (native ? "&transport=webview" : "") + "#tab",
  };
  const document = { documentElement: { dataset: {} }, currentScript: { src: origin + "/sdk.js" } };
  const event = (name, payload) =>
    host.postMessage({ bottega: 1, type: "event", event: name, payload }, []);
  let handshake;
  const reply = (call) => {
    calls.push(call);
    const { id, method, params } = call;
    const outcome = results[method]?.(params);
    const deliver = (result) =>
      host.postMessage(
        {
          bottega: 1,
          type: "response",
          id,
          ...(result?.error ? { error: result.error } : { result: result ?? {} }),
        },
        [],
      );
    if (outcome && typeof outcome.then === "function") {
      void outcome.then(deliver);
    } else {
      deliver(outcome);
    }
  };
  host.on("message", (message) => {
    if (message.type === "request") reply(message);
  });
  const window = {
    location,
    history: {
      replaceState: (_state, _unused, url) => {
        location.href = url.href;
      },
    },
    addEventListener() {},
    parent: {
      postMessage(message, targetOrigin, ports) {
        handshake = { message, targetOrigin, ports };
        host.postMessage(
          {
            bottega: 1,
            type: "response",
            id: message.id,
            result: {
              entryUrl: entry,
              fileUrlPrefix: filePrefix,
              expiresAt: initialExpiresAt,
              theme: "dark",
              locale: "en",
              ...(aiConfigurations ? { aiConfigurations } : {}),
              ...(capabilities ? { capabilities } : {}),
            },
          },
          [],
        );
      },
    },
  };
  try {
    NodeVM.runInNewContext(source, {
      Blob,
      TextEncoder,
      atob,
      btoa,
      URL,
      window,
      document,
      FileReader: FileReaderFixture,
      MessageChannel: function () {
        return channel;
      },
      setTimeout: (callback, delay) => {
        const id = ++nextTimerId;
        timers.set(id, { callback, delay });
        return id;
      },
      clearTimeout: (id) => {
        timers.delete(id);
      },
    });
  } catch (error) {
    channel.port1.close();
    host.close();
    throw error;
  }
  return {
    sdk: window.bottega,
    location,
    document,
    calls,
    timers,
    handshake,
    event,
    fireAllTimers() {
      for (const [id, entry] of timers) {
        timers.delete(id);
        entry.callback();
      }
    },
    async flushEvents() {
      const ready = NodeEvents.once(host, "message");
      event("app.probe");
      const [message] = await ready;
      expect(message).toMatchObject({ type: "event", event: "app.ready" });
    },
    [Symbol.dispose]() {
      channel.port1.close();
      host.close();
    },
  };
}

it("initializes a session and round-trips database, UI, AI, and agent requests", async () => {
  const rows = {
    rows: [{ amount: 35 }],
    hasMore: true,
    recordIdentity: { tableId: "tbl-expenses", tableEpoch: 0, rowRevisions: ["0:1"] },
  };
  const updateRowResult = {
    status: "updated",
    record: {
      table: "expenses",
      tableId: "tbl-expenses",
      recordRevision: "0:1",
      key: [{ column: "id", storage: "integer", value: 1 }],
    },
    committed: {
      key: [{ column: "id", storage: "integer", value: 1 }],
      recordRevision: "0:1",
      cells: { amount: { storage: "integer", value: 42 } },
    },
  };
  const withError = {
    error: { code: "invalid_request", message: "Expected changes differ", details: { changes: 0 } },
  };
  using host = setup({
    results: {
      "db.query": () => rows,
      "db.exec": (params) =>
        params.expectedChanges === 2 ? withError : { changes: 1, lastInsertRowid: 12 },
      "db.updateRow": () => updateRowResult,
      "db.migrate": () => ({ id: 3 }),
      "db.migrationWarnings": () => ["Expenses"],
      "db.tables": () => [{ name: "expenses", description: "Record expenses" }],
      "ai.call": () => ({ total: 35 }),
      "agent.run": () => ({ threadId: "task-thread" }),
    },
  });
  const { sdk } = host;
  expect(await sdk.init()).toEqual({
    route: "",
    canWrite: false,
    theme: "dark",
    locale: "en",
    browser: { view: "unsupported", observe: "unsupported", decorate: "unsupported" },
  });
  expect(host.handshake).toMatchObject({
    targetOrigin: origin,
    message: {
      type: "request",
      method: "init",
      session: "session",
      params: { sdk: "1", assetMount: "~original.signature" },
    },
  });
  expect(host.handshake.ports).toHaveLength(1);
  expect(host.document.documentElement.dataset.theme).toBe("dark");
  expect(
    await sdk.db.query("SELECT amount FROM expenses", [], {
      limit: 1,
      offset: 2,
      withRecordIdentity: "expenses",
    }),
  ).toEqual(rows);
  const rowUpdate = {
    table: "expenses",
    tableId: "tbl-expenses",
    key: [{ column: "id", storage: "integer", value: 1 }],
    recordRevision: "0:1",
    columns: [
      {
        column: "amount",
        expected: { storage: "integer", value: 35 },
        next: { storage: "integer", value: 42 },
        kind: "non_attachment",
      },
    ],
  };
  expect(await sdk.db.updateRow(rowUpdate)).toEqual(updateRowResult);
  expect(
    await sdk.db.exec("INSERT INTO expenses VALUES (?)", [35], { expectedChanges: 1 }),
  ).toEqual({ changes: 1, lastInsertRowid: 12 });
  await expect(
    sdk.db.exec("UPDATE expenses SET amount = 40", undefined, { expectedChanges: 2 }),
  ).rejects.toMatchObject({
    name: "BottegaError",
    ...withError.error,
  });
  const migration = { name: "new_note", sql: "ALTER TABLE expenses ADD COLUMN note TEXT" };
  expect(await sdk.db.migrate(migration)).toEqual({ id: 3 });
  expect(await sdk.db.migrationWarnings({ table: "expenses", column: "note" })).toEqual([
    "Expenses",
  ]);
  expect(await sdk.db.tables()).toEqual([{ name: "expenses", description: "Record expenses" }]);
  expect(await sdk.ai.call("summarize", { month: 12 })).toEqual({ total: 35 });
  expect(await sdk.agent.run({ prompt: "Check the receipt", title: "Receipt" })).toEqual({
    threadId: "task-thread",
  });
  expect(await sdk.ui.routeChanged("/table/expenses")).toEqual({});
  expect(sdk.ui.shareCsv).toBeUndefined();
  expect(sdk.ui.setHeader).toBeUndefined();
  expect(sdk.ui.togglePin).toBeUndefined();
  expect(sdk.ui.openInNewWindow).toBeUndefined();
  expect(sdk.ui.closeCard).toBeUndefined();
  expect(sdk.ui.openProjectFile).toBeUndefined();
  expect(sdk.ui.searchProjectFiles).toBeUndefined();
  expect(host.calls.map(({ method, params }) => [method, params])).toEqual([
    [
      "db.query",
      {
        sql: "SELECT amount FROM expenses",
        params: [],
        limit: 1,
        offset: 2,
        withRecordIdentity: "expenses",
      },
    ],
    ["db.updateRow", rowUpdate],
    ["db.exec", { sql: "INSERT INTO expenses VALUES (?)", params: [35], expectedChanges: 1 }],
    ["db.exec", { sql: "UPDATE expenses SET amount = 40", expectedChanges: 2 }],
    [
      "app.error",
      expect.objectContaining({
        kind: "sdk",
        call: {
          method: "db.exec",
          code: "invalid_request",
          sql: "UPDATE expenses SET amount = 40",
        },
      }),
    ],
    ["db.migrate", migration],
    ["db.migrationWarnings", { table: "expenses", column: "note" }],
    ["db.tables", {}],
    ["ai.call", { name: "summarize", input: { month: 12 } }],
    ["agent.run", { prompt: "Check the receipt", title: "Receipt" }],
    ["ui.routeChanged", { route: "/table/expenses" }],
  ]);
});

it("delivers changes only to current subscribers and updates the context", async () => {
  using host = setup();
  const { sdk } = host;
  await sdk.init();
  const changes = [];
  const stop = sdk.db.subscribe(["expenses"], (change) => changes.push(change));
  await sdk.db.tables();
  const request = host.calls.find(({ method }) => method === "db.subscribe");
  expect(request.params.tables).toEqual(["expenses"]);
  const { subscriptionId } = request.params;
  const payload = { tables: ["expenses"], schemaChanged: true };
  const navigations = [];
  const stopNavigation = sdk.on("navigate", (route) => navigations.push(route));
  const tasks = [];
  sdk.on("agentdone", (task) => tasks.push(task));
  host.event("db.changed", { ...payload, subscriptionId: subscriptionId + 1 });
  host.event("db.changed", { ...payload, subscriptionId });
  host.event("navigate", "/table/expenses");
  host.event("localechange", "zh-CN");
  host.event("permissionschange", true);
  host.event("themechange", { theme: "light" });
  host.event("agentdone", { threadId: "task-thread", status: "completed" });
  await host.flushEvents();
  expect(changes).toEqual([payload]);
  expect(navigations).toEqual(["/table/expenses"]);
  expect(tasks).toEqual([{ threadId: "task-thread", status: "completed" }]);
  expect(sdk.context).toEqual({
    route: "/table/expenses",
    locale: "zh-CN",
    canWrite: true,
    theme: "light",
    browser: { view: "unsupported", observe: "unsupported", decorate: "unsupported" },
  });
  expect(host.document.documentElement.dataset.theme).toBe("light");

  stop();
  stop();
  stopNavigation();
  await sdk.db.tables();
  host.event("db.changed", { ...payload, subscriptionId });
  host.event("navigate", "/table/receipts");
  await host.flushEvents();
  expect(host.calls.filter(({ method }) => method === "db.unsubscribe")).toMatchObject([
    { params: { subscriptionId } },
  ]);
  expect(changes).toHaveLength(1);
  expect(navigations).toHaveLength(1);
  expect(sdk.context.route).toBe("/table/receipts");
});

it.each([false, true])("uploads and renews attachment access (native: %s)", async (native) => {
  const downloadStarted = Promise.withResolvers();
  const pendingDownload = Promise.withResolvers();
  using host = setup({
    native,
    results: {
      "files.put": ({ bytes }) => {
        expect(bytes).toEqual(native ? "AQI=" : Uint8Array.of(1, 2).buffer);
        return { id: fileId, type: "application/octet-stream", size: 2 };
      },
      "assets.renew": () => {
        host.event("app.access", {
          entryUrl: nextEntry,
          fileUrlPrefix: nextPrefix,
          expiresAt: nextExpiresAt,
        });
      },
      "ui.downloadAttachment": () => {
        downloadStarted.resolve();
        return pendingDownload.promise;
      },
    },
  });
  const { sdk } = host;
  expect(sdk.files.accessExpiresAt).toBeUndefined();
  await sdk.init();
  expect(sdk.files.accessExpiresAt).toBe(initialExpiresAt);
  expect(host.handshake.targetOrigin).toBe(native ? "*" : origin);
  expect(() => sdk.files.url("../receipt")).toThrow("Invalid attachment ID");
  await expect(sdk.files.put(new Blob(), "")).rejects.toMatchObject({ code: "invalid_request" });
  const file = new Blob([Uint8Array.of(1, 2)]);
  expect(await sdk.files.put(file, "receipt.bin")).toEqual({
    id: fileId,
    url: filePrefix + fileId,
    type: "application/octet-stream",
    size: 2,
  });
  const errorsBeforeDownload = host.calls.filter(({ method }) => method === "app.error").length;
  // ui.downloadAttachment does not arm the 125s RPC timeout so late share-sheet dismissal succeeds.
  const downloadCall = sdk.ui.downloadAttachment({
    id: fileId,
    name: "镜头01.mp4",
    mimeType: "video/mp4",
  });
  await downloadStarted.promise;
  expect(host.timers.size).toBe(0);
  host.fireAllTimers();
  pendingDownload.resolve({ status: native ? "dismissed" : "started" });
  expect(await downloadCall).toEqual({ status: native ? "dismissed" : "started" });
  expect(host.calls.filter(({ method }) => method === "app.error")).toHaveLength(
    errorsBeforeDownload,
  );
  expect(host.calls.at(-1)).toMatchObject({
    method: "ui.downloadAttachment",
    params: { id: fileId, name: "镜头01.mp4", mimeType: "video/mp4" },
  });
  const renewals = [];
  sdk.on("fileaccesschange", () =>
    renewals.push({ url: sdk.files.url(fileId), expiresAt: sdk.files.accessExpiresAt }),
  );
  await sdk.assets.renew();
  expect(sdk.files.url(fileId)).toBe(nextPrefix + fileId);
  expect(sdk.files.accessExpiresAt).toBe(nextExpiresAt);
  expect(renewals).toEqual([{ url: nextPrefix + fileId, expiresAt: nextExpiresAt }]);
  expect(host.location.href).toBe(
    nextEntry + "?bottega=session" + (native ? "&transport=webview" : "") + "#tab",
  );
  if (native) {
    await sdk.ui.shareCsv("expenses.csv", "amount\n35");
    expect(host.calls.at(-1)).toMatchObject({
      method: "ui.shareCsv",
      params: { name: "expenses.csv", text: "amount\n35" },
    });
    // Native custom Apps without host-advertised Base chrome capabilities must not receive Base hooks.
    expect(sdk.ui.setHeader).toBeUndefined();
    expect(sdk.ui.setDock).toBeUndefined();
    expect(sdk.ui.setMenu).toBeUndefined();
    expect(sdk.ui.togglePin).toBeUndefined();
    expect(sdk.ui.openInNewWindow).toBeUndefined();
    expect(sdk.ui.closeCard).toBeUndefined();
    expect(sdk.ui.setHeaderHover).toBeUndefined();
  }
});

it.each([false, true])(
  "exposes Base chrome hooks only when advertised by the host (native: %s)",
  async (native) => {
    using host = setup({
      native,
      capabilities: {
        setHeader: true,
        setDock: true,
        setMenu: true,
        setSearch: true,
        togglePin: true,
        openInNewWindow: true,
        closeCard: true,
        headerHover: true,
        openProjectFile: true,
        searchProjectFiles: true,
      },
      results: {
        "ui.openProjectFile": () => ({ status: "opened" }),
        "ui.searchProjectFiles": () => ({
          entries: [{ path: ".agents/skills/demo/SKILL.md", parentPath: ".agents/skills/demo" }],
          truncated: false,
        }),
      },
    });
    const { sdk } = host;
    expect(sdk.ui.setHeader).toBeUndefined();
    expect(sdk.ui.setDock).toBeUndefined();
    expect(sdk.ui.setMenu).toBeUndefined();
    expect(sdk.ui.setSearch).toBeUndefined();
    expect(sdk.ui.togglePin).toBeUndefined();
    expect(sdk.ui.openInNewWindow).toBeUndefined();
    expect(sdk.ui.closeCard).toBeUndefined();
    expect(sdk.ui.setHeaderHover).toBeUndefined();
    expect(sdk.ui.openProjectFile).toBeUndefined();
    expect(sdk.ui.searchProjectFiles).toBeUndefined();
    const initial = await sdk.init();
    expect(initial).toEqual({
      route: "",
      canWrite: false,
      theme: "dark",
      locale: "en",
      browser: { view: "unsupported", observe: "unsupported", decorate: "unsupported" },
    });
    await sdk.ui.setHeader({ title: "Expenses", subtitle: "2 rows", narrow: true });
    expect(host.calls.at(-1)).toMatchObject({
      method: "ui.setHeader",
      params: { title: "Expenses", subtitle: "2 rows", narrow: true },
    });
    await sdk.ui.setDock({ mode: "actions", items: [{ id: "filter" }], canAdd: true });
    expect(host.calls.at(-1)).toMatchObject({
      method: "ui.setDock",
      params: { mode: "actions", items: [{ id: "filter" }], canAdd: true },
    });
    await sdk.ui.setMenu({
      mode: "table",
      tableName: "Expenses",
      description: "Daily spending",
      canSwitchTable: true,
      canWrite: true,
      writable: true,
    });
    expect(host.calls.at(-1)).toMatchObject({
      method: "ui.setMenu",
      params: {
        mode: "table",
        tableName: "Expenses",
        description: "Daily spending",
        canSwitchTable: true,
        canWrite: true,
        writable: true,
      },
    });
    await sdk.ui.setSearch({
      requestId: 1,
      tableName: "Expenses",
      query: "coffee",
      offset: 0,
      items: [{ id: "1", title: "Coffee" }],
      hasMore: false,
    });
    expect(host.calls.at(-1)).toMatchObject({
      method: "ui.setSearch",
      params: {
        requestId: 1,
        tableName: "Expenses",
        query: "coffee",
        offset: 0,
        items: [{ id: "1", title: "Coffee" }],
        hasMore: false,
      },
    });
    await sdk.ui.togglePin();
    expect(host.calls.at(-1)).toMatchObject({
      method: "ui.togglePin",
      params: {},
    });
    await sdk.ui.openInNewWindow();
    expect(host.calls.at(-1)).toMatchObject({
      method: "ui.openInNewWindow",
      params: {},
    });
    await sdk.ui.closeCard();
    expect(host.calls.at(-1)).toMatchObject({
      method: "ui.closeCard",
      params: {},
    });
    await sdk.ui.setHeaderHover(true);
    expect(host.calls.at(-1)).toMatchObject({
      method: "ui.setHeaderHover",
      params: { hovered: true },
    });
    expect(await sdk.ui.openProjectFile({ path: ".agents/skills/demo/SKILL.md" })).toEqual({
      status: "opened",
    });
    expect(host.calls.at(-1)).toMatchObject({
      method: "ui.openProjectFile",
      params: { path: ".agents/skills/demo/SKILL.md" },
    });
    expect(await sdk.ui.searchProjectFiles({ query: "skill", limit: 10 })).toEqual({
      entries: [{ path: ".agents/skills/demo/SKILL.md", parentPath: ".agents/skills/demo" }],
      truncated: false,
    });
    expect(host.calls.at(-1)).toMatchObject({
      method: "ui.searchProjectFiles",
      params: { query: "skill", limit: 10 },
    });
    let menuOpens = 0;
    let backCalls = 0;
    const pinUpdates = [];
    const dockActions = [];
    const menuActions = [];
    const searchCommands = [];
    const bottomInsets = [];
    const headerInsets = [];
    sdk.on("openmenu", () => {
      menuOpens += 1;
    });
    sdk.on("back", () => {
      backCalls += 1;
    });
    sdk.on("pinchange", (pin) => pinUpdates.push(pin));
    sdk.on("dockaction", (action) => dockActions.push(action));
    sdk.on("menuaction", (action) => menuActions.push(action));
    sdk.on("searchcommand", (command) => searchCommands.push(command));
    sdk.on("bottominsetchange", (inset) => bottomInsets.push(inset));
    sdk.on("headerinsetschange", (insets) => headerInsets.push(insets));
    host.event("openmenu", undefined);
    host.event("back", undefined);
    host.event("pinchange", { canToggle: true, pinned: true });
    host.event("dockaction", "add");
    host.event("menuaction", "column-stats");
    host.event("searchcommand", {
      kind: "query",
      requestId: 1,
      query: "latte",
      offset: 0,
      limit: 50,
    });
    host.event("bottominsetchange", 34);
    host.event("headerinsetschange", { left: 36, right: 68, height: 40 });
    await host.flushEvents();
    expect(menuOpens).toBe(1);
    expect(backCalls).toBe(1);
    expect(pinUpdates).toEqual([{ canToggle: true, pinned: true }]);
    expect(sdk.context.pin).toEqual({ canToggle: true, pinned: true });
    expect(dockActions).toEqual(["add"]);
    expect(menuActions).toEqual(["column-stats"]);
    expect(searchCommands).toEqual([
      { kind: "query", requestId: 1, query: "latte", offset: 0, limit: 50 },
    ]);
    expect(bottomInsets).toEqual([34]);
    expect(sdk.context.bottomInset).toBe(34);
    expect(headerInsets).toEqual([{ left: 36, right: 68, height: 40 }]);
    expect(sdk.context.headerInsets).toEqual({ left: 36, right: 68, height: 40 });

    // Dynamic capabilitieschange events grant and revoke project file hooks after init.
    const capabilityUpdates = [];
    sdk.on("capabilitieschange", (next) => capabilityUpdates.push(next));
    host.event("capabilitieschange", {
      setHeader: true,
      openProjectFile: false,
      searchProjectFiles: false,
    });
    await host.flushEvents();
    expect(sdk.ui.openProjectFile).toBeUndefined();
    expect(sdk.ui.searchProjectFiles).toBeUndefined();
    host.event("capabilitieschange", {
      setHeader: true,
      openProjectFile: true,
      searchProjectFiles: true,
    });
    await host.flushEvents();
    expect(typeof sdk.ui.openProjectFile).toBe("function");
    expect(typeof sdk.ui.searchProjectFiles).toBe("function");
    expect(capabilityUpdates).toHaveLength(2);
  },
);

it("exposes browser capabilities, observation subscriptions, state updates, and detail lifecycle", async () => {
  const state = {
    viewOpen: true,
    detailOpen: false,
    panelOpen: false,
    canGoBack: false,
    canGoForward: false,
    status: "active",
    capabilities: { view: "granted", observe: "granted", decorate: "unsupported" },
  };
  using host = setup({
    results: {
      "browser.open": () => state,
      "browser.getState": () => state,
      "browser.observe.start": () => state,
      "browser.observe.stop": () => ({}),
      "browser.openDetail": () => ({}),
      "browser.closeDetail": () => ({}),
      "browser.close": () => ({}),
    },
  });
  const { sdk } = host;
  const ctx = await sdk.init();
  expect(ctx.browser).toEqual({
    view: "unsupported",
    observe: "unsupported",
    decorate: "unsupported",
  });

  const permUpdates = [];
  sdk.on("browserpermissionschange", (next) => permUpdates.push(next));
  host.event("browser.permissions", state.capabilities);
  await host.flushEvents();
  expect(sdk.context.browser).toEqual(state.capabilities);
  expect(permUpdates).toEqual([state.capabilities]);

  expect(await sdk.browser.open()).toEqual(state);

  const states = [];
  const stopState = sdk.browser.onStateChange((next) => states.push(next));
  host.event("browser.state", { ...state, panelOpen: true, status: "paused" });
  await host.flushEvents();
  expect(states.at(-1)).toMatchObject({ panelOpen: true, status: "paused" });
  stopState();

  const observed = [];
  const stopObserve = sdk.browser.observe((event) => observed.push(event));
  await sdk.browser.openDetail("/alice/item/1");
  host.event("browser.observe", {
    kind: "enter",
    generation: 2,
    seq: 1,
    itemKey: "g2-c1",
    visibleHeight: 150,
    itemHeight: 200,
    viewportHeight: 800,
    bodyTruncated: false,
    structuralTruncated: false,
    snapshot: { tag: "article", path: "/alice/item/1" },
  });
  await host.flushEvents();
  expect(observed).toHaveLength(1);
  expect(observed[0]).toMatchObject({ kind: "enter", itemKey: "g2-c1" });
  stopObserve();

  await sdk.browser.closeDetail();
  await sdk.browser.close();
  expect(host.calls.map(({ method }) => method)).toContain("browser.observe.start");
  expect(host.calls.map(({ method }) => method)).toContain("browser.observe.stop");
  expect(host.calls.map(({ method }) => method)).toContain("browser.openDetail");
  expect(host.calls.map(({ method }) => method)).toContain("browser.closeDetail");
  expect(host.calls.map(({ method }) => method)).toContain("browser.close");
});

it("round-trips transaction, table visibility, metadata, and retention policy db primitives", async () => {
  const txResult = {
    committed: true,
    stoppedAtStep: null,
    results: [{ changes: 1, lastInsertRowid: 7 }],
    dataVersion: 4,
  };
  const metadataResult = {
    dataVersion: 4,
    timeZone: "Asia/Shanghai",
    sizeBytes: 16384,
    quotaBytes: 268435456,
    retentionPolicy: null,
  };
  const previewResult = {
    dataVersion: 4,
    dayKey: "2026-12-27",
    timeZone: "Asia/Shanghai",
    cutoffUtc: "2026-11-28T16:00:00.000Z",
    rowsToDelete: 3,
    eventRowsToDelete: 5,
    remainingRows: 12,
    effectiveKeepDays: 30,
    effectiveMaxRows: 1000,
  };
  const applyResult = {
    status: "applied",
    dataVersion: 5,
    dayKey: "2026-12-27",
    deletedRows: 3,
    deletedEventRows: 5,
    policy: {
      table: "items",
      timestampColumn: "seen_at",
      keepDays: 30,
      maxRows: 1000,
    },
  };
  using host = setup({
    results: {
      "db.transaction": () => txResult,
      "db.setTableVisibility": () => ({ table: "helper", hidden: true, dataVersion: 4 }),
      "db.getMetadata": () => metadataResult,
      "db.previewRetentionPolicy": () => previewResult,
      "db.applyRetentionPolicy": () => applyResult,
    },
  });
  const { sdk } = host;
  await sdk.init();
  expect(
    await sdk.db.transaction(
      [
        {
          sql: "INSERT INTO items(title) VALUES (?)",
          params: ["hello"],
          onZeroChanges: "stop",
        },
      ],
      { readOnly: false },
    ),
  ).toEqual(txResult);
  expect(await sdk.db.setTableVisibility("helper", true)).toEqual({
    table: "helper",
    hidden: true,
    dataVersion: 4,
  });
  await sdk.db.setTableVisibility({ table: "helper", hidden: false });
  expect(await sdk.db.getMetadata()).toEqual(metadataResult);
  const policy = {
    table: "items",
    timestampColumn: "seen_at",
    keepDays: 30,
    maxRows: 1000,
  };
  expect(await sdk.db.previewRetentionPolicy(policy)).toEqual(previewResult);
  await sdk.db.previewRetentionPolicy({ policy });
  expect(
    await sdk.db.applyRetentionPolicy({
      policy,
      expectedDataVersion: 4,
      expectedDayKey: "2026-12-27",
    }),
  ).toEqual(applyResult);
  expect(host.calls.map(({ method, params }) => [method, params])).toEqual([
    [
      "db.transaction",
      {
        steps: [
          {
            sql: "INSERT INTO items(title) VALUES (?)",
            params: ["hello"],
            onZeroChanges: "stop",
          },
        ],
        readOnly: false,
      },
    ],
    ["db.setTableVisibility", { table: "helper", hidden: true }],
    ["db.setTableVisibility", { table: "helper", hidden: false }],
    ["db.getMetadata", {}],
    ["db.previewRetentionPolicy", { policy }],
    ["db.previewRetentionPolicy", { policy }],
    [
      "db.applyRetentionPolicy",
      {
        policy,
        expectedDataVersion: 4,
        expectedDayKey: "2026-12-27",
      },
    ],
  ]);
});
const all = [{ directory: ".", effect: "include" }];
const limits = [
  {
    operation: "writeText",
    directory: "content/zh",
    direct: false,
    extensions: [".mdx"],
    maxBytes: 1048576,
  },
  {
    operation: "createBlob",
    directory: "public/images/websites",
    direct: true,
    extensions: [".png"],
    maxBytes: 6291456,
  },
];
it("applies the effective project directory and operation independently from Base write access", async () => {
  using host = setup({
    results: {
      "workspace.writeText": () => ({ status: "conflict" }),
      "workspace.list": () => ({ status: "ok", entries: [], nextCursor: null }),
    },
  });
  const { workspace } = host.sdk;
  await host.sdk.init();
  const updates = [];
  const off = host.sdk.on("workspacepermissionschange", (next) => updates.push(next));
  const path = "content/zh/course/one.mdx";
  const attempt = () => workspace.writeText({ path, expectedRevision: "before", text: "保存" });
  expect(await attempt()).toEqual({ status: "permission_denied" });
  host.event("workspacepermissionschange", { read: all, write: all, writeLimits: limits });
  await host.flushEvents();
  expect(await attempt()).toEqual({ status: "conflict" });
  expect(await workspace.list({ path: "." })).toMatchObject({ status: "ok" });
  expect(workspace.canWrite({ operation: "writeText", path: "settings.json" })).toBe(false);
  expect(
    workspace.canWrite({ operation: "createBlob", path: "public/images/websites/icon.png" }),
  ).toBe(true);
  expect(
    workspace.canWrite({ operation: "createBlob", path: "public/images/websites/nested/icon.png" }),
  ).toBe(false);
  host.event("workspacepermissionschange", {
    read: all,
    write: [...all, { effect: "exclude", directory: "public" }],
    writeLimits: limits,
  });
  await host.flushEvents();
  expect(
    workspace.canWrite({ operation: "createBlob", path: "public/images/websites/icon.png" }),
  ).toBe(false);
  expect(workspace.canWrite({ operation: "writeText", path })).toBe(true);
  host.event("workspacepermissionschange", { read: all, write: [], writeLimits: limits });
  await host.flushEvents();
  expect(await attempt()).toEqual({ status: "permission_denied" });
  expect(updates).toHaveLength(3);
  expect(updates.at(-1)).toEqual(host.sdk.context.workspace);
  off();
  expect(host.calls.map((c) => c.method)).toEqual(["workspace.writeText", "workspace.list"]);
});
it("moves 25 MiB in acknowledged 192 KiB chunks, never across the port as one Blob", async () => {
  const size = 25 * 1024 * 1024;
  const path = "sample.png";
  const mime = "image/png";
  const input = Buffer.alloc(size, 76);
  input[size - 1] = 11;
  let sent = 0;
  const chunk = (offset) => {
    const next = Math.min(size, offset + 192 * 1024);
    return {
      status: "ok",
      size,
      transferId: "download",
      offset: next,
      done: next === size,
      mime,
      data: input.subarray(offset, next).toString("base64"),
    };
  };
  using host = setup({
    results: {
      "workspace.readBlob": () => chunk(0),
      "workspace.readChunk": ({ offset }) => chunk(offset),
      "workspace.createBlob": () => ({ status: "ok", transferId: "upload", offset: 0 }),
      "workspace.writeChunk": ({ offset, data }) => {
        expect(offset).toBe(sent);
        expect(data.length).toBeLessThanOrEqual(256 * 1024);
        const part = Buffer.from(data, "base64");
        sent += part.length;
        expect(part.equals(input.subarray(offset, sent))).toBe(true);
        return { status: "ok", transferId: "upload", offset: sent };
      },
      "workspace.finishBlob": () => ({ status: "ok", size: sent, path }),
    },
  });
  await host.sdk.init();
  host.event("workspacepermissionschange", {
    read: all,
    write: all,
    writeLimits: [
      {
        operation: "createBlob",
        directory: ".",
        direct: false,
        extensions: [".png"],
        maxBytes: size,
      },
    ],
  });
  await host.flushEvents();
  const result = await host.sdk.workspace.readBlob({ path });
  expect(result.blob.type).toBe(mime);
  expect(await host.sdk.workspace.createBlob({ path, blob: result.blob })).toEqual({
    status: "ok",
    size,
    path,
  });
  expect(host.calls[134].params).toEqual({ size, path, mime });
});

it("waits outside the request timer and discards a queued App call after a model change", async () => {
  const started = Promise.withResolvers();
  const release = Promise.withResolvers();
  let sent = 0;
  using host = setup({
    aiConfigurations: { review: "first" },
    results: {
      "ai.call": () => {
        if (++sent === 2) started.resolve();
        return release.promise;
      },
    },
  });
  const { sdk } = host;
  await sdk.init();
  expect(sdk.ai.configuration("review")).toBe("first");
  const batch = [1, 2, 3].map((id) => sdk.ai.call("review", { id }));
  await started.promise;
  expect(sent).toBe(2);
  expect(
    host.calls.filter((c) => c.method === "ai.call").map((c) => c.params.configuration),
  ).toEqual(["first", "first"]);
  host.event("aiconfigurationchange", { review: "second" });
  await host.flushEvents();
  release.resolve({ result: { status: "selection_changed" } });
  expect(await Promise.all(batch)).toEqual([
    { result: { status: "selection_changed" } },
    { result: { status: "selection_changed" } },
    { status: "selection_changed" },
  ]);
  expect(sent).toBe(2);
  expect(sdk.ai.configuration("review")).toBe("second");
  expect(host.calls.some((c) => c.method === "app.error")).toBe(false);
});
it("resolves unavailable and stale AI selections without reporting an App fault", async () => {
  using host = setup({
    aiConfigurations: { off: null, review: "version" },
    results: { "ai.call": () => ({ status: "stale_grant" }) },
  });
  expect(await host.sdk.ai.call("off")).toEqual({ status: "agent_unavailable" });
  const result = await host.sdk.ai.call("review");
  expect(result).toEqual({ status: "stale_grant" });
  expect(result.result).toBeUndefined();
  expect(host.calls.map((c) => c.method)).toEqual(["ai.call"]);
});

it("does not turn a declined mobile task into an app error", async () => {
  using host = setup({
    native: true,
    results: {
      "agent.run": ({ prompt }) =>
        prompt === "cancel"
          ? { error: { code: "consent_cancelled", message: "The task was not sent." } }
          : prompt === "forbidden"
            ? { error: { code: "NOT_GRANTED", message: "Permission denied." } }
            : { threadId: "test" },
    },
  });
  await host.sdk.init();
  await expect(host.sdk.agent.run({ prompt: "cancel" })).rejects.toMatchObject({
    code: "consent_cancelled",
  });
  await host.sdk.agent.run({ prompt: "next" });
  expect(host.calls.some((c) => c.method === "app.error")).toBe(false);
  await expect(host.sdk.agent.run({ prompt: "forbidden" })).rejects.toMatchObject({
    code: "NOT_GRANTED",
  });
  await host.sdk.agent.run({ prompt: "next" });
  expect(host.calls.filter((c) => c.method === "app.error")).toHaveLength(1);
});
