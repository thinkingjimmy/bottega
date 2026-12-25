/**
 * [INPUT]: Accepted SOCKS5 / port-forward TCP streams, renderer access fetcher, optional DesktopEnvironment and MacLoopbackSocketOwner services, and listener scope.
 * [OUTPUT]: Multiplexed, compressed preview tunnel transport with zero-RTT local bundled/disk asset serving for verified Open Artifact services, automatic 401/stale-socket recovery, route-change invalidation, and transparent legacy fallback.
 * [POS]: Isolates Bottega's high-speed preview tunnel setup, caching, and transport selection from inherited LoopbackTunnel.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import type * as Arr from "effect/Array";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Scope from "effect/Scope";
import type * as Socket from "effect/socket/Socket";

import * as DesktopEnvironment from "../app/DesktopEnvironment.ts";
import * as MacLoopbackSocketOwner from "./macSocketOwner.ts";
import {
  createPreviewTunnelAccessCache,
  type PreviewTunnelAccessCache,
  type PreviewTunnelAccessRecord,
  type ResolvedPreviewTunnelAccess,
} from "./previewTunnelAccessCache.ts";
import {
  DesktopAssetResponseTee,
  DesktopPreviewAssetCache,
  isArtifactHtmlEntryPath,
  isCacheableAssetPath,
  parseHttpRequestHead,
  resolveBundledOpenArtifactVendorDir,
  responseForClient,
  withConnectionClose,
} from "./previewTunnelAssetCache.ts";
import {
  DesktopMuxPool,
  type DesktopMuxClient,
  type DesktopMuxOpenFailure,
  type DesktopMuxStreamHandle,
} from "./previewTunnelMuxClient.ts";
import { dialPreviewTunnelWithUnauthorizedRetry } from "./previewTunnelRetry.ts";

export type { ResolvedPreviewTunnelAccess } from "./previewTunnelAccessCache.ts";

const MAX_HTTP_PEEK_BYTES = 16 * 1024;
const REPLY_SUCCEEDED = 0;
const REPLY_FAILURE = 1;

const socksReply = (code: number) => Uint8Array.of(5, code, 0, 1, 0, 0, 0, 0, 0, 0);

type DownstreamItem =
  | { readonly kind: "data"; readonly chunk: Buffer }
  | { readonly kind: "eof" }
  | { readonly kind: "reset" };

interface OpenedMuxStream {
  readonly handle: DesktopMuxStreamHandle;
  readonly isArtifactService: boolean;
  readonly downstream: Queue.Queue<DownstreamItem>;
}

type MuxOpenOutcome =
  | { readonly kind: "opened"; readonly stream: OpenedMuxStream }
  | { readonly kind: "unsupported"; readonly access: PreviewTunnelAccessRecord }
  | { readonly kind: "failed" };

interface LegacyTunnelEndpoints {
  readonly pull: Effect.Effect<Arr.NonEmptyReadonlyArray<Uint8Array>, Socket.SocketError>;
  readonly writer: {
    readonly writeAll: (
      chunks: Arr.NonEmptyReadonlyArray<Uint8Array>,
    ) => Effect.Effect<void, Socket.SocketError>;
  };
}

type LegacyPump = (
  pull: Effect.Effect<Arr.NonEmptyReadonlyArray<Uint8Array>, Socket.SocketError>,
  writeAll: (
    chunks: Arr.NonEmptyReadonlyArray<Uint8Array>,
  ) => Effect.Effect<void, Socket.SocketError>,
) => Effect.Effect<void, Socket.SocketError>;

const openMuxOnce = Effect.fn("PreviewTunnelTransport.openMuxOnce")(function* (
  mux: DesktopMuxClient,
  port: number,
  baseUrl: string,
) {
  const downstream = yield* Queue.unbounded<DownstreamItem>();
  const opened = yield* Deferred.make<
    | { readonly kind: "opened"; readonly stream: OpenedMuxStream }
    | {
        readonly kind: "error";
        readonly failure: DesktopMuxOpenFailure;
      }
  >();
  let cancelled = false;
  let resolvedHandle: DesktopMuxStreamHandle | null = null;
  let cancelOpen: (() => void) | null = null;
  const release = () => {
    cancelled = true;
    if (resolvedHandle !== null) {
      resolvedHandle.close();
    } else {
      cancelOpen?.();
    }
  };
  // Give the opening scope ownership immediately so interrupted opens, failed SOCKS replies,
  // or late arrivals after cancellation never leak mux streams.
  yield* Effect.addFinalizer(() => Effect.sync(release));
  yield* Effect.sync(() => {
    cancelOpen = mux.openStream(port, baseUrl, {
      onOpen: (handle, isArtifactService) => {
        if (cancelled) {
          handle.close();
          return;
        }
        resolvedHandle = handle;
        Deferred.doneUnsafe(
          opened,
          Exit.succeed({
            kind: "opened",
            stream: { handle, isArtifactService, downstream },
          }),
        );
      },
      onData: (chunk) => {
        Queue.offerUnsafe(downstream, { kind: "data", chunk });
      },
      onEof: () => {
        Queue.offerUnsafe(downstream, { kind: "eof" });
      },
      onReset: () => {
        Queue.offerUnsafe(downstream, { kind: "reset" });
      },
      onOpenError: (failure) => {
        Deferred.doneUnsafe(opened, Exit.succeed({ kind: "error", failure }));
      },
    });
  });
  return yield* Deferred.await(opened).pipe(Effect.onInterrupt(() => Effect.sync(release)));
});

const openMuxWithRetry = Effect.fn("PreviewTunnelTransport.openMuxWithRetry")(function* (input: {
  readonly environmentId: string;
  readonly port: number;
  readonly initialAccess: PreviewTunnelAccessRecord;
  readonly initialClient: DesktopMuxClient;
  readonly accessCache: PreviewTunnelAccessCache;
  readonly muxPool: DesktopMuxPool;
}): Effect.fn.Return<MuxOpenOutcome, never, Scope.Scope> {
  const firstClient = input.initialClient;
  const first = yield* openMuxOnce(firstClient, input.port, input.initialAccess.url);
  if (first.kind === "opened") return first;
  if (first.failure === "unsupported") {
    return { kind: "unsupported", access: input.initialAccess };
  }
  if (first.failure === "portRefused" || first.failure === "disabled") {
    return { kind: "failed" };
  }
  if (input.muxPool.isStopped()) {
    return { kind: "failed" };
  }

  let retryAccess: PreviewTunnelAccessRecord | null = null;
  if (first.failure === "unauthorized") {
    retryAccess = yield* input.accessCache.get(input.environmentId, input.initialAccess.url);
    if (retryAccess === null || retryAccess.url === input.initialAccess.url) {
      return { kind: "failed" };
    }
  } else if (firstClient.isStopped()) {
    // Route invalidation stopped the previous client mid-open; re-read access for the current route.
    retryAccess = yield* input.accessCache.get(input.environmentId);
  } else if (first.failure === "staleConnection") {
    if (input.initialAccess.fromCache) {
      input.accessCache.invalidate(input.environmentId, input.initialAccess.url);
      retryAccess = yield* input.accessCache.get(input.environmentId);
    } else {
      retryAccess = input.initialAccess;
    }
  } else if (first.failure === "environment" && input.initialAccess.fromCache) {
    input.accessCache.invalidate(input.environmentId, input.initialAccess.url);
    retryAccess = yield* input.accessCache.get(input.environmentId);
  }

  if (retryAccess === null || input.muxPool.isStopped()) return { kind: "failed" };
  if (!retryAccess.muxSupported) {
    return { kind: "unsupported", access: retryAccess };
  }
  // Always obtain the current pooled client before retrying so a stopped client is never reused.
  const retryClient = input.muxPool.get(input.environmentId);
  const second = yield* openMuxOnce(retryClient, input.port, retryAccess.url);
  if (second.kind === "opened") return second;
  if (second.failure === "unsupported") {
    return { kind: "unsupported", access: retryAccess };
  }
  return { kind: "failed" };
});

const dialLegacyWithRecovery = Effect.fn("PreviewTunnelTransport.dialLegacyWithRecovery")(
  function* <A, E>(input: {
    readonly environmentId: string;
    readonly access: PreviewTunnelAccessRecord;
    readonly accessCache: PreviewTunnelAccessCache;
    readonly dialLegacy: (
      url: string,
      onUnauthorized?: () => void,
    ) => Effect.Effect<A, E, Scope.Scope>;
  }): Effect.fn.Return<Option.Option<A>, never, Scope.Scope> {
    const refreshOnUnauthorized = (rejectedUrl: string) =>
      input.accessCache
        .get(input.environmentId, rejectedUrl)
        .pipe(Effect.map((entry) => entry?.url ?? null));
    let sawUnauthorized = false;
    const first = yield* dialPreviewTunnelWithUnauthorizedRetry({
      initialUrl: input.access.url,
      dial: (url, onUnauthorized) =>
        input.dialLegacy(url, () => {
          sawUnauthorized = true;
          onUnauthorized?.();
        }),
      refreshUrl: refreshOnUnauthorized,
    });
    if (Option.isSome(first) || !input.access.fromCache || sawUnauthorized) {
      return first;
    }
    // A cached legacy endpoint may have become stale before route-change invalidation arrived.
    input.accessCache.invalidate(input.environmentId, input.access.url);
    const refreshed = yield* input.accessCache.get(input.environmentId);
    if (refreshed === null || refreshed.url === input.access.url) {
      return Option.none();
    }
    return yield* dialPreviewTunnelWithUnauthorizedRetry({
      initialUrl: refreshed.url,
      dial: input.dialLegacy,
      refreshUrl: refreshOnUnauthorized,
    });
  },
);

const pumpMuxBidirectional = Effect.fn("PreviewTunnelTransport.pumpMuxBidirectional")(
  function* (input: {
    readonly stream: OpenedMuxStream;
    readonly pull: Effect.Effect<Arr.NonEmptyReadonlyArray<Uint8Array>, Socket.SocketError>;
    readonly writer: Socket.Writer;
    readonly initialClientBytes?: Buffer;
    readonly initialClientEof?: boolean;
    readonly assetTee?: DesktopAssetResponseTee | null;
  }) {
    const { stream, pull, writer, initialClientBytes, initialClientEof = false, assetTee } = input;
    yield* Effect.addFinalizer(() => Effect.sync(() => stream.handle.close()));

    const clientToMux = Effect.gen(function* () {
      if (initialClientBytes && initialClientBytes.byteLength > 0) {
        const ok = yield* Effect.promise(() =>
          stream.handle.send(initialClientBytes).then(
            () => true,
            () => false,
          ),
        );
        if (!ok) return;
      }
      if (initialClientEof) {
        stream.handle.sendEof();
        return;
      }
      while (true) {
        const pulled = yield* pull.pipe(Effect.option);
        if (pulled._tag === "None") {
          stream.handle.sendEof();
          return;
        }
        const payload =
          pulled.value.length === 1
            ? pulled.value[0]!
            : Buffer.concat(
                pulled.value.map((chunk) =>
                  Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength),
                ),
              );
        if (payload.byteLength > 0) {
          const ok = yield* Effect.promise(() =>
            stream.handle.send(payload).then(
              () => true,
              () => false,
            ),
          );
          if (!ok) return;
        }
      }
    }).pipe(Effect.ignoreCause);

    const muxToClient = Effect.gen(function* () {
      while (true) {
        const item = yield* Queue.take(stream.downstream);
        if (item.kind === "eof" || item.kind === "reset") {
          return;
        }
        assetTee?.appendRaw(item.chunk);
        yield* writer.write(item.chunk);
        stream.handle.acknowledgeDelivered(item.chunk.byteLength);
      }
    }).pipe(Effect.ignoreCause);

    // End the local socket as soon as the upstream side finishes/resets; let clientToMux send EOF cleanly.
    yield* Effect.forkScoped(clientToMux);
    yield* muxToClient;
  },
);

/**
 * Peeks up to the end of an HTTP/1.1 GET request head without consuming non-GET or binary traffic.
 */
const peekPotentialHttpGet = Effect.fnUntraced(function* (
  pull: Effect.Effect<Arr.NonEmptyReadonlyArray<Uint8Array>, Socket.SocketError>,
): Effect.fn.Return<{ readonly bytes: Buffer; readonly eof: boolean }> {
  const chunks: Array<Buffer> = [];
  let total = 0;
  let eof = false;

  while (true) {
    const pulled = yield* pull.pipe(Effect.option);
    if (pulled._tag === "None") {
      eof = true;
      break;
    }
    for (const part of pulled.value) {
      if (part.byteLength > 0) {
        chunks.push(Buffer.from(part.buffer, part.byteOffset, part.byteLength));
        total += part.byteLength;
      }
    }
    if (total === 0) continue;
    const combined = chunks.length === 1 ? chunks[0]! : Buffer.concat(chunks);
    // Only plain HTTP `GET ` requests are eligible for cache inspection or Connection: close rewriting.
    if (combined[0] !== 0x47) {
      return { bytes: combined, eof: false };
    }
    if (
      combined.byteLength >= 4 &&
      (combined[0] !== 0x47 || combined[1] !== 0x45 || combined[2] !== 0x54 || combined[3] !== 0x20)
    ) {
      return { bytes: combined, eof: false };
    }
    if (parseHttpRequestHead(combined) !== null || total >= MAX_HTTP_PEEK_BYTES) {
      return { bytes: combined, eof: false };
    }
  }

  return {
    bytes:
      chunks.length === 0
        ? Buffer.alloc(0)
        : chunks.length === 1
          ? chunks[0]!
          : Buffer.concat(chunks),
    eof,
  };
});

export type ServeSocksMuxResult =
  | { readonly handled: true }
  | { readonly handled: false; readonly access: PreviewTunnelAccessRecord };

/**
 * Serves a SOCKS5 loopback CONNECT over Desktop's multiplexed `/api/preview/tunnel/mux` transport
 * with two-tier Open Artifact static asset serving (bundled + persistent disk cache).
 * Returns `{ handled: false, access }` when the environment only supports legacy `/api/preview/tunnel`.
 */
export const serveBottegaSocksMux = Effect.fn("PreviewTunnelTransport.serveSocksMux")(
  function* (input: {
    readonly environmentId: string;
    readonly port: number;
    readonly access: PreviewTunnelAccessRecord;
    readonly accessCache: PreviewTunnelAccessCache;
    readonly muxPool: DesktopMuxPool;
    readonly assetCache: DesktopPreviewAssetCache;
    readonly pull: Effect.Effect<Arr.NonEmptyReadonlyArray<Uint8Array>, Socket.SocketError>;
    readonly writer: Socket.Writer;
  }): Effect.fn.Return<ServeSocksMuxResult, Socket.SocketError, Scope.Scope> {
    const { environmentId, port, access, accessCache, muxPool, assetCache, pull, writer } = input;
    if (!access.muxSupported) {
      return { handled: false, access };
    }

    const muxClient = muxPool.get(environmentId);

    // Fast path: if this port was already live-verified as an Open Artifact service on the current
    // mux session, inspect the GET request head first so bundled/cached assets return with
    // zero WAN round-trips.
    if (muxClient.isRecentlyVerifiedArtifactPort(port, access.url)) {
      yield* writer.write(socksReply(REPLY_SUCCEEDED));
      const peeked = yield* peekPotentialHttpGet(pull);
      if (muxClient.isStopped() || muxPool.isStopped()) {
        return { handled: true };
      }
      if (peeked.bytes.byteLength === 0 && peeked.eof) {
        return { handled: true };
      }

      const head = peeked.bytes.byteLength > 0 ? parseHttpRequestHead(peeked.bytes) : null;
      if (
        head !== null &&
        head.method === "GET" &&
        !head.hasRangeOrUpgrade &&
        isCacheableAssetPath(head.path)
      ) {
        const cached = yield* Effect.promise(() => assetCache.lookup(environmentId, head.path));
        if (muxClient.isStopped() || muxPool.isStopped()) {
          return { handled: true };
        }
        if (cached !== null) {
          yield* writer.write(responseForClient(cached, true));
          return { handled: true };
        }
      }

      const opened = yield* openMuxWithRetry({
        environmentId,
        port,
        initialAccess: access,
        initialClient: muxClient,
        accessCache,
        muxPool,
      });
      if (opened.kind !== "opened") {
        muxPool.get(environmentId).evictVerifiedArtifactPort(port);
        return { handled: true };
      }

      let outgoing = peeked.bytes;
      let assetTee: DesktopAssetResponseTee | null = null;
      if (
        opened.stream.isArtifactService &&
        head !== null &&
        head.method === "GET" &&
        !head.hasRangeOrUpgrade
      ) {
        if (isCacheableAssetPath(head.path)) {
          assetTee = new DesktopAssetResponseTee(assetCache, environmentId, head.path);
          if (peeked.bytes.byteLength === head.headerEnd) {
            outgoing = withConnectionClose(peeked.bytes, head.headerEnd);
          }
        } else if (
          isArtifactHtmlEntryPath(head.path) &&
          peeked.bytes.byteLength === head.headerEnd
        ) {
          outgoing = withConnectionClose(peeked.bytes, head.headerEnd);
        }
      }

      yield* pumpMuxBidirectional({
        stream: opened.stream,
        pull,
        writer,
        initialClientBytes: outgoing,
        initialClientEof: peeked.eof,
        assetTee,
      });
      return { handled: true };
    }

    // Standard path: verify live upstream port open over mux before replying SOCKS5 succeeded.
    const opened = yield* openMuxWithRetry({
      environmentId,
      port,
      initialAccess: access,
      initialClient: muxClient,
      accessCache,
      muxPool,
    });
    if (opened.kind === "unsupported") {
      return { handled: false, access: opened.access };
    }
    if (opened.kind === "failed") {
      yield* writer.write(socksReply(REPLY_FAILURE));
      return { handled: true };
    }

    yield* writer.write(socksReply(REPLY_SUCCEEDED));

    if (!opened.stream.isArtifactService) {
      yield* pumpMuxBidirectional({ stream: opened.stream, pull, writer });
      return { handled: true };
    }

    const peeked = yield* peekPotentialHttpGet(pull);
    if (peeked.bytes.byteLength === 0 && peeked.eof) {
      opened.stream.handle.close();
      return { handled: true };
    }

    const head = peeked.bytes.byteLength > 0 ? parseHttpRequestHead(peeked.bytes) : null;
    let outgoing = peeked.bytes;
    let assetTee: DesktopAssetResponseTee | null = null;
    if (head !== null && head.method === "GET" && !head.hasRangeOrUpgrade) {
      if (isCacheableAssetPath(head.path)) {
        const cached = yield* Effect.promise(() => assetCache.lookup(environmentId, head.path));
        if (cached !== null) {
          opened.stream.handle.close();
          yield* writer.write(responseForClient(cached, true));
          return { handled: true };
        }
        assetTee = new DesktopAssetResponseTee(assetCache, environmentId, head.path);
        if (peeked.bytes.byteLength === head.headerEnd) {
          outgoing = withConnectionClose(peeked.bytes, head.headerEnd);
        }
      } else if (isArtifactHtmlEntryPath(head.path) && peeked.bytes.byteLength === head.headerEnd) {
        outgoing = withConnectionClose(peeked.bytes, head.headerEnd);
      }
    }

    yield* pumpMuxBidirectional({
      stream: opened.stream,
      pull,
      writer,
      initialClientBytes: outgoing,
      initialClientEof: peeked.eof,
      assetTee,
    });
    return { handled: true };
  },
);

/**
 * Serves a plain forwarded loopback TCP connection over Desktop's multiplexed `/api/preview/tunnel/mux`
 * transport when supported, or signals fallback to legacy per-socket `/api/preview/tunnel`.
 */
const serveBottegaForwardMux = Effect.fn("PreviewTunnelTransport.serveForwardMux")(
  function* (input: {
    readonly environmentId: string;
    readonly port: number;
    readonly access: PreviewTunnelAccessRecord;
    readonly accessCache: PreviewTunnelAccessCache;
    readonly muxPool: DesktopMuxPool;
    readonly pull: Effect.Effect<Arr.NonEmptyReadonlyArray<Uint8Array>, Socket.SocketError>;
    readonly writer: Socket.Writer;
  }): Effect.fn.Return<ServeSocksMuxResult, Socket.SocketError, Scope.Scope> {
    const { environmentId, port, access, accessCache, muxPool, pull, writer } = input;
    if (!access.muxSupported) {
      return { handled: false, access };
    }
    const muxClient = muxPool.get(environmentId);
    const opened = yield* openMuxWithRetry({
      environmentId,
      port,
      initialAccess: access,
      initialClient: muxClient,
      accessCache,
      muxPool,
    });
    if (opened.kind === "unsupported") {
      return { handled: false, access: opened.access };
    }
    if (opened.kind === "failed") {
      return { handled: true };
    }
    yield* pumpMuxBidirectional({ stream: opened.stream, pull, writer });
    return { handled: true };
  },
);

/**
 * Pre-warms the main-process ticket cache and persistent `/api/preview/tunnel/mux` WebSocket
 * for a remote environment so the first preview or Open Artifact request incurs zero handshake RTT.
 */
const warmBottegaTunnelMux = Effect.fn("PreviewTunnelTransport.warmMux")(function* (input: {
  readonly environmentId: string;
  readonly accessCache: PreviewTunnelAccessCache;
  readonly muxPool: DesktopMuxPool;
}) {
  const access = yield* input.accessCache.get(input.environmentId);
  if (access === null || !access.muxSupported) return;
  const muxClient = input.muxPool.get(input.environmentId);
  const failure = yield* Effect.promise(() => muxClient.warm(access.url));
  if (failure === "unauthorized" && !input.muxPool.isStopped()) {
    const refreshed = yield* input.accessCache.get(input.environmentId, access.url);
    if (refreshed !== null && refreshed.muxSupported && refreshed.url !== access.url) {
      yield* Effect.promise(() => input.muxPool.get(input.environmentId).warm(refreshed.url)).pipe(
        Effect.asVoid,
      );
    }
  }
});

/**
 * Owns Bottega's preview tunnel ticket cache, persistent mux pool, local Open Artifact asset cache,
 * macOS libproc socket owner helper, and transport selection so inherited `LoopbackTunnel.ts` stays minimal.
 */
export const createBottegaPreviewTunnelSupport = Effect.fn("PreviewTunnelTransport.createSupport")(
  function* (input: {
    readonly listenerScope: Scope.Scope;
    readonly fetchAccess: (
      environmentId: string,
      rejectedUrl?: string,
    ) => Effect.Effect<ResolvedPreviewTunnelAccess | null>;
  }) {
    const desktopEnvironment = Option.getOrUndefined(
      yield* Effect.serviceOption(DesktopEnvironment.DesktopEnvironment),
    );
    const macSocketOwner = Option.getOrUndefined(
      yield* Effect.serviceOption(MacLoopbackSocketOwner.MacLoopbackSocketOwner),
    );
    const muxPool = new DesktopMuxPool();
    yield* Scope.addFinalizer(
      input.listenerScope,
      Effect.sync(() => muxPool.stopAll()),
    );
    const assetCache = new DesktopPreviewAssetCache({
      cacheDir: desktopEnvironment
        ? desktopEnvironment.path.join(desktopEnvironment.stateDir, "preview-asset-cache")
        : undefined,
      bundledVendorDir: resolveBundledOpenArtifactVendorDir(desktopEnvironment?.serverRoot),
    });
    const accessCache = createPreviewTunnelAccessCache({ fetch: input.fetchAccess });

    const requestAccess = (environmentId: string, rejectedUrl?: string) =>
      accessCache.get(environmentId, rejectedUrl).pipe(Effect.map((entry) => entry?.url ?? null));

    const isOwnMacAppSocket = (
      peer: { readonly address: string; readonly port: number },
      listener: { readonly address: string; readonly port: number },
      expectedUid: number | undefined,
    ): Effect.Effect<boolean> => {
      if (macSocketOwner === undefined || expectedUid === undefined) {
        return Effect.succeed(false);
      }
      return macSocketOwner.isOwnAppSocket({ peer, listener, expectedUid });
    };

    const warm = (environmentId: string): Effect.Effect<void> =>
      warmBottegaTunnelMux({ environmentId, accessCache, muxPool }).pipe(
        Effect.ignoreCause,
        Effect.forkIn(input.listenerScope),
        Effect.asVoid,
      );

    const invalidate = (environmentId: string): Effect.Effect<void> =>
      Effect.sync(() => {
        accessCache.clear(environmentId);
        muxPool.stop(environmentId);
      });

    const serveSocks = Effect.fn("PreviewTunnelTransport.serveSocks")(function* <E>(args: {
      readonly environmentId: string;
      readonly port: number;
      readonly isTunnelEndpoint: (tunnelUrl: string, port: number) => boolean;
      readonly pull: Effect.Effect<Arr.NonEmptyReadonlyArray<Uint8Array>, Socket.SocketError>;
      readonly writer: Socket.Writer;
      readonly dialLegacy: (
        url: string,
        onUnauthorized?: () => void,
      ) => Effect.Effect<LegacyTunnelEndpoints, E, Scope.Scope>;
      readonly pump: LegacyPump;
    }) {
      const access = yield* accessCache.get(args.environmentId);
      if (access === null) return yield* args.writer.write(socksReply(REPLY_FAILURE));
      let legacyAccess = access;
      if (!args.isTunnelEndpoint(access.url, args.port) && access.muxSupported) {
        const muxResult = yield* serveBottegaSocksMux({
          environmentId: args.environmentId,
          port: args.port,
          access,
          accessCache,
          muxPool,
          assetCache,
          pull: args.pull,
          writer: args.writer,
        });
        if (muxResult.handled) return;
        legacyAccess = muxResult.access;
      }
      const destination = yield* dialLegacyWithRecovery({
        environmentId: args.environmentId,
        access: legacyAccess,
        accessCache,
        dialLegacy: args.dialLegacy,
      });
      if (Option.isNone(destination)) return yield* args.writer.write(socksReply(REPLY_FAILURE));
      yield* args.writer.write(socksReply(REPLY_SUCCEEDED));
      return yield* Effect.raceFirst(
        args.pump(args.pull, destination.value.writer.writeAll),
        args.pump(destination.value.pull, args.writer.writeAll),
      );
    });

    const serveForward = Effect.fn("PreviewTunnelTransport.serveForward")(function* <E>(args: {
      readonly environmentId: string;
      readonly port: number;
      readonly isTunnelEndpoint: (tunnelUrl: string, port: number) => boolean;
      readonly pull: Effect.Effect<Arr.NonEmptyReadonlyArray<Uint8Array>, Socket.SocketError>;
      readonly writer: Socket.Writer;
      readonly dialLegacy: (
        url: string,
        onUnauthorized?: () => void,
      ) => Effect.Effect<LegacyTunnelEndpoints, E, Scope.Scope>;
      readonly pump: LegacyPump;
    }) {
      const access = yield* accessCache.get(args.environmentId);
      if (access === null) return;
      let legacyAccess = access;
      if (!args.isTunnelEndpoint(access.url, args.port) && access.muxSupported) {
        const muxResult = yield* serveBottegaForwardMux({
          environmentId: args.environmentId,
          port: args.port,
          access,
          accessCache,
          muxPool,
          pull: args.pull,
          writer: args.writer,
        });
        if (muxResult.handled) return;
        legacyAccess = muxResult.access;
      }
      const destination = yield* dialLegacyWithRecovery({
        environmentId: args.environmentId,
        access: legacyAccess,
        accessCache,
        dialLegacy: args.dialLegacy,
      });
      if (Option.isNone(destination)) return;
      return yield* Effect.raceFirst(
        args.pump(args.pull, destination.value.writer.writeAll),
        args.pump(destination.value.pull, args.writer.writeAll),
      );
    });

    return {
      requestAccess,
      isOwnMacAppSocket,
      warm,
      invalidate,
      serveSocks,
      serveForward,
    };
  },
);
