/**
 * [INPUT]: The preview controller's intercepted request, the server HTTP client, or a scoped desktop tunnel socket.
 * [OUTPUT]: Loopback authorization for feedback, Excel imports, and connected-table refreshes, and provider input validation for feedback.
 * [POS]: Keeps Bottega session credentials outside the Open Artifact pages.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Only local daemon requests and actual TCP peers are trusted.
import * as NodeSocket from "@effect/platform-node/NodeSocket";
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodeHttp from "node:http";
import * as NodeNet from "node:net";
import * as NodePath from "node:path";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import type * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Function from "effect/Function";
import * as Layer from "effect/Layer";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as Headers from "effect/http/Headers";
import * as HttpBody from "effect/http/HttpBody";
import * as HttpClient from "effect/http/HttpClient";
import * as Socket from "effect/socket/Socket";
import type { Frame, Page, Request } from "playwright-core";
import { ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  isOpenArtifactTypeId,
  OpenArtifactId,
  OpenArtifactLibraryError,
  type OpenArtifactTypeId,
  OpenArtifactTypeIdSchema,
  SpaceArtifactToolbarActionSchema,
  type SpaceArtifactToolbarAction,
  type SpaceArtifactToolbarConfig,
} from "@t3tools/contracts/bottega";
import { PROVIDER_SEND_TURN_MAX_INPUT_CHARS } from "@t3tools/contracts/chatAttachment";
import { expandAssistantCitationsForProvider } from "@t3tools/shared/assistantCitations";
import {
  buildSpaceArtifactToolbarRuntimeHelper,
  buildSpaceArtifactToolbarUpdateScript,
} from "@t3tools/shared/bottega/spaceArtifactToolbarScript";
import * as Schema from "effect/Schema";
import * as ServerConfig from "../config.ts";

const feedbackHeader = "x-bottega-artifact-feedback";
const budgetRequestMaxBytes = 8 * 1024 * 1024;
const shellAskPaths = new Set([
  "/api/open-artifacts.artifacts.ask",
  "/api/open-artifact.artifacts.ask",
]);
const editorSendPath =
  /^(\/([a-z-]+)\/[a-f0-9]{32}\/)(_api\/(?:agent\/send|comments\/send|sheet\/import|sheet\/send))$/;
const editorMountPath = /^\/([a-z-]+)\/[a-f0-9]{32}\//;
const heldFeedbackTtlMs = 10 * 60 * 1_000;
const heldFeedbackMaxEntries = 64;
const isArtifactId = Schema.is(OpenArtifactId);
const isThreadId = Schema.is(ThreadId);
const isSpaceToolbarAction = Schema.is(SpaceArtifactToolbarActionSchema);
const decodeEditorSession = Schema.decodeUnknownOption(
  Schema.Struct({
    artifact: Schema.Struct({ id: OpenArtifactId, type: OpenArtifactTypeIdSchema }),
    viewer: Schema.Struct({ role: Schema.String }),
  }),
);

function editorTarget(url: URL) {
  if (url.protocol !== "http:" || url.hostname !== "127.0.0.1" || !url.port) return;
  const parts = editorSendPath.exec(url.pathname);
  if (parts === null) return;
  const [, mount, type, action] = parts;
  if (
    !mount ||
    !isOpenArtifactTypeId(type) ||
    ((action === "_api/sheet/import" || action === "_api/sheet/send") && type !== "sheets")
  )
    return;
  return { mount, type, action };
}

function isSheetConnectedTableRefresh(request: Request) {
  try {
    const body: unknown = request.postDataJSON();
    return (
      typeof body === "object" &&
      body !== null &&
      "kind" in body &&
      body.kind === "refreshConnectedTable"
    );
  } catch {
    return false;
  }
}

function asksAboutArtifact(request: Request, artifactId: string) {
  try {
    const body: unknown = request.postDataJSON();
    if (typeof body !== "object" || body === null) return false;
    const requested =
      ("id" in body ? body.id : undefined) ?? ("url" in body ? body.url : undefined);
    return (
      requested === artifactId ||
      requested === `open-artifact://artifact/${artifactId}` ||
      requested === `open-artifacts://artifact/${artifactId}`
    );
  } catch {
    return false;
  }
}

function matches(actual: string | string[] | undefined, expected: string) {
  return (
    typeof actual === "string" &&
    Buffer.byteLength(actual) === Buffer.byteLength(expected) &&
    NodeCrypto.timingSafeEqual(Buffer.from(actual), Buffer.from(expected))
  );
}

export function isArtifactFeedbackOverBudget(text: string) {
  return expandAssistantCitationsForProvider(text).length > PROVIDER_SEND_TURN_MAX_INPUT_CHARS;
}

async function checkProviderBudget(
  request: NodeHttp.IncomingMessage,
  response: NodeHttp.ServerResponse,
  bridge: ArtifactInteractionBridge | null,
) {
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    if (!Buffer.isBuffer(chunk))
      throw new TypeError("The feedback budget expects a binary HTTP body.");
    bytes += chunk.length;
    if (bytes > budgetRequestMaxBytes) {
      request.resume();
      respondOverBudget(response);
      return;
    }
    chunks.push(chunk);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    response.writeHead(400).end();
    return;
  }
  let text: string;
  let session: ThreadId | undefined;
  let artifactId: typeof OpenArtifactId.Type | undefined;
  if (typeof parsed === "string") {
    text = parsed;
  } else if (
    typeof parsed === "object" &&
    parsed !== null &&
    "text" in parsed &&
    typeof parsed.text === "string"
  ) {
    text = parsed.text;
    const rawSession = "session" in parsed ? parsed.session : undefined;
    if (typeof rawSession === "string" && rawSession.length > 0 && isThreadId(rawSession)) {
      session = rawSession;
    }
    const rawArtifactId = "artifactId" in parsed ? parsed.artifactId : undefined;
    if (typeof rawArtifactId === "string" && isArtifactId(rawArtifactId)) {
      artifactId = rawArtifactId;
    }
  } else {
    response.writeHead(400).end();
    return;
  }
  if (isArtifactFeedbackOverBudget(text)) {
    respondOverBudget(response);
    return;
  }
  if (session !== undefined && bridge?.checkOwnerThread !== undefined) {
    const decision = await bridge.checkOwnerThread({
      threadId: session,
      ...(artifactId !== undefined ? { artifactId } : {}),
    });
    if (decision.action === "block") {
      response
        .writeHead(decision.status, { "Content-Type": "application/json" })
        .end(JSON.stringify(decision.body));
      return;
    }
  }
  response.writeHead(204).end();
}

function respondOverBudget(response: NodeHttp.ServerResponse) {
  response.writeHead(413, { "Content-Type": "application/json" }).end(
    JSON.stringify({
      message: `Feedback exceeds the agent's ${PROVIDER_SEND_TURN_MAX_INPUT_CHARS.toLocaleString("en-US")}-character limit after adding artifact details. Shorten it and try again.`,
    }),
  );
}

export type ArtifactPreviewSurfaceMode = "thread" | "space";

export type ArtifactSendDecision =
  | { readonly action: "forward"; readonly onForwarded?: () => void }
  | { readonly action: "block"; readonly status: number; readonly body: Record<string, unknown> };

export interface ArtifactInteractionBridge {
  readonly onAskAgent: (input: {
    readonly artifactId: typeof OpenArtifactId.Type;
    readonly sessionId: string | null;
  }) => void;
  readonly onToolbarAction?: (input: {
    readonly artifactId: typeof OpenArtifactId.Type;
    readonly tabId?: string | undefined;
    readonly action: SpaceArtifactToolbarAction;
    readonly sessionId: string | null;
  }) => void;
  readonly onToolbarReady?: (input: {
    readonly artifactId: typeof OpenArtifactId.Type;
    readonly tabId?: string | undefined;
    readonly sessionId: string | null;
  }) => void;
  readonly onToolbarError?: (input: {
    readonly artifactId: typeof OpenArtifactId.Type;
    readonly tabId?: string | undefined;
    readonly sessionId: string | null;
  }) => void;
  readonly inspectSend: (input: {
    readonly artifactId: typeof OpenArtifactId.Type;
    readonly mode: ArtifactPreviewSurfaceMode;
    readonly tabId?: string | undefined;
    readonly sourceThreadId?: ThreadId | undefined;
    readonly sessionId: string | null;
    readonly holdPendingRequest: () => string;
  }) => Promise<ArtifactSendDecision>;
  readonly checkOwnerThread?: (input: {
    readonly threadId: ThreadId;
    readonly artifactId?: typeof OpenArtifactId.Type | undefined;
  }) => Promise<ArtifactSendDecision>;
}

function sanitizeToolbarForMode(
  mode: ArtifactPreviewSurfaceMode,
  toolbar: SpaceArtifactToolbarConfig | null,
): SpaceArtifactToolbarConfig | null {
  if (!toolbar) return null;
  return mode === "thread" ? { ...toolbar, showBack: false, showMore: false } : toolbar;
}

export function artifactShellBridgeScript(
  mode: ArtifactPreviewSurfaceMode,
  initialSpaceToolbar: SpaceArtifactToolbarConfig | null = null,
): string {
  const styleRule =
    mode === "thread"
      ? '[data-bottega-ask-tool], [data-bottega-ask], [data-testid="ask-dock"], [data-testid="doc-foot-ask"], [data-bottega-hidden-ask], [data-bottega-hidden-inline-ask] { display: none !important; }'
      : '[data-bottega-ask], [data-testid="ask-dock"], [data-bottega-hidden-inline-ask] { display: none !important; }';
  return `(() => {
    const mode = ${JSON.stringify(mode)};
    const initialSpaceToolbar = ${JSON.stringify(sanitizeToolbarForMode(mode, initialSpaceToolbar))};
    const styleRule = ${JSON.stringify(styleRule)};
    const askLabelRe = /^(?:ask\\s+agent|询问\\s*agent|问\\s*agent)$/i;
    const isAskButton = (el) => {
      if (!(el instanceof Element)) return false;
      const target = el.closest('button, [role="button"], [role="menuitem"]');
      if (!target) return false;
      if (
        target.hasAttribute("data-bottega-ask-tool") ||
        target.getAttribute("data-testid") === "doc-foot-ask"
      ) {
        return true;
      }
      const aria = (target.getAttribute("aria-label") || "").trim();
      const text = (target.textContent || "").trim();
      return askLabelRe.test(aria) || askLabelRe.test(text);
    };
    const ensureStyle = () => {
      const host = document.head || document.documentElement;
      if (!host) return;
      if (document.querySelector('style[data-bottega-artifact-bridge-style]')) return;
      const style = document.createElement("style");
      style.setAttribute("data-bottega-artifact-bridge-style", mode);
      style.textContent = styleRule;
      host.appendChild(style);
    };
    const hideInlineAsk = (root) => {
      if (!(root instanceof Element || root instanceof Document)) return;
      if (
        root instanceof Element &&
        root.matches('[data-testid="ask-dock"], [data-bottega-ask]')
      ) {
        root.setAttribute("data-bottega-hidden-inline-ask", "");
      }
      const docks = root.querySelectorAll('[data-testid="ask-dock"], [data-bottega-ask]');
      for (const dock of docks) {
        dock.setAttribute("data-bottega-hidden-inline-ask", "");
      }
      const inputs = [];
      if (
        root instanceof Element &&
        root.matches("input[placeholder], textarea[placeholder]")
      ) {
        inputs.push(root);
      }
      for (const input of root.querySelectorAll("input[placeholder], textarea[placeholder]")) {
        inputs.push(input);
      }
      for (const input of inputs) {
        const placeholder = (input.getAttribute("placeholder") || "").trim();
        if (/^ask\\s+agent\\b/i.test(placeholder)) {
          const container =
            input.closest('[data-testid="ask-dock"]') ||
            input.closest("form") ||
            input.parentElement?.parentElement;
          if (container instanceof HTMLElement) {
            container.setAttribute("data-bottega-hidden-inline-ask", "");
          }
        }
      }
    };
    const hideAskButtons = (root) => {
      if (!(root instanceof Element || root instanceof Document)) return;
      if (root instanceof Element && isAskButton(root)) {
        root.setAttribute("data-bottega-hidden-ask", "");
      }
      const controls = root.querySelectorAll('button, [role="button"], [role="menuitem"]');
      for (const control of controls) {
        if (isAskButton(control)) {
          control.setAttribute("data-bottega-hidden-ask", "");
        }
      }
    };
    const bridgeInstalledSymbol = Symbol.for("__bottegaArtifactServerBridgeInstalled");
    const alreadyInstalled = Boolean(globalThis[bridgeInstalledSymbol]);
    globalThis[bridgeInstalledSymbol] = true;
    if (mode === "space" && !alreadyInstalled) {
      // Space / pinned full-page mode: keep the canvas toolbar Ask agent button visible and route clicks to Bottega's 3rd-column Chat flow.
      document.addEventListener(
        "click",
        (event) => {
          const target = event.target;
          if (!(target instanceof Element)) return;
          if (!isAskButton(target)) return;
          const trigger = globalThis.__bottegaSpaceAskAgent;
          if (typeof trigger !== "function") return;
          event.preventDefault();
          event.stopPropagation();
          if (typeof event.stopImmediatePropagation === "function") {
            event.stopImmediatePropagation();
          }
          void trigger();
        },
        true,
      );
    }
    ${buildSpaceArtifactToolbarRuntimeHelper()}
    const spaceToolbarController =
      window === window.top ? ensureSpaceToolbarController() : null;
    const applyDomRules = (root) => {
      try {
        ensureStyle();
        hideInlineAsk(root);
        if (mode === "thread") hideAskButtons(root);
        if (spaceToolbarController) spaceToolbarController.reapply();
      } catch {}
    };
    const start = () => {
      if (spaceToolbarController) {
        spaceToolbarController.sync(
          initialSpaceToolbar,
          (action) => {
            if (mode !== "space" && action !== "card_close") return;
            const trigger = globalThis.__bottegaSpaceToolbarAction;
            if (typeof trigger === "function") void trigger(action);
          },
          "server",
        );
        if (mode === "space" && typeof spaceToolbarController.setLifecycleListener === "function") {
          spaceToolbarController.setLifecycleListener("server", (status) => {
            const trigger =
              status === "error"
                ? globalThis.__bottegaSpaceToolbarError
                : globalThis.__bottegaSpaceToolbarReady;
            if (typeof trigger === "function") void trigger();
          });
        }
      }
      applyDomRules(document);
      if (alreadyInstalled) return;
      const observeTarget = document.body || document.documentElement;
      if (!observeTarget) return;
      new MutationObserver((records) => {
        let shouldReapplyToolbar = false;
        for (const record of records) {
          if (record.type === "attributes") {
            if (
              record.target instanceof Element &&
              (record.target.id === "oa-preboot" || record.target.id === "oa-preboot-error")
            ) {
              shouldReapplyToolbar = true;
            }
            continue;
          }
          for (const added of record.addedNodes) {
            if (
              added instanceof Element &&
              !added.hasAttribute("data-bottega-space-back-wrap") &&
              !added.hasAttribute("data-bottega-space-more-wrap") &&
              !added.hasAttribute("data-bottega-space-more-menu")
            ) {
              applyDomRules(added);
            }
          }
          for (const removed of record.removedNodes) {
            if (removed instanceof Element && removed.id === "oa-preboot") {
              shouldReapplyToolbar = true;
            }
          }
        }
        if (shouldReapplyToolbar && spaceToolbarController) {
          spaceToolbarController.reapply();
        }
      }).observe(observeTarget, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["hidden", "style"],
      });
    };
    ensureStyle();
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", start, { once: true });
    } else {
      start();
    }
  })();`;
}

export class FeedbackAuthorization extends Context.Service<
  FeedbackAuthorization,
  {
    readonly daemonEnv: Readonly<Record<string, string>>;
    readonly setBridge: (bridge: ArtifactInteractionBridge | null) => void;
    readonly replayPendingRequest: (input: {
      readonly feedbackRecipient?: string | undefined;
      readonly pendingRequestId: string;
      readonly artifactId: typeof OpenArtifactId.Type;
      readonly sessionId?: string | undefined;
    }) => Effect.Effect<boolean>;
    readonly registerSpaceToolbar: (input: {
      readonly artifactId: typeof OpenArtifactId.Type;
      readonly tabId: string;
      readonly spaceToolbar: SpaceArtifactToolbarConfig | null;
      readonly ownerSessionId?: string | null | undefined;
    }) => void;
    readonly registerThreadToolbar: (input: {
      readonly url: string;
      readonly tabId: string;
    }) => void;
    readonly clearSpaceToolbar: (input: {
      readonly artifactId: typeof OpenArtifactId.Type;
      readonly tabId: string;
    }) => void;
    readonly clearThreadToolbar: (tabId: string) => void;
    readonly syncThreadToolbarController: (input: {
      readonly tabId: string;
      readonly controllerSessionId: string | null;
      readonly controllerViewerId: string | null;
      readonly controlGeneration: number;
    }) => void;
    readonly setSpaceToolbar: (input: {
      readonly artifactId: typeof OpenArtifactId.Type;
      readonly tabId: string;
      readonly spaceToolbar: SpaceArtifactToolbarConfig | null;
      readonly callerSessionId?: string | null | undefined;
      readonly controlGeneration?: number | undefined;
    }) => Effect.Effect<void, OpenArtifactLibraryError>;
    readonly guardStream: (
      page: Page,
      shell: URL,
      canSend: () => boolean | Promise<boolean>,
      options?: {
        readonly mode: ArtifactPreviewSurfaceMode;
        readonly tabId?: string | undefined;
        readonly sourceThreadId?: ThreadId | undefined;
        readonly resolveSessionId?: () => Promise<string | null> | string | null;
        readonly resolveNavigationSessionId?: () => Promise<string | null> | string | null;
        readonly resolveControlGeneration?: () => number;
        readonly onToolbarReady?: () => void;
      },
    ) => Promise<void>;
    readonly tunnelSocket: (port: number, timeout: Duration.Input) => Effect.Effect<Socket.Socket>;
  }
>()("bottega/openArtifact/FeedbackAuthorization") {}

const make = Effect.gen(function* () {
  const clock = yield* Clock.Clock;
  const config = yield* ServerConfig.ServerConfig;
  const http = yield* HttpClient.HttpClient;
  const run = Effect.runPromiseWith(yield* Effect.context<never>());
  const servers = NodePath.join(config.baseDir, "open-artifact", "servers");
  const daemonKey = NodeCrypto.randomBytes(32).toString("hex");
  const streamKey = NodeCrypto.randomBytes(32).toString("hex");
  const tunnel = new Map<string, NodeNet.Socket>();
  const heldRequests = new Map<
    string,
    {
      readonly url: string;
      readonly headers: Record<string, string>;
      readonly body: Uint8Array;
      readonly artifactId: typeof OpenArtifactId.Type;
      readonly sessionId: string | null;
      readonly createdAt: number;
      inFlight: boolean;
    }
  >();
  let bridge: ArtifactInteractionBridge | null = null;
  const spaceToolbars = new Map<
    string,
    {
      readonly tabId: string;
      page?: Page | undefined;
      shell?: URL | undefined;
      mode?: ArtifactPreviewSurfaceMode | undefined;
      toolbar: SpaceArtifactToolbarConfig | null;
      ownerSessionId?: string | null | undefined;
      ownerControlGeneration?: number | undefined;
      controllerSessionId?: string | null | undefined;
      controllerViewerId?: string | null | undefined;
      controlGeneration?: number | undefined;
      resolveControllerSessionId?: (() => Promise<string | null> | string | null) | undefined;
      resolveControlGeneration?: (() => number) | undefined;
    }
  >();
  const spacePageKey = (artifactId: string, tabId: string) => `${artifactId}:${tabId}`;
  const extractLoopbackArtifactId = (url: string): string | null => {
    const parsed = URL.parse(url);
    if (
      !parsed ||
      parsed.protocol !== "http:" ||
      parsed.hostname !== "127.0.0.1" ||
      !parsed.port ||
      !parsed.pathname.startsWith("/a/")
    ) {
      return null;
    }
    const artifactId = parsed.pathname.slice("/a/".length);
    return isArtifactId(artifactId) ? artifactId : null;
  };
  const pushToolbarToPage = async (
    page: Page,
    shell: URL,
    mode: ArtifactPreviewSurfaceMode,
    toolbar: SpaceArtifactToolbarConfig | null,
    strict: boolean,
  ): Promise<void> => {
    const effectiveToolbar = sanitizeToolbarForMode(mode, toolbar);
    if (typeof page.isClosed === "function" && page.isClosed()) {
      if (strict) throw new Error("Preview page is closed.");
      return;
    }
    const active = URL.parse(page.url());
    if (active?.origin !== shell.origin || active.pathname !== shell.pathname) {
      return;
    }
    const mainFrame = typeof page.mainFrame === "function" ? page.mainFrame() : null;
    if (!mainFrame || typeof mainFrame.evaluate !== "function") {
      if (strict) throw new Error("Preview main frame is unavailable.");
      return;
    }
    const updateAndCheck = `(() => {
      if (window !== window.top) return true;
      if (!globalThis[Symbol.for("__bottegaSpaceToolbar")]) return false;
      ${buildSpaceArtifactToolbarUpdateScript(effectiveToolbar)}
      return true;
    })()`;
    try {
      const updated = await mainFrame.evaluate(updateAndCheck);
      if (updated === false) {
        await mainFrame.evaluate(artifactShellBridgeScript(mode, effectiveToolbar));
      }
    } catch (error) {
      if (strict) throw error;
    }
  };
  const pruneHeldRequests = (now: number) => {
    for (const [id, entry] of heldRequests) {
      if (now - entry.createdAt > heldFeedbackTtlMs) {
        heldRequests.delete(id);
      }
    }
    while (heldRequests.size >= heldFeedbackMaxEntries) {
      const oldest = heldRequests.keys().next().value;
      if (oldest === undefined) break;
      heldRequests.delete(oldest);
    }
  };
  const server = yield* Effect.acquireRelease(
    Effect.sync(() =>
      NodeHttp.createServer({ requestTimeout: 5_000 }, (request, response) => {
        if (
          request.method !== "POST" ||
          !matches(request.headers.authorization, `Bearer ${daemonKey}`)
        ) {
          request.resume();
          response.writeHead(403).end();
          return;
        }
        if (request.url === "/budget") {
          void checkProviderBudget(request, response, bridge).catch(() => response.destroy());
          return;
        }
        request.resume();
        const socket = request.url === undefined ? undefined : tunnel.get(request.url);
        const allowed =
          matches(request.headers[feedbackHeader], streamKey) ||
          (socket !== undefined && !socket.destroyed);
        response.writeHead(allowed ? 204 : 403).end();
      }),
    ),
    (server) =>
      Effect.sync(() => {
        server.close();
        server.closeAllConnections();
      }),
  );
  const port = yield* Effect.promise(
    () =>
      new Promise<number>((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", () => {
          server.off("error", reject);
          const address = server.address();
          if (address && typeof address !== "string") resolve(address.port);
          else reject(new Error("Artifact feedback listener has no TCP port."));
        });
      }),
  );

  const tunnelSocket: FeedbackAuthorization["Service"]["tunnelSocket"] = (port, timeout) =>
    NodeSocket.fromDuplex(
      Effect.gen(function* () {
        const socket = yield* Effect.acquireRelease(
          Effect.sync(() => NodeNet.createConnection({ host: "127.0.0.1", port })),
          (socket) => Effect.sync(() => socket.destroy()),
        );
        return yield* Effect.callback<NodeNet.Socket, Socket.SocketError>((resume) => {
          socket.once("connect", () => {
            const key = `/${socket.localPort}/${socket.remotePort}`;
            tunnel.set(key, socket);
            socket.once("close", () => {
              if (tunnel.get(key) === socket) tunnel.delete(key);
            });
            resume(Effect.succeed(socket));
          });
          socket.on("error", (cause) =>
            resume(
              Effect.fail(
                new Socket.SocketError({
                  reason: new Socket.SocketOpenError({ kind: "Unknown", cause }),
                }),
              ),
            ),
          );
        });
      }),
      { openTimeout: timeout },
    );

  // A native preview can forward its own POST without access to the browser's cookie store.
  const forwardFeedbackPayload = Effect.fn("FeedbackAuthorization.forwardFeedbackPayload")(
    function* (url: string, headers: Record<string, string>, body: Uint8Array) {
      const response = yield* http.post(url, {
        headers: { ...headers, [feedbackHeader]: streamKey },
        body: HttpBody.uint8Array(body, headers["content-type"]),
      });
      return {
        status: response.status,
        // The HTTP client decodes the body before Chromium receives it.
        headers: Headers.removeMany(response.headers, ["content-encoding", "content-length"]),
        body: Buffer.from(yield* response.arrayBuffer),
      };
    },
    Effect.provideService(FetchHttpClient.RequestInit, { redirect: "error" }),
    Effect.timeout("30 seconds"),
  );
  const forwardFeedback = (request: Request, headers: Record<string, string>) =>
    forwardFeedbackPayload(
      request.url(),
      headers,
      Uint8Array.from(request.postDataBuffer() ?? Buffer.alloc(0)),
    );
  const replayPendingRequest: FeedbackAuthorization["Service"]["replayPendingRequest"] = Effect.fn(
    "FeedbackAuthorization.replayPendingRequest",
  )(function* ({ pendingRequestId, artifactId, sessionId, feedbackRecipient }) {
    const now = yield* Clock.currentTimeMillis;
    pruneHeldRequests(now);
    const entry = heldRequests.get(pendingRequestId);
    if (!entry || entry.inFlight) return false;
    if (entry.artifactId !== artifactId) return false;
    if (entry.sessionId !== null && entry.sessionId !== sessionId) {
      return false;
    }
    entry.inFlight = true;
    const headers = feedbackRecipient
      ? { ...entry.headers, "x-bottega-recipient": feedbackRecipient }
      : entry.headers;
    const response = yield* forwardFeedbackPayload(entry.url, headers, entry.body).pipe(
      Effect.orElseSucceed(() => null),
      Effect.ensuring(
        Effect.sync(() => {
          entry.inFlight = false;
        }),
      ),
    );
    const delivered = response !== null && response.status >= 200 && response.status < 300;
    if (delivered) {
      heldRequests.delete(pendingRequestId);
    }
    return delivered;
  });
  const verifyEditorSession = Effect.fn("FeedbackAuthorization.verifyEditorSession")(
    function* (
      editor: URL,
      artifactId: string,
      type: OpenArtifactTypeId,
      cookie: string | undefined,
    ) {
      const response = yield* http.get(new URL("_api/session", editor), {
        headers: cookie === undefined ? {} : { cookie },
      });
      if (response.status !== 200) return false;
      const session = decodeEditorSession(yield* response.json);
      if (session._tag === "None") return false;
      const matchesArtifact =
        session.value.artifact.id === artifactId && session.value.artifact.type === type;
      yield* Effect.annotateCurrentSpan({
        "open_artifact.feedback.artifact_matches": matchesArtifact,
        "open_artifact.feedback.viewer.role": session.value.viewer.role,
      });
      return matchesArtifact && session.value.viewer.role === "owner";
    },
    Effect.provideService(FetchHttpClient.RequestInit, { redirect: "error" }),
    Effect.timeout("5 seconds"),
  );

  return FeedbackAuthorization.of({
    daemonEnv: {
      OPEN_ARTIFACT_BOTTEGA_FEEDBACK_URL: `http://127.0.0.1:${port}`,
      OPEN_ARTIFACT_BOTTEGA_FEEDBACK_KEY: daemonKey,
    },
    setBridge(nextBridge) {
      bridge = nextBridge;
    },
    registerSpaceToolbar({ artifactId, tabId, spaceToolbar, ownerSessionId }) {
      const key = spacePageKey(artifactId, tabId);
      const existing = spaceToolbars.get(key);
      if (existing) {
        existing.toolbar = spaceToolbar;
        if (ownerSessionId !== undefined) {
          existing.ownerSessionId = ownerSessionId;
        }
      } else {
        spaceToolbars.set(key, {
          tabId,
          toolbar: spaceToolbar,
          ...(ownerSessionId !== undefined ? { ownerSessionId } : {}),
        });
      }
    },
    registerThreadToolbar({ url, tabId }) {
      const artifactId = extractLoopbackArtifactId(url);
      if (!artifactId) return;
      const key = spacePageKey(artifactId, tabId);
      if (spaceToolbars.has(key)) return;
      spaceToolbars.set(key, {
        tabId,
        mode: "thread",
        toolbar: null,
      });
    },
    clearSpaceToolbar({ artifactId, tabId }) {
      spaceToolbars.delete(spacePageKey(artifactId, tabId));
    },
    clearThreadToolbar(tabId) {
      for (const [key, entry] of spaceToolbars) {
        if (entry.tabId === tabId && entry.mode === "thread") {
          spaceToolbars.delete(key);
        }
      }
    },
    syncThreadToolbarController({
      tabId,
      controllerSessionId,
      controllerViewerId,
      controlGeneration,
    }) {
      for (const entry of spaceToolbars.values()) {
        if (entry.tabId !== tabId || entry.mode !== "thread") continue;
        const previousViewerId = entry.controllerViewerId;
        const previousSessionId = entry.controllerSessionId;
        const previousGeneration = entry.controlGeneration;
        entry.controllerSessionId = controllerSessionId;
        entry.controllerViewerId = controllerViewerId;
        entry.controlGeneration = controlGeneration;
        const controllerChanged =
          (previousViewerId !== undefined && previousViewerId !== controllerViewerId) ||
          (previousSessionId !== undefined && previousSessionId !== controllerSessionId) ||
          (previousGeneration !== undefined && previousGeneration !== controlGeneration) ||
          (entry.ownerControlGeneration !== undefined &&
            entry.ownerControlGeneration !== controlGeneration) ||
          (entry.ownerSessionId !== undefined && entry.ownerSessionId !== controllerSessionId);
        if (controllerChanged && entry.toolbar !== null) {
          entry.toolbar = null;
          entry.ownerSessionId = undefined;
          entry.ownerControlGeneration = undefined;
          if (entry.page && entry.shell) {
            void pushToolbarToPage(entry.page, entry.shell, "thread", null, false);
          }
        }
      }
    },
    setSpaceToolbar: Effect.fn("FeedbackAuthorization.setSpaceToolbar")(function* ({
      artifactId,
      tabId,
      spaceToolbar,
      callerSessionId,
      controlGeneration,
    }) {
      const key = spacePageKey(artifactId, tabId);
      const existing = spaceToolbars.get(key);
      if (!existing) {
        return yield* new OpenArtifactLibraryError({
          code: "not_found",
          message: "Artifact preview session is not active.",
        });
      }
      const effectiveMode: ArtifactPreviewSurfaceMode = existing.mode ?? "space";
      const sanitizedToolbar = sanitizeToolbarForMode(effectiveMode, spaceToolbar);
      if (effectiveMode === "thread" && callerSessionId !== undefined) {
        const currentGenerationBefore =
          existing.resolveControlGeneration?.() ?? existing.controlGeneration;
        const activeControllerSessionId = existing.resolveControllerSessionId
          ? yield* Effect.promise(() => Promise.resolve(existing.resolveControllerSessionId!()))
          : (existing.controllerSessionId ?? null);
        const currentGenerationAfter =
          existing.resolveControlGeneration?.() ?? existing.controlGeneration;
        const generationChangedDuringLookup =
          currentGenerationBefore !== undefined &&
          currentGenerationAfter !== undefined &&
          currentGenerationBefore !== currentGenerationAfter;
        const generationMismatch =
          controlGeneration !== undefined &&
          currentGenerationAfter !== undefined &&
          controlGeneration !== currentGenerationAfter;
        const isAuthorizedController =
          activeControllerSessionId !== null &&
          callerSessionId === activeControllerSessionId &&
          !generationChangedDuringLookup &&
          !generationMismatch;
        if (sanitizedToolbar !== null) {
          if (!isAuthorizedController) {
            return yield* new OpenArtifactLibraryError({
              code: "invalid_request",
              message: "Only the controlling viewer can update the artifact toolbar.",
            });
          }
          existing.ownerSessionId = callerSessionId;
          existing.ownerControlGeneration = currentGenerationAfter;
        } else {
          if (
            !isAuthorizedController ||
            (existing.ownerSessionId !== undefined &&
              existing.ownerSessionId !== callerSessionId) ||
            (existing.ownerControlGeneration !== undefined &&
              currentGenerationAfter !== undefined &&
              existing.ownerControlGeneration !== currentGenerationAfter)
          ) {
            return;
          }
          existing.ownerSessionId = undefined;
          existing.ownerControlGeneration = undefined;
        }
      }
      existing.toolbar = sanitizedToolbar;
      if (!existing.page || !existing.shell) {
        return;
      }
      const targetPage = existing.page;
      const targetShell = existing.shell;
      yield* Effect.tryPromise({
        try: () =>
          pushToolbarToPage(targetPage, targetShell, effectiveMode, sanitizedToolbar, true),
        catch: () =>
          new OpenArtifactLibraryError({
            code: "unavailable",
            message: "Could not update the artifact toolbar.",
          }),
      });
    }),
    replayPendingRequest,
    async guardStream(page, shell, canSend, options) {
      const artifactId = shell.pathname.slice("/a/".length);
      if (
        shell.protocol !== "http:" ||
        shell.hostname !== "127.0.0.1" ||
        !shell.port ||
        !shell.pathname.startsWith("/a/") ||
        !isArtifactId(artifactId)
      )
        return;
      const mode: ArtifactPreviewSurfaceMode = options?.mode ?? "thread";
      const resolveAuthorizedShell = async (): Promise<{
        readonly sessionId: string | null;
      } | null> => {
        // Resolve authorization and viewer session atomically when resolveSessionId is supplied
        // so control changes cannot yield an authorized shell with a null session.
        let sessionId: string | null = null;
        if (options?.resolveSessionId) {
          sessionId = await options.resolveSessionId();
          if (sessionId === null) return null;
        } else if (!(await canSend())) {
          return null;
        }
        const active = URL.parse(page.url());
        if (active?.origin !== shell.origin || active.pathname !== shell.pathname) return null;
        return { sessionId };
      };
      const isVerifiedAskFrame = async (frame: Frame | undefined): Promise<boolean> => {
        if (!frame) return false;
        const main = page.mainFrame();
        if (frame === main) return true;
        if (frame.parentFrame() !== main) return false;
        const frameUrl = URL.parse(frame.url());
        if (
          !frameUrl ||
          frameUrl.protocol !== "http:" ||
          frameUrl.hostname !== "127.0.0.1" ||
          !frameUrl.port
        ) {
          return false;
        }
        const mountMatch = editorMountPath.exec(frameUrl.pathname);
        const type = mountMatch?.[1];
        if (!type || !isOpenArtifactTypeId(type)) return false;
        const state = await NodeFSP.readFile(NodePath.join(servers, `${type}.json`), "utf8")
          .then((contents) => JSON.parse(contents) as { url?: string })
          .catch(() => undefined);
        return URL.parse(state?.url ?? "")?.origin === frameUrl.origin;
      };
      const resolveNavigationShell = async (): Promise<{
        readonly sessionId: string | null;
      } | null> => {
        const resolver = options?.resolveNavigationSessionId ?? options?.resolveSessionId;
        let sessionId: string | null = null;
        if (resolver) {
          sessionId = await resolver();
          if (sessionId === null) return null;
        } else if (!(await canSend())) {
          return null;
        }
        const active = URL.parse(page.url());
        if (active?.origin !== shell.origin || active.pathname !== shell.pathname) return null;
        return { sessionId };
      };
      const spaceKey =
        mode === "space" && options?.tabId ? spacePageKey(artifactId, options.tabId) : null;
      const toolbarKey = options?.tabId ? spacePageKey(artifactId, options.tabId) : null;
      const existingEntry = toolbarKey ? spaceToolbars.get(toolbarKey) : undefined;
      const initialSpaceToolbar = sanitizeToolbarForMode(mode, existingEntry?.toolbar ?? null);
      if (toolbarKey && options?.tabId) {
        const entry = existingEntry ?? { tabId: options.tabId, toolbar: initialSpaceToolbar };
        entry.page = page;
        entry.shell = shell;
        entry.mode = mode;
        entry.toolbar = sanitizeToolbarForMode(mode, entry.toolbar);
        const controllerResolver = options.resolveNavigationSessionId ?? options.resolveSessionId;
        if (controllerResolver) {
          entry.resolveControllerSessionId = controllerResolver;
        }
        if (options.resolveControlGeneration) {
          entry.resolveControlGeneration = options.resolveControlGeneration;
          entry.controlGeneration = options.resolveControlGeneration();
        }
        spaceToolbars.set(toolbarKey, entry);
        if (typeof page.on === "function") {
          page.on("domcontentloaded", () => {
            void pushToolbarToPage(
              page,
              shell,
              entry.mode ?? mode,
              sanitizeToolbarForMode(entry.mode ?? mode, entry.toolbar),
              false,
            );
          });
        }
        if (typeof page.once === "function") {
          page.once("close", () => {
            const current = spaceToolbars.get(toolbarKey);
            if (current && current.page === page) {
              if (mode === "thread") {
                spaceToolbars.delete(toolbarKey);
              } else {
                current.page = undefined;
                current.shell = undefined;
              }
            }
          });
        }
      }
      if (typeof page.addInitScript === "function") {
        if ((mode === "space" || toolbarKey !== null) && typeof page.exposeBinding === "function") {
          if (mode === "space") {
            await page
              .exposeBinding("__bottegaSpaceAskAgent", async (source) => {
                const authorized = await resolveAuthorizedShell();
                if (!authorized) return;
                if (!(await isVerifiedAskFrame(source?.frame))) return;
                bridge?.onAskAgent({ artifactId, sessionId: authorized.sessionId });
              })
              .catch(Function.constVoid);
          }
          await page
            .exposeBinding("__bottegaSpaceToolbarAction", async (source, rawAction: unknown) => {
              if (!isSpaceToolbarAction(rawAction)) return;
              if (source?.frame !== page.mainFrame()) return;
              if (rawAction === "card_close") {
                const toolbar = toolbarKey
                  ? (spaceToolbars.get(toolbarKey)?.toolbar ?? null)
                  : null;
                if (!toolbar?.labels.closeCard) return;
                const authorized = await resolveNavigationShell();
                if (!authorized) return;
                bridge?.onToolbarAction?.({
                  artifactId,
                  ...(options?.tabId ? { tabId: options.tabId } : {}),
                  action: rawAction,
                  sessionId: authorized.sessionId,
                });
                return;
              }
              if (mode !== "space") return;
              const toolbar = spaceKey ? (spaceToolbars.get(spaceKey)?.toolbar ?? null) : null;
              if (spaceKey) {
                if (!toolbar) return;
                if (rawAction === "space_back" ? !toolbar.showBack : !toolbar.showMore) return;
              }
              const authorized =
                rawAction === "space_back"
                  ? await resolveNavigationShell()
                  : await resolveAuthorizedShell();
              if (!authorized) return;
              bridge?.onToolbarAction?.({
                artifactId,
                ...(options?.tabId ? { tabId: options.tabId } : {}),
                action: rawAction,
                sessionId: authorized.sessionId,
              });
            })
            .catch(Function.constVoid);
          if (mode === "space") {
            await page
              .exposeBinding("__bottegaSpaceToolbarReady", async (source) => {
                if (source?.frame !== page.mainFrame()) return;
                const active = URL.parse(page.url());
                if (active?.origin !== shell.origin || active.pathname !== shell.pathname) return;
                options?.onToolbarReady?.();
                const authorized = await resolveNavigationShell();
                const sessionId =
                  authorized?.sessionId ??
                  (spaceKey ? (spaceToolbars.get(spaceKey)?.ownerSessionId ?? null) : null);
                bridge?.onToolbarReady?.({
                  artifactId,
                  ...(options?.tabId ? { tabId: options.tabId } : {}),
                  sessionId,
                });
              })
              .catch(Function.constVoid);
            await page
              .exposeBinding("__bottegaSpaceToolbarError", async (source) => {
                if (source?.frame !== page.mainFrame()) return;
                const active = URL.parse(page.url());
                if (active?.origin !== shell.origin || active.pathname !== shell.pathname) return;
                const authorized = await resolveNavigationShell();
                const sessionId =
                  authorized?.sessionId ??
                  (spaceKey ? (spaceToolbars.get(spaceKey)?.ownerSessionId ?? null) : null);
                bridge?.onToolbarError?.({
                  artifactId,
                  ...(options?.tabId ? { tabId: options.tabId } : {}),
                  sessionId,
                });
              })
              .catch(Function.constVoid);
          }
        }
        await page
          .addInitScript(artifactShellBridgeScript(mode, initialSpaceToolbar))
          .catch(Function.constVoid);
        // An already-loaded server-owned Electron page missed future addInitScript/domcontentloaded hooks,
        // so initialize the current verified Shell document immediately and idempotently.
        const activeOnAttach = URL.parse(page.url());
        if (
          activeOnAttach?.origin === shell.origin &&
          activeOnAttach.pathname === shell.pathname &&
          !(typeof page.isClosed === "function" && page.isClosed())
        ) {
          const mainFrame = typeof page.mainFrame === "function" ? page.mainFrame() : null;
          if (mainFrame && typeof mainFrame.evaluate === "function") {
            const latestToolbar = sanitizeToolbarForMode(
              mode,
              toolbarKey
                ? (spaceToolbars.get(toolbarKey)?.toolbar ?? initialSpaceToolbar)
                : initialSpaceToolbar,
            );
            await mainFrame
              .evaluate(artifactShellBridgeScript(mode, latestToolbar))
              .catch(Function.constVoid);
          }
        }
      }
      const canSendFromShell = async () => (await resolveAuthorizedShell()) !== null;
      const shellAsk = (destination: URL) =>
        destination.origin === shell.origin && shellAskPaths.has(destination.pathname);
      await page.route(
        (url) => shellAsk(url) || editorTarget(url) !== undefined,
        async (route) => {
          const request = route.request();
          try {
            if (request.method() !== "POST") return route.continue();
            const destination = new URL(request.url());
            const isShellAsk = shellAsk(destination);
            const target = isShellAsk ? undefined : editorTarget(destination);
            if (!isShellAsk && !target) return route.continue();
            if (target?.action === "_api/sheet/send" && !isSheetConnectedTableRefresh(request)) {
              return route.continue();
            }
            if (!(await canSendFromShell())) return route.continue();
            const main = page.mainFrame();
            const frame = request.frame();
            const headers = await request.allHeaders();
            if (isShellAsk) {
              if (!(await canSendFromShell())) return route.continue();
              if (frame !== main || !asksAboutArtifact(request, artifactId))
                return route.continue();
            } else {
              if (!target) return route.continue();
              if (frame !== main && frame.parentFrame() !== main) return route.continue();
              const state = await NodeFSP.readFile(
                NodePath.join(servers, `${target.type}.json`),
                "utf8",
              )
                .then((contents) => JSON.parse(contents) as { url?: string })
                .catch(() => undefined);
              if (URL.parse(state?.url ?? "")?.origin !== destination.origin)
                return route.continue();
              // The Shell also submits editor requests. Its direct mount must match the target.
              const frames = frame === main ? main.childFrames() : [frame];
              const editor = frames
                .map((child) => URL.parse(child.url()))
                .find(
                  (address) =>
                    address?.origin === destination.origin && address.pathname === target.mount,
                );
              if (!editor) return route.continue();
              if (
                !(await run(verifyEditorSession(editor, artifactId, target.type, headers.cookie)))
              )
                return route.continue();
            }
            const authorized = await resolveAuthorizedShell();
            if (!authorized) return route.continue();
            const isFeedbackSend =
              isShellAsk ||
              target?.action === "_api/agent/send" ||
              target?.action === "_api/comments/send";
            let onForwarded: (() => void) | undefined;
            if (isFeedbackSend && bridge !== null) {
              const decision = await bridge.inspectSend({
                artifactId,
                mode,
                tabId: options?.tabId,
                sourceThreadId: options?.sourceThreadId,
                sessionId: authorized.sessionId,
                holdPendingRequest: () => {
                  const now = clock.currentTimeMillisUnsafe();
                  pruneHeldRequests(now);
                  const pendingRequestId = NodeCrypto.randomUUID();
                  heldRequests.set(pendingRequestId, {
                    url: request.url(),
                    headers: { ...headers },
                    body: Uint8Array.from(request.postDataBuffer() ?? Buffer.alloc(0)),
                    artifactId,
                    sessionId: authorized.sessionId,
                    createdAt: now,
                    inFlight: false,
                  });
                  return pendingRequestId;
                },
              });
              if (decision.action === "block") {
                await route.fulfill({
                  status: decision.status,
                  headers: { "content-type": "application/json" },
                  body: Buffer.from(JSON.stringify(decision.body)),
                });
                return;
              }
              onForwarded = decision.onForwarded;
            }
            const response = await run(forwardFeedback(request, headers));
            await route.fulfill(response);
            if (response.status >= 200 && response.status < 300) {
              onForwarded?.();
            }
          } catch {
            await route.abort("failed").catch(Function.constVoid);
          }
        },
      );
    },
    tunnelSocket,
  });
});

export const layer = Layer.effect(FeedbackAuthorization, make);
