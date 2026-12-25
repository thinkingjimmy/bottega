/**
 * [INPUT]: createMacPidSocketChecker and a real loopback TCP socket pair on macOS.
 * [OUTPUT]: Kernel-backed verification that macOS libproc matches own-process loopback sockets and rejects mismatched UIDs, ports, or addresses.
 * [POS]: Verifies the in-process macOS replacement for per-connection `/usr/sbin/lsof` spawns in LoopbackTunnel.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as NodeNet from "node:net";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";

import { createMacPidSocketChecker } from "./macSocketOwner.ts";

it.live("verifies own-process loopback TCP sockets in-process via macOS libproc", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const platform = yield* HostProcess.Platform;
      if (platform !== "darwin") return;
      const pair = yield* Effect.acquireRelease(
        Effect.promise(
          () =>
            new Promise<{
              readonly server: NodeNet.Server;
              readonly accepted: NodeNet.Socket;
              readonly client: NodeNet.Socket;
            }>((resolve, reject) => {
              const server = NodeNet.createServer((accepted) => {
                resolve({ server, accepted, client });
              });
              server.once("error", reject);
              let client!: NodeNet.Socket;
              server.listen(0, "127.0.0.1", () => {
                const port = (server.address() as NodeNet.AddressInfo).port;
                client = NodeNet.connect(port, "127.0.0.1");
                client.once("error", reject);
              });
            }),
        ),
        ({ server, accepted, client }) =>
          Effect.promise(
            () =>
              new Promise<void>((resolve) => {
                client.destroy();
                accepted.destroy();
                server.close(() => resolve());
              }),
          ),
      );

      const check = createMacPidSocketChecker();
      const uid = yield* HostProcess.UserId;
      expect(uid).toBeDefined();
      const peerEnd = {
        address: pair.accepted.remoteAddress!.replace(/^::ffff:/i, ""),
        port: pair.accepted.remotePort!,
      };
      const listenerEnd = {
        address: pair.accepted.localAddress!.replace(/^::ffff:/i, ""),
        port: pair.accepted.localPort!,
      };

      expect(
        yield* Effect.promise(() =>
          check({
            peer: peerEnd,
            listener: listenerEnd,
            expectedUid: uid!,
            candidatePids: [process.pid],
          }),
        ),
      ).toBe(true);

      // Mismatched UID must be rejected.
      expect(
        yield* Effect.promise(() =>
          check({
            peer: peerEnd,
            listener: listenerEnd,
            expectedUid: uid! + 1,
            candidatePids: [process.pid],
          }),
        ),
      ).toBe(false);

      // Mismatched port must be rejected.
      expect(
        yield* Effect.promise(() =>
          check({
            peer: { ...peerEnd, port: peerEnd.port === 65535 ? 1 : peerEnd.port + 1 },
            listener: listenerEnd,
            expectedUid: uid!,
            candidatePids: [process.pid],
          }),
        ),
      ).toBe(false);

      // Mismatched address must be rejected.
      expect(
        yield* Effect.promise(() =>
          check({
            peer: { ...peerEnd, address: "127.0.0.2" },
            listener: listenerEnd,
            expectedUid: uid!,
            candidatePids: [process.pid],
          }),
        ),
      ).toBe(false);

      // A process not holding the client socket (e.g. PID 1) must be rejected.
      expect(
        yield* Effect.promise(() =>
          check({
            peer: peerEnd,
            listener: listenerEnd,
            expectedUid: uid!,
            candidatePids: [1],
          }),
        ),
      ).toBe(false);
    }),
  ),
);
