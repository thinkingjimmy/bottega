/**
 * [INPUT]: The trusted native message port and Web Crypto from the platform browser.
 * [OUTPUT]: Per-host signed and encrypted packets for the native connection.
 * [POS]: A local document separate from tables, App pages and untrusted web content.
 * [PROTOCOL]: Update this header when making changes.
 */
import { connectBase } from "@t3tools/client-runtime/bottega/base-client";
import {
  BaseProblem,
  isBaseProblem,
  type BaseEndpoint,
} from "@t3tools/client-runtime/bottega/base-access";
import type { BaseAccessPacket, BaseClientCommand } from "@t3tools/contracts/bottega";
const native = (window as Window & { ReactNativeWebView: { postMessage: (data: string) => void } })
  .ReactNativeWebView;
const send = (value: unknown) => {
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- React Native accepts a single string sent to this WebView's owner.
  native.postMessage(JSON.stringify(value));
};
const queues = new Map<
  number,
  { resolve: (result: BaseAccessPacket) => void; reject: () => void }
>();
const connections = new Map<string, BaseEndpoint>();
let seq = 0;
const rpc = (host: string, packet: BaseAccessPacket) =>
  new Promise<BaseAccessPacket>((resolve, reject) => {
    const id = ++seq;
    const timer = setTimeout(() => {
      queues.delete(id);
      reject(new BaseProblem({ code: "offline" }));
    }, 25000);
    queues.set(id, {
      resolve: (result) => {
        clearTimeout(timer);
        resolve(result);
      },
      reject: () => {
        clearTimeout(timer);
        reject(new BaseProblem({ code: "offline" }));
      },
    });
    send({ op: "rpc", id, host, packet });
  });
type NativeRequest = {
  id: number;
  host: string;
  op: string;
  packet?: BaseAccessPacket;
  trusted: boolean;
  code?: string;
  command: BaseClientCommand;
  values: Record<string, string>;
};
async function receive(req: NativeRequest) {
  const { id, host, op } = req;
  if (op === "response") {
    const pending = queues.get(id);
    queues.delete(id);
    if (req.packet) pending?.resolve(req.packet);
    else pending?.reject();
    return;
  }
  try {
    if (op === "open") {
      const values = req.values;
      const endpoint = await connectBase(
        host,
        req.trusted,
        (packet) => rpc(host, packet),
        {
          read: async (key) => values[key] ?? null,
          write: async (key, value) => {
            values[key] = value;
          },
        },
        req.code,
      );
      connections.set(host, endpoint);
      const { identity, scopes, routes, profile } = endpoint;
      send({ op: "result", id, value: { identity, scopes, routes, profile }, values });
    } else {
      const endpoint = connections.get(host);
      if (!endpoint) throw new BaseProblem({ code: "offline" });
      send({ op: "result", id, value: await endpoint.call(req.command) });
    }
  } catch (error) {
    connections.delete(host);
    send({ op: "result", id, error: isBaseProblem(error) ? error.code : "offline" });
  }
}
window.addEventListener("message", (e) => {
  if (e.source === window || e.source === null) void receive(e.data);
});
send({ op: "ready" });
