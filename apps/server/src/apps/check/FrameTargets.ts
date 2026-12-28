/**
 * [INPUT]: Chrome target events for the isolated App check and its session map.
 * [OUTPUT]: Register child frame interception before resuming, then release detached sessions.
 * [POS]: Handles out-of-process App frames for the headless check runner.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

const attachedFrame = Schema.decodeUnknownOption(
  Schema.Struct({
    sessionId: Schema.String,
    targetInfo: Schema.Struct({ type: Schema.String, targetId: Schema.String }),
  }),
);
const detachedFrame = Schema.decodeUnknownOption(Schema.Struct({ sessionId: Schema.String }));

export const checkFrameTarget = Effect.fn("AppCheck.checkFrameTarget")(function* <
  Page extends { frameSession?: string },
>(
  method: string,
  params: unknown,
  page: Page,
  pages: Map<string, Page>,
  post: (method: string, params: Record<string, unknown>, sessionId: string) => Effect.Effect<void>,
) {
  if (method === "Target.attachedToTarget") {
    const child = Option.getOrUndefined(attachedFrame(params));
    if (!child || child.targetInfo.type !== "iframe") return true;
    const id = child.sessionId;
    page.frameSession = id;
    pages.set(id, page);
    yield* post("Fetch.enable", { patterns: [{ urlPattern: "*" }] }, id);
    yield* post("Page.enable", {}, id);
    yield* post(
      "Page.addScriptToEvaluateOnNewDocument",
      {
        source: "delete window.RTCPeerConnection; delete window.webkitRTCPeerConnection;",
        runImmediately: true,
      },
      id,
    );
    yield* post("Runtime.enable", {}, id);
    yield* post("Runtime.runIfWaitingForDebugger", {}, id);
    return true;
  }
  if (method === "Target.detachedFromTarget") {
    const child = Option.getOrUndefined(detachedFrame(params));
    if (child) {
      pages.delete(child.sessionId);
      if (page.frameSession === child.sessionId) delete page.frameSession;
    }
    return true;
  }
  return false;
});
