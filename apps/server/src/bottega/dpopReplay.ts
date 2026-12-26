/**
 * [INPUT]: Validated paths and replay markers from the server secret store.
 * [OUTPUT]: A scoped writer that acknowledges publication before authentication succeeds.
 * [POS]: Isolates DPoP persistence from project volume stalls without blocking the server event loop.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as NodeWorkerThreads from "node:worker_threads";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as PlatformError from "effect/PlatformError";
import * as Semaphore from "effect/Semaphore";

import { rawAsset } from "../rawAsset.ts";

export const DPOP_REPLAY_MARKER_PREFIX = "dpop-proof-";
const source = rawAsset("bottega/dpopReplay.raw.cjs");

const failed = (reason: "AlreadyExists" | "Unknown") =>
  PlatformError.systemError({ _tag: reason, module: "FileSystem", method: "publishDpopMarker" });

export const makeDpopReplayWriter = Effect.gen(function* () {
  const slot = yield* Semaphore.make(1);
  let worker: NodeWorkerThreads.Worker | undefined;
  let pending: Deferred.Deferred<void, PlatformError.PlatformError> | undefined;
  let closed = false;

  const finish = (result: unknown) => {
    const current = pending;
    pending = undefined;
    worker?.unref();
    if (current) {
      Deferred.doneUnsafe(
        current,
        result === "created"
          ? Effect.void
          : Effect.fail(failed(result === "duplicate" ? "AlreadyExists" : "Unknown")),
      );
    }
  };
  const start = () => {
    const instance = new NodeWorkerThreads.Worker(source, { eval: true, execArgv: [], env: {} });
    instance.on("message", finish);
    const stopped = () => {
      if (worker !== instance) return;
      instance.off("message", finish);
      instance.unref();
      worker = undefined;
      finish("failed");
    };
    instance.once("error", stopped);
    instance.once("exit", stopped);
    instance.once("messageerror", () => {
      stopped();
      void instance.terminate();
    });
    return instance;
  };
  const send = (path: string, bytes: Uint8Array) => {
    if (closed) return Effect.fail(failed("Unknown"));
    const reply = Deferred.makeUnsafe<void, PlatformError.PlatformError>();
    pending = reply;
    try {
      worker ??= start();
      worker.ref();
      worker.postMessage({ path, bytes }, []);
    } catch {
      finish("failed");
    }
    return Deferred.await(reply);
  };
  yield* Effect.addFinalizer(() =>
    Effect.sync(() => {
      closed = true;
      finish("failed");
      void worker?.terminate();
    }),
  );

  return (path: string, bytes: Uint8Array) =>
    slot.withPermit(
      Effect.gen(function* () {
        // A canceled request may still own the worker. Drain its reply before sending another.
        if (pending) yield* Deferred.await(pending).pipe(Effect.ignore);
        return yield* send(path, bytes);
      }),
    );
});
