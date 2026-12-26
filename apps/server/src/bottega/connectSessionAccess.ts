/**
 * [INPUT]: Signed Connect session identity and the active host check window.
 * [OUTPUT]: Token lifetime, checked-at metadata and per-frame checks for RPC and media.
 * [POS]: Session rows can be renewed for 30 days. A socket has only the signed access lifetime.
 * [PROTOCOL]: Update this header when making changes.
 */
import { CLOUD_CONNECT_SUBJECT } from "@t3tools/contracts/auth";
import type { AuthSessionId } from "@t3tools/contracts/baseSchemas";
import * as Clock from "effect/Clock";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Socket from "effect/socket/Socket";
import * as Stream from "effect/Stream";
import type { ConnectAccessStore } from "./connectAccessStore.ts";
import { ConnectCheckPending, type ConnectHostChecks } from "./connectHostChecks.ts";

export interface ConnectTokenCheck {
  readonly connect_checked_at: string;
  readonly connect_renewal_capped?: true;
}

export function makeConnectSessionAccess(checks: ConnectHostChecks, store: ConnectAccessStore) {
  const grants = new Map<AuthSessionId, { deadline: number; binding: string | undefined }>();
  const applies = (subject: string | undefined) =>
    checks.enabled && subject === CLOUD_CONNECT_SUBJECT;
  const record = (id: AuthSessionId, deadline: number, now: number, binding?: string) => {
    for (const [key, grant] of grants) {
      if (grant.deadline <= now) grants.delete(key);
    }
    const previous = grants.get(id);
    if (!previous || previous.deadline < deadline) grants.set(id, { deadline, binding });
  };
  const limit = Effect.fnUntraced(function* (
    subject: string | undefined,
    binding: string | undefined,
    normal: DateTime.Utc,
  ): Effect.fn.Return<{ expiresAt: DateTime.Utc; check?: ConnectTokenCheck }, ConnectCheckPending> {
    if (!applies(subject)) return { expiresAt: normal };
    // Do not wait under the Connect trust lock. A pending check may need that same lock.
    const state = yield* checks.window;
    if (!state || state.evidence.binding !== binding || state.remaining < 1_000) {
      return yield* new ConnectCheckPending({});
    }
    const capped = state.deadline <= normal.epochMilliseconds;
    return {
      expiresAt: capped ? DateTime.makeUnsafe(Math.floor(state.deadline)) : normal,
      check: {
        connect_checked_at: state.evidence.checkedAt,
        ...(capped ? { connect_renewal_capped: true } : {}),
      },
    };
  });
  const confirm = Effect.fnUntraced(function* (
    binding: string | undefined,
    expiresAt: number,
    check?: ConnectTokenCheck,
  ) {
    if (!check) return;
    const state = yield* checks.window;
    if (
      !state ||
      state.evidence.binding !== binding ||
      expiresAt > state.deadline ||
      expiresAt - (yield* Clock.currentTimeMillis) < 1_000
    ) {
      return yield* new ConnectCheckPending({});
    }
  });
  const denied = Effect.fnUntraced(function* (
    checked: Effect.Success<ConnectHostChecks["awaitWindow"]>,
    claims: {
      readonly sid: AuthSessionId;
      readonly jkt?: string;
      readonly lnk?: string;
      readonly rnw?: 1;
      readonly exp: number;
    },
    login?: string,
  ) {
    if (!checked || checked.evidence.binding !== claims.lnk || claims.rnw !== 1 || !claims.jkt) {
      return yield* new ConnectCheckPending({});
    }
    if ((yield* store.deniedVersion(checked.evidence.account, claims.jkt, login)) !== undefined) {
      grants.delete(claims.sid);
      return true;
    }
    // A notice, wake or deadline may have intervened while SQLite was busy.
    if (
      (yield* checks.window)?.evidence.binding !== claims.lnk ||
      claims.exp <= (yield* Clock.currentTimeMillis)
    ) {
      return yield* new ConnectCheckPending({});
    }
    return false;
  });
  const allows = Effect.fnUntraced(function* (id: AuthSessionId, wait = true) {
    if (!checks.enabled) return true;
    const state = yield* wait ? checks.awaitWindow : checks.window;
    const grant = grants.get(id);
    return (
      state !== undefined &&
      grant?.binding === state.evidence.binding &&
      grant.deadline > (yield* Clock.currentTimeMillis)
    );
  });
  const notifications = (id: AuthSessionId) =>
    Stream.suspend(() =>
      !checks.enabled || !grants.has(id)
        ? Stream.empty
        : checks.notifications.pipe(Stream.takeWhileEffect(() => allows(id))),
    );
  const guard =
    (session: { readonly subject: string; readonly sessionId: AuthSessionId }) =>
    (socket: Socket.Socket) => {
      if (!applies(session.subject)) return socket;
      // Pull first. A read parked before sleep must check again after it receives bytes.
      const admit = allows(session.sessionId).pipe(
        Effect.flatMap((ok) => (ok ? Effect.void : Effect.interrupt)),
      );
      return Socket.make({
        reader: Effect.map(socket.reader, (reader) => ({
          ...reader,
          pull: reader.pull.pipe(Effect.tap(() => admit)),
        })),
        writer: Effect.map(socket.writer, (writer) => ({
          write: (chunk) => Effect.andThen(admit, () => writer.write(chunk)),
          writeAll: (chunks) => Effect.andThen(admit, () => writer.writeAll(chunks)),
        })),
      });
    };
  return { applies, grants, record, limit, confirm, denied, allows, guard, notifications };
}

export type ConnectSessionAccess = ReturnType<typeof makeConnectSessionAccess>;
