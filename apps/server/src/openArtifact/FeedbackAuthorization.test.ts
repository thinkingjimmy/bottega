/**
 * [INPUT]: An isolated feedback listener and intercepted artifact feedback requests.
 * [OUTPUT]: Checks that forwarding requires the current preview and artifact, and that the daemon key alone cannot authorize it.
 * [POS]: Tests of the Open Artifact feedback authorization service.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import { FetchHttpClient, HttpClient, HttpClientResponse } from "effect/http";
import type { Page, Route } from "playwright-core";
import * as ServerConfig from "../config.ts";
import { FeedbackAuthorization, layer } from "./FeedbackAuthorization.ts";

it.live("forwards feedback only for the active authorized artifact", () =>
  Effect.gen(function* () {
    const authorization = yield* FeedbackAuthorization;
    const { OPEN_ARTIFACT_BOTTEGA_FEEDBACK_URL: url, OPEN_ARTIFACT_BOTTEGA_FEEDBACK_KEY: key } =
      authorization.daemonEnv;
    const check = (authorization?: string) =>
      HttpClient.post(url!, authorization ? { headers: { authorization } } : {}).pipe(
        Effect.map((response) => response.status),
        Effect.provide(FetchHttpClient.layer),
      );
    expect(yield* check()).toBe(403);
    expect(yield* check(`Bearer ${key}`)).toBe(403);

    const artifact = "art_0123456789";
    const shell = new URL(`http://127.0.0.1:9180/a/${artifact}`);
    const ask = new URL("/api/open-artifact.artifacts.ask", shell);
    const mainFrame = {};
    let active = shell.href;
    let canSend = true;
    let intercept: ((route: Route) => Promise<void>) | undefined;
    const page = {
      url: () => active,
      mainFrame: () => mainFrame,
      async route(matches: (url: URL) => boolean, handle: (route: Route) => Promise<void>) {
        expect(matches(ask)).toBe(true);
        intercept = handle;
      },
    } as unknown as Page;
    yield* Effect.promise(() => authorization.guardStream(page, shell, () => canSend));
    expect(intercept).toBeDefined();

    const send = (id: string) =>
      Effect.promise(async () => {
        let status: number | undefined;
        await intercept!({
          request: () => ({
            method: () => "POST",
            url: () => ask.href,
            frame: () => mainFrame,
            postDataJSON: () => ({ id }),
            postDataBuffer: () => Buffer.from(JSON.stringify({ id })),
            allHeaders: async () => ({ "content-type": "application/json" }),
          }),
          async fulfill(response: { status: number }) {
            status = response.status;
          },
          async continue() {},
        } as unknown as Route);
        return status;
      });
    canSend = false;
    expect(yield* send(artifact)).toBeUndefined();
    canSend = true;
    expect(yield* send("art_9876543210")).toBeUndefined();
    active = `${shell.origin}/a/art_9876543210`;
    expect(yield* send(artifact)).toBeUndefined();
    active = shell.href;
    expect(yield* send(artifact)).toBe(202);
  }).pipe(
    Effect.provide(
      layer.pipe(
        Layer.provide(
          ServerConfig.layerTest(process.cwd(), { prefix: "artifact-feedback-" }).pipe(
            Layer.provide(NodeServices.layer),
          ),
        ),
        Layer.provide(
          Layer.succeed(
            HttpClient.HttpClient,
            HttpClient.make((request) =>
              Effect.sync(() => {
                expect(request.headers["x-bottega-artifact-feedback"]).toMatch(/^[a-f0-9]{64}$/);
                return HttpClientResponse.fromWeb(request, new Response(null, { status: 202 }));
              }),
            ),
          ),
        ),
      ),
    ),
  ),
);

it.live(
  "authorizes Sheets connected-table refreshes while letting ordinary sheet edits pass through",
  () => {
    const artifact = "art_0123456789";
    let viewerRole = "owner";
    let forwarded = 0;
    const configLayer = ServerConfig.layerTest(process.cwd(), {
      prefix: "artifact-sheet-refresh-",
    }).pipe(Layer.provide(NodeServices.layer));
    const httpLayer = Layer.succeed(
      HttpClient.HttpClient,
      HttpClient.make((request) =>
        Effect.sync(() => {
          if (request.method === "GET" && request.url.endsWith("/_api/session")) {
            return HttpClientResponse.fromWeb(
              request,
              Response.json({
                artifact: { id: artifact, type: "sheets" },
                viewer: { role: viewerRole },
              }),
            );
          }
          expect(request.headers["x-bottega-artifact-feedback"]).toMatch(/^[a-f0-9]{64}$/);
          forwarded += 1;
          return HttpClientResponse.fromWeb(
            request,
            Response.json({ kind: "refreshAsked" }, { status: 200 }),
          );
        }),
      ),
    );
    return Effect.gen(function* () {
      const config = yield* ServerConfig.ServerConfig;
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const authorization = yield* FeedbackAuthorization;
      const shell = new URL(`http://127.0.0.1:9180/a/${artifact}`);
      const mount = "/sheets/0123456789abcdef0123456789abcdef/";
      const editorOrigin = "http://127.0.0.1:9280";
      const sheetSend = new URL(`${mount}_api/sheet/send`, editorOrigin);
      const nonSheetSend = new URL(
        "/docs/0123456789abcdef0123456789abcdef/_api/sheet/send",
        editorOrigin,
      );
      const serversDir = path.join(config.baseDir, "open-artifact", "servers");
      yield* fs.makeDirectory(serversDir, { recursive: true });
      yield* fs.writeFileString(
        path.join(serversDir, "sheets.json"),
        JSON.stringify({ url: editorOrigin }),
      );

      const mainFrame = {
        childFrames: () => [editorFrame],
      };
      const editorFrame = {
        url: () => `${editorOrigin}${mount}`,
        parentFrame: () => mainFrame,
      };
      let canSend = true;
      let canSendCalls = 0;
      let intercept: ((route: Route) => Promise<void>) | undefined;
      const page = {
        url: () => shell.href,
        mainFrame: () => mainFrame,
        async route(matches: (url: URL) => boolean, handle: (route: Route) => Promise<void>) {
          expect(matches(sheetSend)).toBe(true);
          expect(matches(nonSheetSend)).toBe(false);
          intercept = handle;
        },
      } as unknown as Page;

      yield* Effect.promise(() =>
        authorization.guardStream(page, shell, () => {
          canSendCalls += 1;
          return canSend;
        }),
      );

      const postSheet = (body: object) =>
        Effect.promise(async () => {
          let fulfilled: number | undefined;
          let continued = false;
          await intercept!({
            request: () => ({
              method: () => "POST",
              url: () => sheetSend.href,
              frame: () => editorFrame,
              postDataJSON: () => body,
              postDataBuffer: () => Buffer.from(JSON.stringify(body)),
              allHeaders: async () => ({ "content-type": "application/json" }),
            }),
            async fulfill(response: { status: number }) {
              fulfilled = response.status;
            },
            async continue() {
              continued = true;
            },
          } as unknown as Route);
          return { fulfilled, continued };
        });

      const editResult = yield* postSheet({ kind: "edit", sheetId: "s1", changes: [] });
      expect(editResult).toEqual({ fulfilled: undefined, continued: true });
      expect(canSendCalls).toBe(0);
      expect(forwarded).toBe(0);

      canSend = false;
      expect(
        yield* postSheet({ kind: "refreshConnectedTable", sheetId: "s1", callDigest: "abc" }),
      ).toEqual({ fulfilled: undefined, continued: true });
      expect(forwarded).toBe(0);

      canSend = true;
      viewerRole = "viewer";
      expect(
        yield* postSheet({ kind: "refreshConnectedTable", sheetId: "s1", callDigest: "abc" }),
      ).toEqual({ fulfilled: undefined, continued: true });
      expect(forwarded).toBe(0);

      viewerRole = "owner";
      expect(
        yield* postSheet({ kind: "refreshConnectedTable", sheetId: "s1", callDigest: "abc" }),
      ).toEqual({ fulfilled: 200, continued: false });
      expect(forwarded).toBe(1);
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          NodeServices.layer,
          configLayer,
          layer.pipe(Layer.provide(configLayer), Layer.provide(httpLayer)),
        ),
      ),
    );
  },
);
