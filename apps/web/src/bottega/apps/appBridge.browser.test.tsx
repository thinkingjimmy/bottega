/**
 * [INPUT]: Sandboxed iframe documents and the real App bridge.
 * [OUTPUT]: Checks the source window and disconnects the previous document's MessagePort after a reload.
 * [POS]: Browser coverage for App iframe sessions.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId, ProjectId, type AppDetail } from "@t3tools/contracts";
import { AtomRegistry } from "effect/reactivity";
import { createPortal } from "react-dom";
import { expect, it, vi } from "vite-plus/test";
import { render } from "../../../test/render";
import { attachAppBridge } from "./appBridge";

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
