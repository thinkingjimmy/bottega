/**
 * [INPUT]: An isolated feedback listener and intercepted artifact feedback requests.
 * [OUTPUT]: Checks that forwarding requires the current preview and artifact, and that the daemon key alone cannot authorize it.
 * [POS]: Tests of the Open Artifact feedback authorization service.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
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
