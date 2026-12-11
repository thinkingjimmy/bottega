/**
 * [INPUT]: A tunnel dialer, an access refresh callback, and the initial tunnel URL.
 * [OUTPUT]: A single-retry helper that refreshes a cached tunnel URL once on HTTP 401.
 * [POS]: Keeps LoopbackTunnel changes minimal while recovering from expired or rotated session tickets.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

export const dialPreviewTunnelWithUnauthorizedRetry = Effect.fn(
  "LoopbackTunnel.dialWithUnauthorizedRetry",
)(function* <A, E, R, R2>(input: {
  readonly initialUrl: string;
  readonly dial: (url: string, onUnauthorized?: () => void) => Effect.Effect<A, E, R>;
  readonly refreshUrl: (rejectedUrl: string) => Effect.Effect<string | null, never, R2>;
}) {
  let unauthorized = false;
  const first = yield* input
    .dial(input.initialUrl, () => {
      unauthorized = true;
    })
    .pipe(Effect.option);
  if (Option.isSome(first) || !unauthorized) return first;
  const refreshedUrl = yield* input.refreshUrl(input.initialUrl);
  if (refreshedUrl === null || refreshedUrl === input.initialUrl) return Option.none();
  return yield* input.dial(refreshedUrl).pipe(Effect.option);
});
