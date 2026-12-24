/**
 * [INPUT]: History error objects, connection targets, and endpoint URLs.
 * [OUTPUT]: Unit tests for URL/cause sanitization, error copy mapping, and safe failure logs.
 * [POS]: Covers Bottega's shared thread history loading policy in client-runtime.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  EnvironmentInternalError,
  EnvironmentResourceNotFoundError,
} from "@t3tools/contracts/environmentHttp";
import { describe, expect, it } from "@effect/vitest";
import * as HttpClientError from "effect/http/HttpClientError";
import * as HttpClientRequest from "effect/http/HttpClientRequest";

import { RelayConnectionTarget } from "../connection/model.ts";
import {
  RemoteEnvironmentAuthFetchError,
  RemoteEnvironmentAuthTimeoutError,
  RemoteEnvironmentAuthUndeclaredStatusError,
} from "../rpc/http.ts";
import { sanitizeErrorCauseText, sanitizeErrorRequestUrl } from "./httpErrorUrl.ts";
import {
  HISTORY_RETRY_MESSAGE,
  historyFailureLogAttributes,
  historyPageError,
} from "./threadHistory.ts";

const THREAD_ID = ThreadId.make("thread-history-test");
const PREPARED = {
  target: new RelayConnectionTarget({
    environmentId: EnvironmentId.make("env-1"),
    label: "Mac mini",
  }),
};

describe("thread history policy", () => {
  it("strips query parameters, fragments, and credentials from error request URLs and causes", () => {
    expect(
      sanitizeErrorRequestUrl(
        "https://user:pass@relay.example.test/api/orchestration/threads/t1/history?cursor=secret&deferWork=1#top",
      ),
    ).toBe("https://relay.example.test/api/orchestration/threads/t1/history");
    expect(sanitizeErrorRequestUrl("/api/orchestration/threads/t1/history?cursor=secret#top")).toBe(
      "/api/orchestration/threads/t1/history",
    );
    expect(
      sanitizeErrorCauseText(
        new HttpClientError.HttpClientError({
          reason: new HttpClientError.TransportError({
            request: HttpClientRequest.get("https://relay.example.test/api/history?cursor=secret"),
          }),
        }),
      ),
    ).toBe("TransportError");
    expect(
      sanitizeErrorCauseText(
        new Error(
          "GET HTTPS://user:p'a)ss@relay.example.test/api/history?cursor=secret failed (rate limit)",
        ),
      ),
    ).toBe("Error: GET https://relay.example.test/api/history failed (rate limit)");
    expect(
      sanitizeErrorCauseText(
        new Error("failed ('https://user:p'a)ss@relay.example.test/api/history?cursor=secret')"),
      ),
    ).toBe("Error: failed ('https://relay.example.test/api/history')");
  });

  it("preserves declared server diagnostics and maps client transport errors to retry copy", () => {
    const serverError = new EnvironmentResourceNotFoundError({
      code: "not_found",
      reason: "thread_not_found",
      traceId: "trace-1",
    });
    expect(historyPageError(serverError)).toBe(serverError.message);

    const timeout = new RemoteEnvironmentAuthTimeoutError({
      requestUrl: "https://relay.example.test/api/orchestration/threads/t1/history",
      timeoutMs: 30_000,
    });
    expect(historyPageError(timeout)).toBe(HISTORY_RETRY_MESSAGE);

    const badGateway = new RemoteEnvironmentAuthUndeclaredStatusError({
      requestUrl: "https://relay.example.test/api/orchestration/threads/t1/history",
      status: 502,
    });
    expect(historyPageError(badGateway)).toBe(HISTORY_RETRY_MESSAGE);
  });

  it("extracts structured failure log attributes without leaking cursors or endpoint URLs", () => {
    const timeoutAttrs = historyFailureLogAttributes({
      prepared: PREPARED,
      threadId: THREAD_ID,
      view: "history",
      error: new RemoteEnvironmentAuthTimeoutError({
        requestUrl: "https://relay.example.test/api/history",
        timeoutMs: 30_000,
      }),
    });
    expect(timeoutAttrs).toMatchObject({
      threadId: THREAD_ID,
      targetKind: "RelayConnectionTarget",
      view: "history",
      errorTag: "RemoteEnvironmentAuthTimeoutError",
      timeoutMs: 30_000,
    });

    const statusAttrs = historyFailureLogAttributes({
      prepared: PREPARED,
      threadId: THREAD_ID,
      view: "work",
      error: new RemoteEnvironmentAuthUndeclaredStatusError({
        requestUrl: "https://relay.example.test/api/history",
        status: 504,
      }),
    });
    expect(statusAttrs).toMatchObject({
      view: "work",
      errorTag: "RemoteEnvironmentAuthUndeclaredStatusError",
      httpStatus: 504,
    });

    const serverAttrs = historyFailureLogAttributes({
      prepared: PREPARED,
      threadId: THREAD_ID,
      view: "history",
      error: new EnvironmentInternalError({
        code: "internal_error",
        reason: "orchestration_thread_history_failed",
        traceId: "trace-99",
      }),
    });
    expect(serverAttrs).toMatchObject({
      errorTag: "EnvironmentInternalError",
      errorCode: "internal_error",
      errorReason: "orchestration_thread_history_failed",
      traceId: "trace-99",
    });

    const transportAttrs = historyFailureLogAttributes({
      prepared: PREPARED,
      threadId: THREAD_ID,
      view: "history",
      error: new RemoteEnvironmentAuthFetchError({
        message: "Failed to fetch",
        cause: new HttpClientError.HttpClientError({
          reason: new HttpClientError.TransportError({
            request: HttpClientRequest.get("https://relay.example.test/api/history?cursor=secret"),
          }),
        }),
      }),
    });
    expect(transportAttrs).toMatchObject({
      errorTag: "RemoteEnvironmentAuthFetchError",
      httpClientReason: "TransportError",
    });
    expect(JSON.stringify(transportAttrs)).not.toContain("secret");
  });
});
