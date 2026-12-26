/**
 * [INPUT]: A Node HTTP request upgrading to the RPC WebSocket.
 * [OUTPUT]: Whether the peer is connected directly over the LAN.
 * [POS]: Keeps LAN RPC heartbeats out of the libuv pool shared by deflate and project reads.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  isBenchmarkingAddressHost,
  isLocalLoopbackHost,
  isSharedAddressSpaceHost,
  isTailnetHost,
} from "@t3tools/shared/hostClassification";
import * as Option from "effect/Option";
import type * as HttpServerRequest from "effect/http/HttpServerRequest";

import { isDirectRouteRequest } from "../auth/utils.ts";

// Direct file transfers also include loopback and tailnet routes. A tunnel can end on
// loopback, and a tailnet can cross a slow relay, so keep compression for both.
export function isDirectLanRpc(request: HttpServerRequest.HttpServerRequest): boolean {
  const address = request.peerAddress;
  if (Option.isNone(address) || !isDirectRouteRequest(request)) return false;
  // A TLS proxy can forward just the original scheme or host without a client address.
  if (
    request.headers["x-forwarded-proto"] !== undefined ||
    request.headers["x-forwarded-host"] !== undefined
  )
    return false;
  const peer = address.value.replace(/^::ffff:/i, "");
  return (
    !isLocalLoopbackHost(peer) &&
    !isTailnetHost(peer) &&
    !isSharedAddressSpaceHost(peer) &&
    !isBenchmarkingAddressHost(peer)
  );
}
