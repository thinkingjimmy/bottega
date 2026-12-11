/**
 * [INPUT]: The preview controller's intercepted request, the server HTTP client, or a scoped desktop tunnel socket.
 * [OUTPUT]: Loopback authorization for feedback, Excel imports, and connected-table refreshes, and provider input validation for feedback.
 * [POS]: Keeps Bottega session credentials outside the Open Artifact pages.
 * [PROTOCOL]: Update this header when making changes.
 */

// @effect-diagnostics nodeBuiltinImport:off -- Only local daemon requests and actual TCP peers are trusted.
import * as NodeSocket from "@effect/platform-node/NodeSocket";
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodeHttp from "node:http";
import * as NodeNet from "node:net";
import * as NodePath from "node:path";
import * as Context from "effect/Context";
import type * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import { constVoid } from "effect/Function";
import * as Layer from "effect/Layer";
import { FetchHttpClient, Headers, HttpBody, HttpClient } from "effect/http";
import * as Socket from "effect/socket/Socket";
import type { Page, Request } from "playwright-core";
import {
  isOpenArtifactTypeId,
  OpenArtifactId,
  type OpenArtifactTypeId,
  OpenArtifactTypeIdSchema,
  PROVIDER_SEND_TURN_MAX_INPUT_CHARS,
} from "@t3tools/contracts";
import { expandAssistantCitationsForProvider } from "@t3tools/shared/assistantCitations";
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
const isArtifactId = Schema.is(OpenArtifactId);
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
  let text: unknown;
  try {
    text = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    response.writeHead(400).end();
    return;
  }
  if (typeof text !== "string") {
    response.writeHead(400).end();
    return;
  }
  if (isArtifactFeedbackOverBudget(text)) {
    respondOverBudget(response);
    return;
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

export class FeedbackAuthorization extends Context.Service<
  FeedbackAuthorization,
  {
    readonly daemonEnv: Readonly<Record<string, string>>;
    readonly guardStream: (
      page: Page,
      shell: URL,
      canSend: () => boolean | Promise<boolean>,
    ) => Promise<void>;
    readonly tunnelSocket: (port: number, timeout: Duration.Input) => Effect.Effect<Socket.Socket>;
  }
>()("bottega/openArtifact/FeedbackAuthorization") {}

const make = Effect.gen(function* () {
  const config = yield* ServerConfig.ServerConfig;
  const http = yield* HttpClient.HttpClient;
  const run = Effect.runPromiseWith(yield* Effect.context<never>());
  const servers = NodePath.join(config.baseDir, "open-artifact", "servers");
  const daemonKey = NodeCrypto.randomBytes(32).toString("hex");
  const streamKey = NodeCrypto.randomBytes(32).toString("hex");
  const tunnel = new Map<string, NodeNet.Socket>();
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
          void checkProviderBudget(request, response).catch(() => response.destroy());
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
  const forwardFeedback = Effect.fn("FeedbackAuthorization.forwardFeedback")(
    function* (request: Request, headers: Record<string, string>) {
      const response = yield* http.post(request.url(), {
        headers: { ...headers, [feedbackHeader]: streamKey },
        body: HttpBody.uint8Array(
          request.postDataBuffer() ?? Buffer.alloc(0),
          headers["content-type"],
        ),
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
    async guardStream(page, shell, canSend) {
      const artifactId = shell.pathname.slice("/a/".length);
      if (
        shell.protocol !== "http:" ||
        shell.hostname !== "127.0.0.1" ||
        !shell.port ||
        !shell.pathname.startsWith("/a/") ||
        !isArtifactId(artifactId)
      )
        return;
      const canSendFromShell = async () => {
        if (!(await canSend())) return false;
        const active = URL.parse(page.url());
        return active?.origin === shell.origin && active.pathname === shell.pathname;
      };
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
            if (!(await canSendFromShell())) return route.continue();
            await route.fulfill(await run(forwardFeedback(request, headers)));
          } catch {
            await route.abort("failed").catch(constVoid);
          }
        },
      );
    },
    tunnelSocket,
  });
});

export const layer = Layer.effect(FeedbackAuthorization, make);
