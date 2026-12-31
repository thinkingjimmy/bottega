/**
 * [INPUT]: Environment connections, server capabilities, WS RPC commands, and the persistent HTML render cache.
 * [OUTPUT]: Single-RTT WS HTML loader, signed-URL fallback loader, background prefetch helper, and `useCachedHtmlRender`.
 * [POS]: Bridges `HtmlRenderFrame` and thread prefetchers to `assets.readInlineHtml` and `htmlRenderCache`.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useAtomValue } from "@effect/atom-react";
import {
  HTML_RENDER_CACHE_MAX_ENTRY_BYTES,
  htmlRenderCacheKey,
  type HtmlRenderLoaderResult,
  type ResolvedHtmlRender,
} from "@t3tools/client-runtime/bottega/html-render-cache";
import { request } from "@t3tools/client-runtime/rpc";
import { resolveAssetUrl } from "@t3tools/client-runtime/state/assets";
import {
  createEnvironmentRpcCommand,
  environmentSessionGenerationAtom,
  executeAtomQuery,
  runAtomCommand,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { AssetResource } from "@t3tools/contracts/assets";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import { htmlRenderNeedsIndependentCsp } from "@t3tools/shared/bottega/htmlRenderCsp";
import {
  HTML_RENDER_FULLSCREEN_PARAM,
  HTML_RENDER_SELECTION_PARAM,
  htmlRenderFileName,
  type HtmlRenderReference,
} from "@t3tools/shared/htmlRender";
import * as Semaphore from "effect/Semaphore";
import { useEffect, useState } from "react";

import { readBoundedDocument } from "~/components/files/readBoundedDocument";
import { connectionAtomRuntime } from "~/connection/runtime";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { assetEnvironment } from "~/state/assets";
import { environmentPresentations, environmentUnreachableAtom } from "~/state/presentation";
import { serverEnvironment } from "~/state/server";
import { readPreparedConnection } from "~/state/session";
import { htmlRenderCache } from "./htmlRenderCache";

const INLINE_HTML_READ_MAX_IN_FLIGHT = 4;
const MIN_FULLSCREEN_URL_LIFE_MS = 5 * 60_000;

const readLimits = new Map<EnvironmentId, Semaphore.Semaphore>();

function readPermit(environmentId: EnvironmentId): Semaphore.Semaphore {
  let limit = readLimits.get(environmentId);
  if (limit === undefined) {
    limit = Semaphore.makeUnsafe(INLINE_HTML_READ_MAX_IN_FLIGHT);
    readLimits.set(environmentId, limit);
  }
  return limit;
}

const readInlineHtmlCommand = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "bottega:html-render:read-inline",
  tag: WS_METHODS.assetsReadInlineHtml,
  execute: (input, _registry, environmentId) =>
    request(WS_METHODS.assetsReadInlineHtml, input).pipe(readPermit(environmentId).withPermit),
});

function buildHtmlAttachmentResource(
  htmlRender: Pick<HtmlRenderReference, "attachmentId" | "title">,
): AssetResource {
  return {
    _tag: "attachment",
    attachmentId: htmlRender.attachmentId,
    fileName: htmlRenderFileName(htmlRender.title),
    mimeType: "text/html",
    disposition: "inline",
  };
}

function isTerminalInlineReadFailure(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("_tag" in error)) {
    return false;
  }
  const tag = (error as { readonly _tag?: unknown })._tag;
  return (
    tag === "AssetAttachmentNotFoundError" ||
    tag === "EnvironmentRpcUnavailableError" ||
    tag === "EnvironmentNotRegisteredError"
  );
}

async function fetchHtmlWithinLimit(
  url: string,
  maxBytes: number,
  declaredSizeBytes?: number,
): Promise<{ readonly html: string; readonly sizeBytes: number } | null> {
  const controller = new AbortController();
  try {
    const buffer = await readBoundedDocument(url, controller.signal, maxBytes, {
      sizeBytes: declaredSizeBytes,
    });
    return {
      html: new TextDecoder("utf-8").decode(buffer),
      sizeBytes: buffer.byteLength,
    };
  } catch {
    controller.abort();
    return null;
  }
}

function resolveRemoteResult(
  environmentId: EnvironmentId,
  relativeUrl: string,
  expiresAt: number,
): Extract<HtmlRenderLoaderResult, { kind: "remote" }> | null {
  const prepared = readPreparedConnection(environmentId);
  if (prepared === null) return null;
  const httpUrl = resolveAssetUrl(prepared.httpBaseUrl, relativeUrl);
  return httpUrl === null ? null : { kind: "remote", url: httpUrl, expiresAt };
}

async function loadFromSignedUrl(
  environmentId: EnvironmentId,
  relativeUrl: string,
  expiresAt: number,
  options?: { readonly declaredSizeBytes?: number; readonly allowInlineCache?: boolean },
): Promise<HtmlRenderLoaderResult | null> {
  const remote = resolveRemoteResult(environmentId, relativeUrl, expiresAt);
  if (remote === null) return null;
  if (options?.allowInlineCache === false) {
    return remote;
  }
  const declaredSizeBytes = options?.declaredSizeBytes;
  if (declaredSizeBytes === undefined || declaredSizeBytes <= HTML_RENDER_CACHE_MAX_ENTRY_BYTES) {
    const fetched = await fetchHtmlWithinLimit(
      remote.url,
      HTML_RENDER_CACHE_MAX_ENTRY_BYTES,
      declaredSizeBytes,
    );
    if (fetched !== null && !htmlRenderNeedsIndependentCsp(fetched.html)) {
      return { kind: "html", html: fetched.html, sizeBytes: fetched.sizeBytes };
    }
  }
  return remote;
}

/**
 * Loads an immutable HTML render via `assets.readInlineHtml` when supported, falling back to a
 * signed asset URL on older servers, oversized documents, or pages needing an independent CSP.
 */
async function loadHtmlRenderFromEnvironment(
  environmentId: EnvironmentId,
  htmlRender: Pick<HtmlRenderReference, "attachmentId" | "title">,
  refresh = false,
): Promise<HtmlRenderLoaderResult | null> {
  const fileName = htmlRenderFileName(htmlRender.title);
  const config = appAtomRegistry.get(serverEnvironment.configValueAtom(environmentId));
  let allowSignedUrlInlineCache = true;
  if (config?.environment.capabilities.inlineHtmlRenderRead === true) {
    const result = await runAtomCommand(
      appAtomRegistry,
      readInlineHtmlCommand,
      {
        environmentId,
        input: {
          attachmentId: htmlRender.attachmentId,
          fileName,
        },
      },
      { reportFailure: false },
    );
    if (result._tag === "Success") {
      if (result.value.kind === "inline") {
        if (!htmlRenderNeedsIndependentCsp(result.value.html)) {
          return {
            kind: "html",
            html: result.value.html,
            sizeBytes: result.value.sizeBytes,
          };
        }
        allowSignedUrlInlineCache = false;
      } else if (result.value.kind === "external_resources") {
        return resolveRemoteResult(environmentId, result.value.relativeUrl, result.value.expiresAt);
      } else {
        return loadFromSignedUrl(environmentId, result.value.relativeUrl, result.value.expiresAt, {
          declaredSizeBytes: result.value.sizeBytes,
        });
      }
    } else if (isTerminalInlineReadFailure(squashAtomCommandFailure(result))) {
      return null;
    }
  }

  const resource = buildHtmlAttachmentResource(htmlRender);
  const minted = await executeAtomQuery(
    appAtomRegistry,
    assetEnvironment.createUrl({ environmentId, input: { resource } }),
    { reportFailure: false, refresh },
  );
  if (minted._tag !== "Success") return null;
  return loadFromSignedUrl(environmentId, minted.value.relativeUrl, minted.value.expiresAt, {
    allowInlineCache: allowSignedUrlInlineCache,
  });
}

/** Queues a low-concurrency background fetch into memory + IndexedDB when connected. */
export function prefetchHtmlRender(
  environmentId: EnvironmentId,
  htmlRender: Pick<HtmlRenderReference, "attachmentId" | "title">,
): void {
  const phase = appAtomRegistry.get(environmentPresentations.connectionPhaseAtom(environmentId));
  if (phase !== "connected") return;
  const sessionGeneration = appAtomRegistry.get(
    environmentSessionGenerationAtom(connectionAtomRuntime, environmentId),
  );
  htmlRenderCache.prefetch(
    { environmentId, attachmentId: htmlRender.attachmentId },
    () => loadHtmlRenderFromEnvironment(environmentId, htmlRender),
    sessionGeneration,
  );
}

export type HtmlRenderDialogSource =
  | { readonly kind: "html"; readonly html: string }
  | { readonly kind: "remote"; readonly url: string };

/** Resolves an inline HTML render from memory, IndexedDB, or compressed WS RPC with fullscreen support. */
export function useCachedHtmlRender(
  environmentId: EnvironmentId,
  htmlRender: HtmlRenderReference,
  refreshRemoteUrl: () => Promise<string | null>,
) {
  const attachmentId = htmlRender.attachmentId;
  const title = htmlRender.title;
  const targetKey = htmlRenderCacheKey({ environmentId, attachmentId });
  const connectionPhase = useAtomValue(environmentPresentations.connectionPhaseAtom(environmentId));
  const unreachable = useAtomValue(environmentUnreachableAtom(environmentId));
  const sessionGeneration = useAtomValue(
    environmentSessionGenerationAtom(connectionAtomRuntime, environmentId),
  );
  const [retries, setRetries] = useState(0);
  const attemptKey = `${targetKey}:${connectionPhase ?? ""}:${sessionGeneration}:${retries}`;

  const [state, setState] = useState<{
    readonly key: string;
    readonly resolved: ResolvedHtmlRender | null;
    readonly failedAttempt: string | null;
  }>(() => ({
    key: targetKey,
    resolved: htmlRenderCache.peek({ environmentId, attachmentId }, sessionGeneration),
    failedAttempt: null,
  }));

  let current = state;
  if (current.key !== targetKey) {
    current = {
      key: targetKey,
      resolved: htmlRenderCache.peek({ environmentId, attachmentId }, sessionGeneration),
      failedAttempt: null,
    };
    setState(current);
  }

  const hasResolved = current.resolved !== null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- resolves from IndexedDB or fetches over RPC when the environment session connects
  useEffect(() => {
    if (hasResolved) return;
    let cancelled = false;
    const target = { environmentId, attachmentId };

    if (connectionPhase === "connected") {
      void htmlRenderCache
        .resolve(
          target,
          () => loadHtmlRenderFromEnvironment(environmentId, { attachmentId, title }, retries > 0),
          sessionGeneration,
        )
        .then((resolved) => {
          if (cancelled) return;
          setState({
            key: targetKey,
            resolved,
            failedAttempt: resolved === null ? attemptKey : null,
          });
        });
      return () => {
        cancelled = true;
      };
    }

    const settledDisconnected =
      unreachable ||
      connectionPhase === "offline" ||
      connectionPhase === "error" ||
      connectionPhase === "unsupported";
    void htmlRenderCache.readCached(target).then((cached) => {
      if (cancelled) return;
      if (cached !== null) {
        setState({ key: targetKey, resolved: cached, failedAttempt: null });
        return;
      }
      if (settledDisconnected) {
        setState({ key: targetKey, resolved: null, failedAttempt: attemptKey });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [
    attachmentId,
    attemptKey,
    connectionPhase,
    environmentId,
    hasResolved,
    retries,
    sessionGeneration,
    targetKey,
    title,
    unreachable,
  ]);

  const resolved = current.resolved;
  const failed = resolved === null && current.failedAttempt === attemptKey;
  const documentKey =
    resolved === null ? null : resolved.kind === "html" ? resolved.key : resolved.url;

  const resolveFullscreenSource = async (): Promise<HtmlRenderDialogSource | null> => {
    if (resolved?.kind === "html") {
      return { kind: "html", html: resolved.html };
    }
    const url =
      resolved !== null && resolved.expiresAt - Date.now() > MIN_FULLSCREEN_URL_LIFE_MS
        ? resolved.url
        : await refreshRemoteUrl().catch(() => null);
    if (url === null) return null;
    const fullscreenUrl = new URL(url, window.location.href);
    fullscreenUrl.searchParams.set(HTML_RENDER_SELECTION_PARAM, "");
    fullscreenUrl.searchParams.set(HTML_RENDER_FULLSCREEN_PARAM, "");
    return { kind: "remote", url: fullscreenUrl.href };
  };

  return {
    resolved,
    documentKey,
    failed,
    canRetry: connectionPhase === "connected",
    retry: () => setRetries((count) => count + 1),
    resolveFullscreenSource,
  };
}
