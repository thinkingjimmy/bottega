import { describe, expect, it } from "@effect/vitest";
// bottega: Verify transport and status errors omit query strings while keeping the underlying cause.
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientError from "effect/http/HttpClientError";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpClientResponse from "effect/http/HttpClientResponse";

import {
  executeEnvironmentHttpRequest,
  makeEnvironmentHttpApiGroupClient,
  makeEnvironmentHttpApiUrlBuilder,
  type RemoteEnvironmentRequestError,
} from "./http.ts";

const recordingClient = (requested: Array<string>) =>
  HttpClient.make((request, url) => {
    requested.push(url.toString());
    return Effect.succeed(HttpClientResponse.fromWeb(request, new Response(null, { status: 503 })));
  });

const metadataClient = (httpClient: HttpClient.HttpClient, httpBaseUrl: string) =>
  makeEnvironmentHttpApiGroupClient(httpBaseUrl, "metadata").pipe(
    Effect.provideService(HttpClient.HttpClient, httpClient),
  );

describe("environment HTTP API clients", () => {
  it.effect("are reused per HTTP client and origin, and send through their own", () =>
    Effect.gen(function* () {
      const toFirst: Array<string> = [];
      const toSecond: Array<string> = [];
      const first = recordingClient(toFirst);
      const second = recordingClient(toSecond);

      const client = yield* metadataClient(first, "https://a.test/some/path");
      expect(yield* metadataClient(first, "https://a.test/")).toBe(client);

      yield* Effect.ignore((yield* metadataClient(first, "https://b.test/")).descriptor());
      yield* Effect.ignore((yield* metadataClient(second, "https://a.test/")).descriptor());
      expect(toFirst).toEqual(["https://b.test/.well-known/t3/environment"]);
      expect(toSecond).toEqual(["https://a.test/.well-known/t3/environment"]);

      expect(makeEnvironmentHttpApiUrlBuilder("https://a.test/x")).toBe(
        makeEnvironmentHttpApiUrlBuilder("https://a.test/"),
      );
      expect(makeEnvironmentHttpApiUrlBuilder("https://b.test/").metadata.descriptor()).toBe(
        "https://b.test/.well-known/t3/environment",
      );
    }),
  );

  // bottega: Transport errors must omit query strings in messages while retaining the HttpClientError cause.
  it.effect("strips query strings from transport and status error messages", () =>
    Effect.gen(function* () {
      const urlWithCursor =
        "https://relay.example.test/api/orchestration/threads/t1/history?cursor=secret-cursor&deferWork=1";
      const transportCause = new HttpClientError.HttpClientError({
        reason: new HttpClientError.TransportError({
          request: HttpClientRequest.get(urlWithCursor),
        }),
      });
      const transportExit = yield* executeEnvironmentHttpRequest(
        urlWithCursor,
        1_000,
        Effect.fail(transportCause),
      ).pipe(Effect.exit);
      expect(Exit.isFailure(transportExit)).toBe(true);
      if (Exit.isFailure(transportExit)) {
        const failure = Cause.squash(transportExit.cause) as RemoteEnvironmentRequestError;
        expect(failure._tag).toBe("RemoteEnvironmentAuthFetchError");
        if (failure._tag === "RemoteEnvironmentAuthFetchError") {
          expect(failure.message).toBe(
            "Failed to fetch remote environment endpoint https://relay.example.test/api/orchestration/threads/t1/history (TransportError).",
          );
          expect(failure.cause).toBe(transportCause);
        }
      }

      const statusCause = new HttpClientError.HttpClientError({
        reason: new HttpClientError.StatusCodeError({
          request: HttpClientRequest.get(urlWithCursor),
          response: HttpClientResponse.fromWeb(
            HttpClientRequest.get(urlWithCursor),
            new Response(null, { status: 502 }),
          ),
        }),
      });
      const statusExit = yield* executeEnvironmentHttpRequest(
        urlWithCursor,
        1_000,
        Effect.fail(statusCause),
      ).pipe(Effect.exit);
      expect(Exit.isFailure(statusExit)).toBe(true);
      if (Exit.isFailure(statusExit)) {
        const failure = Cause.squash(statusExit.cause) as RemoteEnvironmentRequestError;
        expect(failure._tag).toBe("RemoteEnvironmentAuthUndeclaredStatusError");
        if (failure._tag === "RemoteEnvironmentAuthUndeclaredStatusError") {
          expect(failure.requestUrl).toBe(
            "https://relay.example.test/api/orchestration/threads/t1/history",
          );
          expect(failure.message).not.toContain("secret-cursor");
        }
      }
    }),
  );
});
