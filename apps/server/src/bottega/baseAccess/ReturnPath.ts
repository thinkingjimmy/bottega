/**
 * [INPUT]: A source-initiated, authenticated long poll and sealed peer messages.
 * [OUTPUT]: One-use rendezvous for networks where only one computer accepts inbound requests.
 * [POS]: Transports opaque packets only. Confirmation and recovery remain in the host ledger.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
type Job = { id: string; packet: string };

export function makeReturnPath() {
  const arrivals = new Map<string, Deferred.Deferred<void>>();
  const waiting = new Map<string, Deferred.Deferred<Job>>();
  const replies = new Map<string, { channel: string; result: Deferred.Deferred<string> }>();
  const wait = Effect.fn("BaseAccess.collect")(function* (channel: string) {
    const ready = yield* Deferred.make<Job>();
    if (waiting.has(channel)) return null;
    waiting.set(channel, ready);
    const arrival = arrivals.get(channel);
    if (arrival) yield* Deferred.succeed(arrival, undefined);
    return yield* Deferred.await(ready).pipe(
      Effect.timeoutOption("8 seconds"),
      Effect.map((r) => (r._tag === "Some" ? r.value : null)),
      Effect.ensuring(
        Effect.sync(() => {
          if (waiting.get(channel) === ready) waiting.delete(channel);
        }),
      ),
    );
  });
  const send = Effect.fn("BaseAccess.return")(function* (channel: string, packet: string) {
    const result = yield* Deferred.make<string>();
    const listener = waiting.get(channel);
    if (!listener) return yield* Effect.fail("no_route" as const);
    waiting.delete(channel);
    const id = SecureRandom.uuidV4Unsafe();
    replies.set(id, { channel, result });
    return yield* Deferred.succeed(listener, { id, packet }).pipe(
      Effect.andThen(Deferred.await(result)),
      Effect.timeout("15 seconds"),
      Effect.ensuring(Effect.sync(() => replies.delete(id))),
    );
  });
  const answer = Effect.fn("BaseAccess.returnReply")(function* (
    channel: string,
    id: string,
    packet: string,
  ) {
    const open = replies.get(id);
    if (!open || open.channel !== channel) return false;
    replies.delete(id);
    return yield* Deferred.succeed(open.result, packet);
  });
  const rendezvous = Effect.fn("BaseAccess.rendezvous")(function* (
    channel: string,
    packet: string,
  ) {
    const arrival = yield* Deferred.make<void>();
    if (!waiting.has(channel)) {
      if (arrivals.has(channel)) return yield* Effect.fail("busy" as const);
      arrivals.set(channel, arrival);
      yield* Deferred.await(arrival).pipe(
        Effect.timeout("5 seconds"),
        Effect.ensuring(Effect.sync(() => arrivals.delete(channel))),
      );
    }
    return yield* send(channel, packet).pipe(Effect.timeout("5 seconds"));
  });
  return { wait, send, rendezvous, answer, listening: (channel: string) => waiting.has(channel) };
}
