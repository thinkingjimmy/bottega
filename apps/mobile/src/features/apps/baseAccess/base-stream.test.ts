/**
 * [INPUT]: An isolated Base host and native message port with a lost write reply.
 * [OUTPUT]: Verifies cursor recovery, reconnect before dispatch, identity checks and write reconciliation.
 * [POS]: Runs the mobile WebView bridge against an in-memory endpoint.
 * [PROTOCOL]: Update this header when making changes.
 */
import { expect, it, vi } from "vite-plus/test";
import { BASE_ACCESS_PROTOCOL } from "@t3tools/contracts/bottega";
import {
  generateBaseKeys,
  identifyBase,
  openBase,
  parseBaseEnvelope,
  sealBase,
  type BaseIdentity,
} from "@t3tools/shared/bottega/baseEnvelope";

it("keeps the endpoint after an expired cursor and reopens only for an undispatched call", async () => {
  const privateKeys = await generateBaseKeys();
  const identity = await identifyBase("library", privateKeys);
  const host = { identity, privateKeys };
  let commits = 0;
  async function reply(packet: string) {
    if (packet === "identity") return JSON.stringify(identity);
    const { peer, body } = JSON.parse(packet) as { peer: BaseIdentity; body: string };
    const now = vi.getRealSystemTime();
    const message = await openBase(host, peer, parseBaseEnvelope(body), {
      direction: "request",
      purposes: ["client"],
      now,
    });
    const command = message.data as { op: string; cursor?: string };
    if (command.op === "commit") {
      commits++;
      return undefined;
    }
    const value =
      command.op === "connect"
        ? { identity, routes: [], scopes: [], profile: "reader", protocol: BASE_ACCESS_PROTOCOL }
        : command.op === "view"
          ? "first page"
          : "committed";
    const outcome = command.cursor ? { ok: false, error: "cursor_invalid" } : { ok: true, value };
    return JSON.stringify(
      await sealBase(host, peer, "client", "response", message.requestId, outcome, now),
    );
  }
  const port = new EventTarget();
  const post = (data: unknown) => port.dispatchEvent(new MessageEvent("message", { data }));
  let result = Promise.withResolvers<unknown>();
  function postMessage(json: string) {
    const msg = JSON.parse(json);
    if (msg.op === "result") result.resolve(msg);
    if (msg.op === "rpc")
      void reply(msg.packet.packet).then(
        (packet) =>
          post({ op: "response", id: msg.id, packet: packet ? { version: 1, packet } : undefined }),
        result.reject,
      );
  }
  vi.stubGlobal("window", Object.assign(port, { ReactNativeWebView: { postMessage } }));
  try {
    await import("./base-stream.browser");
    const request = (command?: object, profile = "reader") => {
      result = Promise.withResolvers<unknown>();
      post({
        id: 1,
        host: identity.id,
        op: command ? "call" : "open",
        trusted: true,
        values: {},
        command,
        profile,
        fingerprint: identity.fingerprint,
      });
      return result.promise;
    };
    await request();
    await expect(request({ op: "view", cursor: "old" })).resolves.toMatchObject({
      error: "cursor_invalid",
    });
    await expect(request({ op: "view" })).resolves.toMatchObject({ value: "first page" });
    await expect(request({ op: "commit" })).resolves.toMatchObject({ error: "offline" });
    await expect(request({ op: "writeStatus" })).resolves.toMatchObject({ reopen: true });
    await request();
    await expect(request({ op: "writeStatus" })).resolves.toMatchObject({ value: "committed" });
    await expect(request({ op: "commit" }, "other")).resolves.toMatchObject({ error: "identity" });
    expect(commits).toBe(1);
  } finally {
    vi.unstubAllGlobals();
  }
});
