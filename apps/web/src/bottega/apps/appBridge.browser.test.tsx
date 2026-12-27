/**
 * [INPUT]: Sandboxed iframe documents and the real App bridge.
 * [OUTPUT]: Checks the source window and disconnects the previous document's MessagePort after a reload.
 * [POS]: Browser coverage for App iframe sessions.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { AppDataId, type AppDetail } from "@t3tools/contracts/bottega";
import { createAppBridge } from "@t3tools/client-runtime/bottega/app-bridge";
import * as Effect from "effect/Effect";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { createPortal } from "react-dom";
import { expect, it, vi } from "vite-plus/test";
import { render } from "../../../test/render";
import { downloadAppAttachmentInBrowser } from "./appAttachmentDownload.logic";
import { attachAppBridge } from "./appBridge";
import type { bridgeRpc } from "./appRpc";

function loadDocument(frame: HTMLIFrameElement, id: number) {
  const hostWindow = frame.ownerDocument.defaultView ?? window;
  const { resolve, promise } = Promise.withResolvers<{ local: MessagePort; host: MessagePort }>();
  let local: MessagePort | undefined;
  function receive(event: MessageEvent) {
    const [port] = event.ports;
    if (event.source !== frame.contentWindow || !port) return;
    if (event.data?.fixture === id) local = port;
    if (!local || event.data?.method !== "init" || event.data.id !== id) return;
    hostWindow.removeEventListener("message", receive);
    resolve({ local, host: port });
  }
  hostWindow.addEventListener("message", receive);
  frame.srcdoc = `<script>
    const channel = new MessageChannel();
    parent.postMessage({ fixture: ${id} }, "*", [channel.port1]);
    parent.postMessage({
      bottega: 1, type: "request", id: ${id}, method: "init", session: "test-session",
      params: { sdk: "1" }
    }, "*", [channel.port2]);
  </script>`;
  return {
    promise,
    [Symbol.dispose]: () => hostWindow.removeEventListener("message", receive),
  };
}

function nextResponse(port: MessagePort) {
  return new Promise<unknown>((resolve) => {
    port.addEventListener("message", (event) => resolve(event.data), { once: true });
    port.start();
  });
}

it("rejects a sibling iframe and revokes the old channel when the App document is replaced", async () => {
  await using screen = await render(
    <>
      <iframe title="App document" sandbox="allow-scripts" />
      <iframe title="Unrelated document" sandbox="allow-scripts" />
    </>,
  );
  const [frame, sibling] = screen.container.querySelectorAll("iframe");
  const registry = AtomRegistry.make();
  using _registry = { [Symbol.dispose]: () => registry.dispose() };
  const app: AppDetail = {
    projectId: ProjectId.make("expenses-project"),
    projectName: "Expenses",
    appId: "expenses",
    name: "Expenses",
    description: "Track expenses",
    icon: "wallet",
    pinned: false,
    builtIn: false,
    version: 1,
    snapshotId: "version-1",
    accessExpiresAt: 0,
    runtimeVersion: "1",
    entryUrl: "/app",
    fileUrlPrefix: "/files/",
    manifest: {
      id: "expenses",
      name: "Expenses",
      description: "Track expenses",
      version: 1,
      entry: "index.html",
      tables: [],
      sdk: "1",
    },
  };
  const access = {
    entryUrl: "https://host.example/app",
    fileUrlPrefix: "https://host.example/files/",
    expiresAt: 4_102_444_800_000,
  };
  const bridge = attachAppBridge({
    frame: frame!,
    session: "test-session",
    registry,
    environmentId: EnvironmentId.make("test"),
    app,
    context: () => ({
      route: "",
      routeRevision: 0,
      locale: "en",
      canWrite: true,
      theme: "light",
      surface: "page",
    }),
    access: () => access,
    renewAccess: async () => access,
    onReady: () => {},
    onTask: () => {},
  });
  using _bridge = { [Symbol.dispose]: () => bridge.close() };
  using unrelated = loadDocument(sibling!, 1);
  const unrelatedPorts = await unrelated.promise;
  using _unrelatedPorts = {
    [Symbol.dispose]: () => {
      unrelatedPorts.host.close();
      unrelatedPorts.local.close();
    },
  };
  using initial = loadDocument(frame!, 2);
  const initialPorts = await initial.promise;
  using _initialPort = { [Symbol.dispose]: () => initialPorts.local.close() };
  expect(await nextResponse(initialPorts.local)).toMatchObject({
    id: 2,
    result: { projectId: app.projectId },
  });
  expect(bridge.generation()).toBe(1);

  using close = vi.spyOn(MessagePort.prototype, "close");
  using replacement = loadDocument(frame!, 3);
  const { local: replacementPort } = await replacement.promise;
  using _replacementPort = { [Symbol.dispose]: () => replacementPort.close() };
  expect(await nextResponse(replacementPort)).toMatchObject({
    id: 3,
    result: { appId: app.appId },
  });
  expect(close.mock.contexts).toEqual([initialPorts.host]);

  const renewed = nextResponse(replacementPort);
  replacementPort.postMessage(
    { bottega: 1, type: "request", id: 4, method: "assets.renew", params: {} },
    [],
  );
  expect(await renewed).toMatchObject({ id: 4, result: {} });
});

it("completes the SDK handshake when the App iframe lives inside a pop-out child window", async () => {
  const hostFrame = document.createElement("iframe");
  document.body.append(hostFrame);
  using _hostCleanup = { [Symbol.dispose]: () => hostFrame.remove() };
  const childDocument = hostFrame.contentDocument!;
  await using _childScreen = await render(
    createPortal(<iframe title="App document" sandbox="allow-scripts" />, childDocument.body),
  );
  const appFrame = childDocument.querySelector("iframe")!;

  const registry = AtomRegistry.make();
  using _registry = { [Symbol.dispose]: () => registry.dispose() };
  const app: AppDetail = {
    projectId: ProjectId.make("expenses-project"),
    projectName: "Expenses",
    appId: "expenses",
    name: "Expenses",
    description: "Track expenses",
    icon: "wallet",
    pinned: false,
    builtIn: false,
    version: 1,
    snapshotId: "version-1",
    accessExpiresAt: 0,
    runtimeVersion: "1",
    entryUrl: "/app",
    fileUrlPrefix: "/files/",
    manifest: {
      id: "expenses",
      name: "Expenses",
      description: "Track expenses",
      version: 1,
      entry: "index.html",
      tables: [],
      sdk: "1",
    },
  };
  const access = {
    entryUrl: "https://host.example/app",
    fileUrlPrefix: "https://host.example/files/",
    expiresAt: 4_102_444_800_000,
  };
  const bridge = attachAppBridge({
    frame: appFrame,
    session: "test-session",
    registry,
    environmentId: EnvironmentId.make("test"),
    app,
    context: () => ({
      route: "",
      routeRevision: 0,
      locale: "en",
      canWrite: true,
      theme: "light",
      surface: "panel",
    }),
    access: () => access,
    renewAccess: async () => access,
    onReady: () => {},
    onTask: () => {},
  });
  using _bridge = { [Symbol.dispose]: () => bridge.close() };

  using loaded = loadDocument(appFrame, 10);
  const { local } = await loaded.promise;
  using _port = { [Symbol.dispose]: () => local.close() };
  expect(await nextResponse(local)).toMatchObject({
    id: 10,
    result: { appId: app.appId, projectId: app.projectId },
  });
  expect(bridge.generation()).toBe(1);
});

it("downloads attachments through a parent Blob fetch with single 401 renewal and without navigating the App frame", async () => {
  await using screen = await render(<iframe title="App document" sandbox="allow-scripts" />);
  const frame = screen.container.querySelector("iframe")!;
  const registry = AtomRegistry.make();
  using _registry = { [Symbol.dispose]: () => registry.dispose() };
  const app: AppDetail = {
    projectId: ProjectId.make("media-project"),
    projectName: "Media",
    appId: "bottega.base",
    name: "Base",
    description: "Tables",
    icon: "table-2",
    pinned: false,
    builtIn: true,
    version: 0,
    snapshotId: "v1",
    accessExpiresAt: 4_102_444_800_000,
    runtimeVersion: "1",
    entryUrl: "/app",
    fileUrlPrefix: "/files/",
    manifest: {
      id: "bottega.base",
      name: "Base",
      description: "Tables",
      version: 1,
      entry: "index.html",
      tables: [],
      sdk: "1",
    },
  };
  let currentAccess = {
    entryUrl: `${window.location.origin}/app`,
    fileUrlPrefix: `${window.location.origin}/files/~grant1.sig/`,
    expiresAt: 4_102_444_800_000,
  };
  const renewedAccess = {
    entryUrl: `${window.location.origin}/app`,
    fileUrlPrefix: `${window.location.origin}/files/~grant2.sig/`,
    expiresAt: 4_102_448_400_000,
  };
  const fileId = `${"b".repeat(64)}.mp4`;
  const responses: Response[] = [];
  const fetchMock = vi.fn<typeof fetch>(async () => responses.shift()!);
  const renewAccess = vi.fn(async () => {
    currentAccess = renewedAccess;
    return renewedAccess;
  });
  const bridge = attachAppBridge({
    frame,
    session: "test-session",
    registry,
    environmentId: EnvironmentId.make("test"),
    app,
    context: () => ({
      route: "",
      routeRevision: 0,
      locale: "en",
      canWrite: false,
      theme: "light",
      surface: "page",
    }),
    access: () => currentAccess,
    renewAccess,
    onReady: () => {},
    onTask: () => {},
    onDownloadAttachment: ({ id, url, name }) =>
      downloadAppAttachmentInBrowser({
        id,
        url,
        name,
        document: frame.ownerDocument,
        fetch: fetchMock,
      }),
  });
  using _bridge = { [Symbol.dispose]: () => bridge.close() };

  let frameLoadsAfterInit = 0;
  using initial = loadDocument(frame, 20);
  const { local } = await initial.promise;
  using _port = { [Symbol.dispose]: () => local.close() };
  expect(await nextResponse(local)).toMatchObject({
    id: 20,
    result: { expiresAt: currentAccess.expiresAt },
  });
  frame.addEventListener("load", () => {
    frameLoadsAfterInit += 1;
  });

  // 404 returns not_found without renewing or navigating the App iframe.
  responses.push(new Response("Not Found", { status: 404 }));
  const notFound = nextResponse(local);
  local.postMessage(
    {
      bottega: 1,
      type: "request",
      id: 21,
      method: "ui.downloadAttachment",
      params: { id: fileId, name: "missing.mp4", mimeType: "video/mp4" },
    },
    [],
  );
  expect(await notFound).toMatchObject({ id: 21, result: { status: "not_found" } });
  expect(renewAccess).not.toHaveBeenCalled();
  expect(frameLoadsAfterInit).toBe(0);

  // GET 401 renews once and retries with the refreshed grant URL, downloading via Blob anchor.
  fetchMock.mockClear();
  responses.push(
    new Response("Unauthorized", { status: 401 }),
    new Response(Uint8Array.of(9, 8, 7), {
      status: 200,
      headers: {
        "content-type": "application/octet-stream",
        "content-disposition": `attachment; filename="clip.mp4"; filename*=UTF-8''${encodeURIComponent("镜头01.mp4")}`,
      },
    }),
  );
  const started = nextResponse(local);
  local.postMessage(
    {
      bottega: 1,
      type: "request",
      id: 22,
      method: "ui.downloadAttachment",
      params: { id: fileId, name: "镜头01.mp4", mimeType: "video/mp4" },
    },
    [],
  );
  expect(await started).toMatchObject({ id: 22, result: { status: "started" } });
  expect(renewAccess).toHaveBeenCalledTimes(1);
  expect(fetchMock.mock.calls.map(([input]) => String(input))).toEqual([
    `${window.location.origin}/files/~grant1.sig/${fileId}?download=1&name=${encodeURIComponent("镜头01.mp4")}`,
    `${window.location.origin}/files/~grant2.sig/${fileId}?download=1&name=${encodeURIComponent("镜头01.mp4")}`,
  ]);
  expect(frameLoadsAfterInit).toBe(0);
});

it("degrades browser methods to UNSUPPORTED without a host controller and enforces detailPaths scope", async () => {
  await using screen = await render(<iframe title="App document" sandbox="allow-scripts" />);
  const frame = screen.container.querySelector("iframe")!;
  const registry = AtomRegistry.make();
  using _registry = { [Symbol.dispose]: () => registry.dispose() };

  const browserApp: AppDetail = {
    projectId: ProjectId.make("reader-project"),
    projectName: "Personal",
    appId: "reader",
    name: "Reader",
    description: "Read feed",
    icon: "globe",
    pinned: false,
    builtIn: false,
    version: 1,
    snapshotId: "0001-a",
    accessExpiresAt: 4_102_444_800_000,
    runtimeVersion: "1",
    entryUrl: "/app",
    fileUrlPrefix: "/files/",
    manifest: {
      id: "reader",
      name: "Reader",
      description: "Read feed",
      version: 1,
      entry: "index.html",
      tables: [],
      sdk: "1",
      browser: {
        origin: "https://reader.example",
        startPath: "/feed",
        detailPaths: ["/{handle}/item/{digits}"],
      },
    },
  };
  const access = {
    entryUrl: "https://host.example/app",
    fileUrlPrefix: "https://host.example/files/",
    expiresAt: 4_102_444_800_000,
  };

  // Non-desktop / no browser controller -> init reports unsupported and browser.open rejects UNSUPPORTED.
  const unsupportedBridge = attachAppBridge({
    frame,
    session: "test-session",
    registry,
    environmentId: EnvironmentId.make("test"),
    app: browserApp,
    context: () => ({
      route: "",
      routeRevision: 0,
      locale: "en",
      canWrite: true,
      theme: "light",
      surface: "page",
    }),
    access: () => access,
    renewAccess: async () => access,
    onReady: () => {},
    onTask: () => {},
  });
  using _unsupported = { [Symbol.dispose]: () => unsupportedBridge.close() };
  using doc1 = loadDocument(frame, 30);
  const { local: local1 } = await doc1.promise;
  using _local1 = { [Symbol.dispose]: () => local1.close() };
  expect(await nextResponse(local1)).toMatchObject({
    id: 30,
    result: {
      browser: { view: "unsupported", observe: "unsupported", decorate: "unsupported" },
    },
  });
  const openRes = nextResponse(local1);
  local1.postMessage(
    { bottega: 1, type: "request", id: 31, method: "browser.open", params: {} },
    [],
  );
  expect(await openRes).toMatchObject({ id: 31, error: { code: "UNSUPPORTED" } });
  unsupportedBridge.close();

  // With browser controller -> rejects out-of-scope detail path before invoking host openDetail.
  const openDetail = vi.fn(async () => {});
  const grantedBridge = attachAppBridge({
    frame,
    session: "test-session",
    registry,
    environmentId: EnvironmentId.make("test"),
    app: browserApp,
    context: () => ({
      route: "",
      routeRevision: 0,
      locale: "en",
      canWrite: true,
      theme: "light",
      surface: "page",
    }),
    access: () => access,
    renewAccess: async () => access,
    onReady: () => {},
    onTask: () => {},
    browser: {
      capabilities: () => ({ view: "granted", observe: "granted", decorate: "unsupported" }),
      getState: () => ({
        viewOpen: true,
        detailOpen: false,
        panelOpen: false,
        canGoBack: false,
        canGoForward: false,
        status: "active",
        capabilities: { view: "granted", observe: "granted", decorate: "unsupported" },
      }),
      open: async () => ({
        viewOpen: true,
        detailOpen: false,
        panelOpen: false,
        canGoBack: false,
        canGoForward: false,
        status: "active",
        capabilities: { view: "granted", observe: "granted", decorate: "unsupported" },
      }),
      setObserveSubscribed: async () => ({
        viewOpen: true,
        detailOpen: false,
        panelOpen: false,
        canGoBack: false,
        canGoForward: false,
        status: "active",
        capabilities: { view: "granted", observe: "granted", decorate: "unsupported" },
      }),
      openDetail,
      closeDetail: async () => {},
      close: async () => {},
    },
  });
  using _granted = { [Symbol.dispose]: () => grantedBridge.close() };
  using doc2 = loadDocument(frame, 40);
  const { local: local2 } = await doc2.promise;
  using _local2 = { [Symbol.dispose]: () => local2.close() };
  expect(await nextResponse(local2)).toMatchObject({
    id: 40,
    result: {
      browser: { view: "granted", observe: "granted", decorate: "unsupported" },
    },
  });
  const badDetail = nextResponse(local2);
  local2.postMessage(
    {
      bottega: 1,
      type: "request",
      id: 41,
      method: "browser.openDetail",
      params: { path: "/messages/99" },
    },
    [],
  );
  expect(await badDetail).toMatchObject({ id: 41, error: { code: "OUT_OF_SCOPE" } });
  expect(openDetail).not.toHaveBeenCalled();

  const okDetail = nextResponse(local2);
  local2.postMessage(
    {
      bottega: 1,
      type: "request",
      id: 42,
      method: "browser.openDetail",
      params: { path: "/alice/item/42" },
    },
    [],
  );
  expect(await okDetail).toMatchObject({ id: 42, result: {} });
  expect(openDetail).toHaveBeenCalledWith("/alice/item/42");
});

it("routes db calls to host-bound appData target, blocks target spoofing, and invalidates after deletion", async () => {
  const registry = AtomRegistry.make();
  using _registry = { [Symbol.dispose]: () => registry.dispose() };

  const targetEnvId = EnvironmentId.make("app-data-env");
  const targetDataId = AppDataId.make("data-isolated-1");
  const recorded: Array<{ method: string; envId: string; input: unknown }> = [];

  const changeAtom = Atom.make<
    AsyncResult.AsyncResult<{
      tables: ReadonlyArray<string>;
      schemaChanged: boolean;
      deleted?: boolean;
    }>
  >(AsyncResult.initial());

  // Use AtomCommand shape ({ label, run }) expected by runAppCommand.
  const makeRpcCmd = (method: string, response: unknown) => ({
    label: method,
    run: (_reg: unknown, arg: { environmentId: EnvironmentId; input: unknown }) =>
      Effect.sync(() => {
        recorded.push({ method, envId: arg.environmentId, input: arg.input });
        return response;
      }),
    permissionAtom: () => Atom.make(true),
  });

  const mockRpc = {
    appDataQuery: makeRpcCmd("appDataQuery", { rows: [{ id: 1 }], hasMore: false }),
    appDataExec: makeRpcCmd("appDataExec", { changes: 1, lastInsertRowid: 1 }),
    appDataTransaction: makeRpcCmd("appDataTransaction", {
      results: [{ rows: [], changes: 1, lastInsertRowid: 1 }],
      stoppedAt: null,
      dataVersion: 2,
    }),
    appDataTables: makeRpcCmd("appDataTables", [
      { name: "main_items", description: "Main", hidden: false },
    ]),
    appDataSetTableVisibility: makeRpcCmd("appDataSetTableVisibility", {
      table: "helper_state",
      hidden: true,
      dataVersion: 3,
    }),
    appDataGetMetadata: makeRpcCmd("appDataGetMetadata", {
      dataVersion: 3,
      timeZone: "UTC",
      hiddenTables: ["helper_state"],
      retentionPolicy: null,
      sizeBytes: 4096,
      quotaBytes: 268435456,
    }),
    appDataPreviewRetentionPolicy: makeRpcCmd("appDataPreviewRetentionPolicy", {
      rowsToDelete: 0,
      eventRowsToDelete: 0,
      dataVersion: 3,
      dayKey: "2026-12-27",
      cutoffUtc: "2026-11-28T00:00:00.000Z",
    }),
    appDataApplyRetentionPolicy: makeRpcCmd("appDataApplyRetentionPolicy", {
      status: "applied",
      rowsDeleted: 0,
      eventRowsDeleted: 0,
      dataVersion: 4,
      dayKey: "2026-12-27",
      cutoffUtc: "2026-11-28T00:00:00.000Z",
    }),
    appDataChanges: () => changeAtom,
    // Project RPCs must never be called when bound to appData target.
    query: makeRpcCmd("projectQuery", { rows: [], hasMore: false }),
    exec: makeRpcCmd("projectExec", { changes: 0 }),
  } as unknown as typeof bridgeRpc;

  const sent: Array<unknown> = [];
  const bridge = createAppBridge({
    rpc: mockRpc,
    messages: {
      invalidRequest: "Invalid request",
      forbidden: "Forbidden",
      unavailable: "Unavailable",
    },
    taskStatus: () => Atom.make(undefined),
    registry,
    environmentId: EnvironmentId.make("host-env"),
    app: {
      projectId: ProjectId.make("host-project"),
      projectName: "Host",
      appId: "isolated-app",
      name: "Isolated App",
      description: "Uses appData",
      icon: "database",
      pinned: false,
      builtIn: false,
      version: 1,
      snapshotId: "v1",
      accessExpiresAt: 4_102_444_800_000,
      runtimeVersion: "1",
      entryUrl: "/app",
      fileUrlPrefix: "/files/",
      manifest: {
        id: "isolated-app",
        name: "Isolated App",
        description: "Uses appData",
        version: 1,
        entry: "index.html",
        tables: [],
        sdk: "1",
      },
    },
    dbTarget: {
      kind: "appData",
      environmentId: targetEnvId,
      dataId: targetDataId,
    },
    context: () => ({
      route: "",
      routeRevision: 0,
      locale: "en",
      canWrite: true,
      theme: "light",
      surface: "page",
    }),
    access: () => ({
      entryUrl: "https://host.example/app",
      fileUrlPrefix: "https://host.example/files/",
      expiresAt: 4_102_444_800_000,
    }),
    renewAccess: async () => undefined,
    onReady: () => {},
    onTask: () => {},
  });
  using _bridge = { [Symbol.dispose]: () => bridge.close() };

  const receive = bridge.connect(
    { bottega: 1, type: "request", id: 1, method: "init", params: { sdk: "1" } },
    {
      send: (message) => sent.push(message),
      close: () => {},
    },
  )!;

  const sendReq = async (id: number, method: string, params: unknown) => {
    const before = sent.length;
    receive({ bottega: 1, type: "request", id, method, params });
    await vi.waitFor(() => {
      expect(sent.length).toBeGreaterThan(before);
    });
    return sent.at(-1);
  };

  // Spoofing dataId/projectId in client params must be ignored in favor of host-bound dbTarget.
  expect(
    await sendReq(2, "db.query", {
      sql: "SELECT 1",
      dataId: "spoofed-data",
      projectId: "spoofed-project",
    }),
  ).toMatchObject({ id: 2, result: { rows: [{ id: 1 }] } });

  expect(
    await sendReq(3, "db.transaction", {
      steps: [{ sql: "INSERT INTO main_items VALUES (1)", onZeroChanges: "stop" }],
    }),
  ).toMatchObject({ id: 3, result: { stoppedAt: null, dataVersion: 2 } });

  expect(
    await sendReq(4, "db.setTableVisibility", { table: "helper_state", hidden: true }),
  ).toMatchObject({ id: 4, result: { table: "helper_state", hidden: true } });

  expect(await sendReq(5, "db.getMetadata", {})).toMatchObject({
    id: 5,
    result: { dataVersion: 3, timeZone: "UTC" },
  });

  const policy = {
    table: "main_items",
    keyColumn: "id",
    timeColumn: "seen_at",
    timeZone: "UTC",
    keepDays: 30,
    maxRows: 1000,
  };

  expect(
    await sendReq(6, "db.previewRetentionPolicy", {
      policy,
    }),
  ).toMatchObject({ id: 6, result: { dataVersion: 3, dayKey: "2026-12-27" } });

  expect(
    await sendReq(7, "db.applyRetentionPolicy", {
      policy,
      expectedDataVersion: 3,
      expectedDayKey: "2026-12-27",
    }),
  ).toMatchObject({ id: 7, result: { status: "applied", dataVersion: 4 } });

  // Verify every call went to targetEnvId + host-bound targetDataId, never project RPCs or spoofed IDs.
  expect(recorded.every((r) => r.envId === targetEnvId)).toBe(true);
  expect(recorded.map((r) => r.method)).toEqual([
    "appDataQuery",
    "appDataTransaction",
    "appDataSetTableVisibility",
    "appDataGetMetadata",
    "appDataPreviewRetentionPolicy",
    "appDataApplyRetentionPolicy",
  ]);
  expect(recorded[0]!.input).toMatchObject({ dataId: targetDataId, sql: "SELECT 1" });
  expect(recorded[0]!.input).not.toHaveProperty("projectId");

  // Subscribe, then emit deleted: true -> subsequent db calls must immediately fail with data_deleted.
  expect(
    await sendReq(8, "db.subscribe", { subscriptionId: 1, tables: ["main_items"] }),
  ).toMatchObject({ id: 8, result: {} });
  registry.set(changeAtom, AsyncResult.success({ tables: [], schemaChanged: true, deleted: true }));
  expect(await sendReq(9, "db.query", { sql: "SELECT 1" })).toMatchObject({
    id: 9,
    error: { code: "data_deleted" },
  });
});
