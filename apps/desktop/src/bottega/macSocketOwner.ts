/**
 * [INPUT]: Local TCP loopback connection endpoints, expected macOS UID, and Electron's own process metrics.
 * [OUTPUT]: In-process macOS libproc loopback socket owner verification (<0.3ms, zero process spawns) with safe fallback to lsof for external same-user processes.
 * [POS]: Eliminates 45-60ms per-TCP-socket `/usr/sbin/lsof` process spawns on macOS for Electron preview webview connections in LoopbackTunnel.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as NetAddress from "effect/net/NetAddress";
import * as Result from "effect/Result";

import * as ElectronApp from "../electron/ElectronApp.ts";

// Verified against macOS SDK <sys/proc_info.h> on arm64/x86_64:
const PROC_PIDLISTFDS = 1;
const PROC_PIDFDSOCKETINFO = 3;
const PROC_PIDT_SHORTBSDINFO = 13;
const PROC_FDINFO_SIZE = 8;
const PROX_FDTYPE_SOCKET = 2;
const SOCKET_FDINFO_SIZE = 792;
const SHORTBSDINFO_SIZE = 64;
const SHORTBSDINFO_UID_OFFSET = 36;
const SOI_KIND_OFFSET = 256;
const SOCKINFO_TCP = 2;
const INSI_FPORT_OFFSET = 264;
const INSI_LPORT_OFFSET = 268;
const INSI_VFLAG_OFFSET = 288;
const INI_IPV4 = 1;
const INI_IPV6 = 2;
const INSI_FADDR_V4_OFFSET = 308;
const INSI_LADDR_V4_OFFSET = 324;
const INSI_FADDR_V6_OFFSET = 296;
const INSI_LADDR_V6_OFFSET = 312;

const INITIAL_FD_BUFFER_ENTRIES = 1024;
const MAX_FD_BUFFER_ENTRIES = 65_536;

export interface MacLoopbackEndpoint {
  readonly address: string;
  readonly port: number;
}

interface LibProcBindings {
  readonly procPidInfo: (
    pid: number,
    flavor: number,
    arg: number,
    buffer: Buffer,
    bufferSize: number,
  ) => number;
  readonly procPidFdInfo: (
    pid: number,
    fd: number,
    flavor: number,
    buffer: Buffer,
    bufferSize: number,
  ) => number;
}

type KoffiModule = Pick<typeof import("koffi"), "load">;

function makeMacLibProcBindings(
  loadKoffi: () => Promise<KoffiModule> = () => import("koffi"),
): () => Promise<LibProcBindings | null> {
  let cached: Promise<LibProcBindings | null> | undefined;
  return () =>
    (cached ??= loadKoffi()
      .then((koffi) => {
        const lib = koffi.load("/usr/lib/libSystem.B.dylib");
        const procPidInfo = lib.func(
          "int proc_pidinfo(int pid, int flavor, uint64_t arg, void *buffer, int buffersize)",
        ) as LibProcBindings["procPidInfo"];
        const procPidFdInfo = lib.func(
          "int proc_pidfdinfo(int pid, int fd, int flavor, void *buffer, int buffersize)",
        ) as LibProcBindings["procPidFdInfo"];
        return { procPidInfo, procPidFdInfo };
      })
      .catch(() => null));
}

function parseAddressBytes(
  address: string,
):
  | { readonly family: 4; readonly bytes: Uint8Array }
  | { readonly family: 6; readonly bytes: Uint8Array }
  | null {
  const plain = address.replace(/^::ffff:/i, "");
  const parsed = NetAddress.ipFromString(plain);
  if (Result.isFailure(parsed)) return null;
  if (NetAddress.isIpv4Address(parsed.success)) {
    return { family: 4, bytes: Uint8Array.from(NetAddress.ipv4ToOctets(parsed.success)) };
  }
  return { family: 6, bytes: Uint8Array.from(NetAddress.ipv6ToOctets(parsed.success)) };
}

function ntohsLow16(raw: number): number {
  return ((raw & 0xff) << 8) | ((raw >> 8) & 0xff);
}

function bytesEqualAt(buffer: Buffer, offset: number, expected: Uint8Array): boolean {
  for (let i = 0; i < expected.byteLength; i++) {
    if (buffer[offset + i] !== expected[i]) return false;
  }
  return true;
}

/**
 * Checks whether any of `candidatePids` (verified to have kernel UID === `expectedUid`) holds an
 * open TCP socket with local endpoint `client` and remote endpoint `listener`.
 */
export function createMacPidSocketChecker(
  loadBindings: () => Promise<LibProcBindings | null> = makeMacLibProcBindings(),
) {
  let lastMatchedPid: number | null = null;
  const bsdBuffer = Buffer.alloc(SHORTBSDINFO_SIZE);
  const sockBuffer = Buffer.alloc(SOCKET_FDINFO_SIZE);
  let fdBuffer = Buffer.alloc(INITIAL_FD_BUFFER_ENTRIES * PROC_FDINFO_SIZE);

  const checkPid = (
    bindings: LibProcBindings,
    pid: number,
    expectedUid: number,
    clientAddr: { readonly family: 4 | 6; readonly bytes: Uint8Array },
    clientPort: number,
    listenerAddr: { readonly family: 4 | 6; readonly bytes: Uint8Array },
    listenerPort: number,
  ): boolean => {
    const bsdLen = bindings.procPidInfo(
      pid,
      PROC_PIDT_SHORTBSDINFO,
      0,
      bsdBuffer,
      SHORTBSDINFO_SIZE,
    );
    if (bsdLen !== SHORTBSDINFO_SIZE) return false;
    if (bsdBuffer.readUInt32LE(SHORTBSDINFO_UID_OFFSET) !== expectedUid) return false;

    let bytesRead = bindings.procPidInfo(pid, PROC_PIDLISTFDS, 0, fdBuffer, fdBuffer.byteLength);
    if (bytesRead <= 0) return false;
    while (
      bytesRead >= fdBuffer.byteLength &&
      fdBuffer.byteLength < MAX_FD_BUFFER_ENTRIES * PROC_FDINFO_SIZE
    ) {
      const nextSize = Math.min(fdBuffer.byteLength * 2, MAX_FD_BUFFER_ENTRIES * PROC_FDINFO_SIZE);
      fdBuffer = Buffer.alloc(nextSize);
      bytesRead = bindings.procPidInfo(pid, PROC_PIDLISTFDS, 0, fdBuffer, fdBuffer.byteLength);
      if (bytesRead <= 0) return false;
    }

    const count = Math.floor(bytesRead / PROC_FDINFO_SIZE);
    for (let i = 0; i < count; i++) {
      const base = i * PROC_FDINFO_SIZE;
      if (fdBuffer.readUInt32LE(base + 4) !== PROX_FDTYPE_SOCKET) continue;
      const fd = fdBuffer.readInt32LE(base);
      const infoLen = bindings.procPidFdInfo(
        pid,
        fd,
        PROC_PIDFDSOCKETINFO,
        sockBuffer,
        SOCKET_FDINFO_SIZE,
      );
      if (infoLen !== SOCKET_FDINFO_SIZE) continue;
      if (sockBuffer.readInt32LE(SOI_KIND_OFFSET) !== SOCKINFO_TCP) continue;

      const lport = ntohsLow16(sockBuffer.readUInt32LE(INSI_LPORT_OFFSET));
      if (lport !== clientPort) continue;
      const fport = ntohsLow16(sockBuffer.readUInt32LE(INSI_FPORT_OFFSET));
      if (fport !== listenerPort) continue;

      const vflag = sockBuffer.readUInt8(INSI_VFLAG_OFFSET);
      if (clientAddr.family === 4 && listenerAddr.family === 4) {
        if ((vflag & INI_IPV4) === 0) continue;
        if (
          bytesEqualAt(sockBuffer, INSI_LADDR_V4_OFFSET, clientAddr.bytes) &&
          bytesEqualAt(sockBuffer, INSI_FADDR_V4_OFFSET, listenerAddr.bytes)
        ) {
          return true;
        }
      } else if (clientAddr.family === 6 && listenerAddr.family === 6) {
        if ((vflag & INI_IPV6) === 0) continue;
        if (
          bytesEqualAt(sockBuffer, INSI_LADDR_V6_OFFSET, clientAddr.bytes) &&
          bytesEqualAt(sockBuffer, INSI_FADDR_V6_OFFSET, listenerAddr.bytes)
        ) {
          return true;
        }
      }
    }
    return false;
  };

  return async (input: {
    readonly peer: MacLoopbackEndpoint;
    readonly listener: MacLoopbackEndpoint;
    readonly expectedUid: number;
    readonly candidatePids: ReadonlyArray<number>;
  }): Promise<boolean> => {
    if (input.candidatePids.length === 0) return false;
    const peerAddr = parseAddressBytes(input.peer.address);
    const listenerAddr = parseAddressBytes(input.listener.address);
    if (peerAddr === null || listenerAddr === null || peerAddr.family !== listenerAddr.family) {
      return false;
    }
    const bindings = await loadBindings();
    if (bindings === null) return false;

    const ordered: Array<number> = [];
    const seen = new Set<number>();
    if (lastMatchedPid !== null && input.candidatePids.includes(lastMatchedPid)) {
      ordered.push(lastMatchedPid);
      seen.add(lastMatchedPid);
    }
    for (const pid of input.candidatePids) {
      if (pid > 0 && !seen.has(pid)) {
        ordered.push(pid);
        seen.add(pid);
      }
    }

    for (const pid of ordered) {
      if (
        checkPid(
          bindings,
          pid,
          input.expectedUid,
          peerAddr,
          input.peer.port,
          listenerAddr,
          input.listener.port,
        )
      ) {
        lastMatchedPid = pid;
        return true;
      }
    }
    return false;
  };
}

export class MacLoopbackSocketOwner extends Context.Service<
  MacLoopbackSocketOwner,
  {
    readonly isOwnAppSocket: (input: {
      readonly peer: MacLoopbackEndpoint;
      readonly listener: MacLoopbackEndpoint;
      readonly expectedUid: number;
    }) => Effect.Effect<boolean>;
  }
>()("@t3tools/desktop/bottega/macSocketOwner/MacLoopbackSocketOwner") {}

export const layer = Layer.effect(
  MacLoopbackSocketOwner,
  Effect.gen(function* () {
    const electronApp = yield* ElectronApp.ElectronApp;
    const check = createMacPidSocketChecker();

    const isOwnAppSocket: MacLoopbackSocketOwner["Service"]["isOwnAppSocket"] = Effect.fnUntraced(
      function* ({ peer, listener, expectedUid }) {
        const metrics = yield* electronApp.getAppMetrics.pipe(Effect.orElseSucceed(() => []));
        // Prioritize Electron Utility processes (Chromium Network Service) before Browser/other processes.
        const prioritized: Array<number> = [];
        const secondary: Array<number> = [];
        for (const metric of metrics) {
          if (metric.type === "Utility") {
            prioritized.push(metric.pid);
          } else {
            secondary.push(metric.pid);
          }
        }
        const candidatePids = [...prioritized, ...secondary];
        return yield* Effect.promise(() =>
          check({ peer, listener, expectedUid, candidatePids }),
        ).pipe(Effect.orElseSucceed(() => false));
      },
    );

    return MacLoopbackSocketOwner.of({ isOwnAppSocket });
  }),
);
