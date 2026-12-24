/**
 * [INPUT]: Cached preview tunnel access atom result, current timestamp, expiry margin, and optional rejected URL.
 * [OUTPUT]: Access options type and reuse predicate that invalidates a cached ticket when its URL was rejected.
 * [POS]: Lets preview tunnel callers force-refresh a stale ticket without duplicating atom refresh logic.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as AsyncResult from "effect/reactivity/AsyncResult";

export interface PreviewTunnelAccessOptions {
  readonly rejectedUrl?: string;
}

export function isPreviewTunnelAccessReusable<E>(
  current: AsyncResult.AsyncResult<
    { readonly url: string; readonly expiresAtMillis: number } | null,
    E
  >,
  nowMillis: number,
  refreshMarginMillis: number,
  options?: PreviewTunnelAccessOptions,
): boolean {
  return (
    AsyncResult.isSuccess(current) &&
    current.value !== null &&
    (options?.rejectedUrl === undefined || current.value.url !== options.rejectedUrl) &&
    current.value.expiresAtMillis - nowMillis > refreshMarginMillis
  );
}
