/**
 * [INPUT]: The daemon's loopback endpoint, token, and host callbacks.
 * [OUTPUT]: Authenticated bidirectional Harness requests with bounded lifetimes.
 * [POS]: The transport for Open Artifact's JSON-RPC protocol.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/global-timers -- WebSocket request lifetimes are bounded at the transport boundary.
import type { Daemon } from "./Daemon.ts";

type RequestHandler = (method: string, params: unknown, signal: AbortSignal) => Promise<object>;
type Pending = {
  readonly resolve: (result: unknown) => void;
  readonly reject: (error: Error) => void;
};

export async function connectHarness(daemon: Daemon, handle: RequestHandler) {
  const endpoint = new URL("/__harness", daemon.origin);
  endpoint.protocol = "ws:";
  const socket = new WebSocket(endpoint, "open-artifact-harness");
  const stopped = new AbortController();
  const pending = new Map<number, Pending>();
  let nextId = 0;
  let authenticated = false;

  const send = (message: object) => {
    if (socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ jsonrpc: "2.0", ...message }));
    }
  };
  const stop = () => {
    stopped.abort();
    for (const { reject } of pending.values()) reject(new Error("Artifact connection closed."));
  };
  socket.addEventListener("close", stop, { once: true });
  socket.addEventListener("error", stop, { once: true });
  socket.addEventListener("message", ({ data }) => {
    if (typeof data !== "string") return;
    let message: unknown;
    try {
      message = JSON.parse(data);
    } catch {
      return;
    }
    if (
      !message ||
      typeof message !== "object" ||
      !("jsonrpc" in message) ||
      message.jsonrpc !== "2.0" ||
      !("id" in message)
    )
      return;
    const { id } = message;
    if ("method" in message && typeof message.method === "string") {
      if (
        !authenticated ||
        stopped.signal.aborted ||
        (typeof id !== "number" && typeof id !== "string")
      )
        return;
      void handle(
        message.method,
        "params" in message ? message.params : undefined,
        stopped.signal,
      ).then(
        (result) => send({ id, result }),
        () =>
          send({
            id,
            error: { code: -32000, message: "Bottega could not handle the artifact request." },
          }),
      );
    } else if (typeof id === "number") {
      const caller = pending.get(id);
      if ("result" in message) caller?.resolve(message.result);
      else caller?.reject(new Error("Daemon rejected the artifact request."));
    }
  });

  const close = () => {
    stop();
    socket.close();
  };
  const call = (method: string, params: object, signal?: AbortSignal) =>
    new Promise<unknown>((resolve, reject) => {
      if (socket.readyState !== WebSocket.OPEN || stopped.signal.aborted) {
        reject(new Error("Artifact connection is not open."));
        return;
      }
      const id = ++nextId;
      const deadline = AbortSignal.any([AbortSignal.timeout(30_000), ...(signal ? [signal] : [])]);
      const finish = () => {
        pending.delete(id);
        deadline.removeEventListener("abort", abort);
      };
      const abort = () => {
        finish();
        reject(new Error("Artifact request ended before the daemon replied."));
      };
      if (deadline.aborted) return abort();
      deadline.addEventListener("abort", abort, { once: true });
      pending.set(id, {
        resolve: (value) => {
          finish();
          resolve(value);
        },
        reject: (error) => {
          finish();
          reject(error);
        },
      });
      send({ id, method, params });
    });

  try {
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("Artifact connection timed out.")), 5_000);
      const fail = () => {
        clearTimeout(timeout);
        reject(new Error("Artifact connection failed."));
      };
      stopped.signal.addEventListener("abort", fail, { once: true });
      socket.addEventListener(
        "open",
        () => {
          clearTimeout(timeout);
          stopped.signal.removeEventListener("abort", fail);
          resolve();
        },
        { once: true },
      );
    });
    await call("hello", {
      harness: "bottega",
      token: daemon.token,
      caps: { open: true, wake: { resume: true } },
    });
    authenticated = true;
    return {
      call,
      close,
      alive: () => socket.readyState === WebSocket.OPEN && !stopped.signal.aborted,
    };
  } catch (error) {
    close();
    throw error;
  }
}
