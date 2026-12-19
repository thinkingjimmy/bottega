/**
 * [INPUT]: Idle WebSocket keepalive ping interval, first probe timestamp, and ping timeout deadline.
 * [OUTPUT]: Active-probe retry interval so unanswered idle keepalives retry before pingTimeout expires.
 * [POS]: Concentrates Bottega's WebSocket ping retry cadence outside inherited RpcSession code.
 * [PROTOCOL]: Update this header when making changes.
 */

/**
 * Computes how long to wait between retry pings once an idle keepalive probe is in flight.
 * When the idle ping interval is at least as long as the remaining probe window (for example
 * a 10s idle interval with a 5s reply grace window, or a post-sleep throttled wakeup), retry
 * halfway through the window so a single lost ping does not immediately drop the socket.
 */
export function activePingProbeIntervalNanos(input: {
  readonly intervalNanos: bigint;
  readonly firstPingSentNanos: bigint;
  readonly timeoutAtNanos: bigint;
}): bigint {
  const windowNanos = input.timeoutAtNanos - input.firstPingSentNanos;
  if (windowNanos <= 1n) {
    return input.intervalNanos;
  }
  const halfWindowNanos = windowNanos / 2n;
  return halfWindowNanos < input.intervalNanos ? halfWindowNanos : input.intervalNanos;
}
