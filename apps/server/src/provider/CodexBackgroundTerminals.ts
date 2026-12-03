/**
 * [INPUT]: The Codex app-server client and a native thread's paginated terminal list.
 * [OUTPUT]: Finds a live terminal by its command item ID or its process ID.
 * [POS]: Resolves terminal identity for the Codex adapter's stop requests.
 * [PROTOCOL]: Update this header when making changes.
 */
import type * as CodexClient from "effect-codex-app-server/client";
import * as CodexErrors from "effect-codex-app-server/errors";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

const Terminal = Schema.Struct({
  itemId: Schema.optionalKey(Schema.String),
  processId: Schema.String,
});
const TerminalPage = Schema.Struct({
  data: Schema.Array(Terminal),
  nextCursor: Schema.NullOr(Schema.String),
});
const decodePage = Schema.decodeUnknownEffect(TerminalPage);

export const findCodexBackgroundTerminal = Effect.fn("CodexAdapterV2.findBackgroundTerminal")(
  function* (
    raw: Pick<CodexClient.CodexAppServerClient["Service"]["raw"], "request">,
    threadId: string,
    matches: (terminal: typeof Terminal.Type) => boolean,
  ) {
    const visited = new Set<string>();
    let cursor: string | null = null;
    while (true) {
      const page: typeof TerminalPage.Type = yield* raw
        .request("thread/backgroundTerminals/list", {
          threadId,
          ...(cursor === null ? {} : { cursor }),
        })
        .pipe(Effect.flatMap(decodePage));
      const terminal = page.data.find(matches);
      if (terminal || page.nextCursor === null) return terminal;
      cursor = page.nextCursor;
      if (visited.has(cursor)) {
        return yield* CodexErrors.CodexAppServerRequestError.internalError(
          "Background terminal pagination repeated a cursor.",
          undefined,
          { method: "thread/backgroundTerminals/list", operation: "decode-payload" },
        );
      }
      visited.add(cursor);
    }
  },
);
