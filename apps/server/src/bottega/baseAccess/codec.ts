/**
 * [INPUT]: Base ledger values and fallible platform operations.
 * [OUTPUT]: Consistent JSON representation and opaque failures at the crypto boundary.
 * [POS]: Private persisted rows only. Public messages are decoded with strict wire schemas.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

const json = Schema.fromJsonString(Schema.Unknown);
export const encode = Schema.encodeSync(json);
const decode = Schema.decodeUnknownSync(json);
export const parse = <T>(text: string) => decode(text) as T;

export class VerificationError extends Schema.TaggedError<VerificationError>()(
  "BaseVerificationError",
  {},
) {}
export const authenticate = <A>(operation: (signal: AbortSignal) => PromiseLike<A>) =>
  Effect.tryPromise({ try: operation, catch: () => new VerificationError() });
