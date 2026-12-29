/**
 * [INPUT]: The trusted native message port and Web Crypto from the platform browser.
 * [OUTPUT]: Per-host encrypted packets and a reconnect signal only for undispatched calls.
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
  profile: string;
  fingerprint: string;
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
  const current = connections.get(host);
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
      if (!current) return send({ op: "result", id, reopen: true });
      if (current.profile !== req.profile || current.identity.fingerprint !== req.fingerprint)
        throw new BaseProblem({ code: "identity" });
      send({ op: "result", id, value: await current.call(req.command) });
    }
  } catch (error) {
    const code = isBaseProblem(error) ? error.code : "offline";
    if ((op === "open" || code === "offline") && connections.get(host) === current)
      connections.delete(host);
    send({ op: "result", id, error: code });
  }
}
window.addEventListener("message", (e) => {
  if (e.source === window || e.source === null) void receive(e.data);
});
send({ op: "ready" });
