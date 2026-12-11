/**
 * [INPUT]: Default WebSocket ticket expiry and an optional persisted backing session expiry.
 * [OUTPUT]: Clamped WebSocket ticket expiry that never exceeds the persisted session's deadline.
 * [POS]: Keeps issued media and RPC socket tickets aligned with persisted session expiry.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";

export function clampWebSocketTicketExpiry(
  defaultExpiresAt: DateTime.DateTime,
  sessionExpiresAt: Option.Option<DateTime.DateTime>,
): DateTime.DateTime {
  if (
    Option.isSome(sessionExpiresAt) &&
    DateTime.isLessThan(sessionExpiresAt.value, defaultExpiresAt)
  ) {
    return sessionExpiresAt.value;
  }
  return defaultExpiresAt;
}
