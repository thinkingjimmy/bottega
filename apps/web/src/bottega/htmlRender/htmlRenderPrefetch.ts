/**
 * [INPUT]: Timeline entries, cached thread snapshots, and sidebar hover events.
 * [OUTPUT]: Priority-ordered HTML render prefetching for open threads and hovered sidebar rows.
 * [POS]: Pulls remote HTML renders over the open WS before virtualized iframes enter the viewport.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useAtomValue } from "@effect/atom-react";
import { Persistence } from "@t3tools/client-runtime/platform";
import { createRuntimeCommand, runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { HtmlRenderReference } from "@t3tools/shared/htmlRender";
import { htmlRenderFromToolItem } from "@t3tools/shared/toolOutput";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { useEffect, useEffectEvent, useRef } from "react";

import { connectionAtomRuntime } from "~/connection/runtime";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import type { TimelineEntry } from "~/session-logic";
import { environmentPresentations } from "~/state/presentation";
import { usePreparedConnection } from "~/state/session";
import { environmentThreadDetails } from "~/state/threads";
import { prefetchHtmlRender } from "./htmlRenderLoader";
import { preconnectEnvironment, preconnectRemoteOrigin } from "./remotePreconnect";

const THREAD_HTML_RENDER_PREFETCH_LIMIT = 6;
const SIDEBAR_HOVER_PREFETCH_DELAY_MS = 120;

interface VisibleTurnItemLike {
  readonly item: {
    readonly type: string;
    readonly status?: string;
    readonly toolName?: string | null | undefined;
    readonly output?: unknown;
  };
}

const loadCachedThreadCommand = createRuntimeCommand(connectionAtomRuntime, {
  label: "bottega:html-render:load-cached-thread",
  execute: (ref: ScopedThreadRef) =>
    Effect.flatMap(Persistence.EnvironmentCacheStore, (cache) =>
      cache.loadThread(ref.environmentId, ref.threadId),
    ),
});

function extractHtmlRendersFromItems(
  items: ReadonlyArray<VisibleTurnItemLike>,
): Array<HtmlRenderReference> {
  const renders: Array<HtmlRenderReference> = [];
  for (const visible of items) {
    const { item } = visible;
    if (item.type !== "dynamic_tool" || item.status !== "completed") continue;
    const htmlRender = htmlRenderFromToolItem({ toolName: item.toolName, output: item.output });
    if (htmlRender !== undefined) renders.push(htmlRender);
  }
  return renders;
}

/**
 * Selects up to `limit` unique HTML renders from the end of a thread (newest first), matching
 * how chat timelines open anchored at the bottom.
 */
export function selectRecentHtmlRenders(
  htmlRenders: ReadonlyArray<HtmlRenderReference>,
  limit = THREAD_HTML_RENDER_PREFETCH_LIMIT,
): Array<HtmlRenderReference> {
  const seen = new Set<string>();
  const recent: Array<HtmlRenderReference> = [];
  for (let index = htmlRenders.length - 1; index >= 0 && recent.length < limit; index -= 1) {
    const render = htmlRenders[index]!;
    if (seen.has(render.attachmentId)) continue;
    seen.add(render.attachmentId);
    recent.push(render);
  }
  return recent;
}

/** Peeks at an already-mounted thread detail node without activating or subscribing to it. */
function peekLoadedThreadTurnItems(ref: ScopedThreadRef): ReadonlyArray<VisibleTurnItemLike> {
  const quietAtom = environmentThreadDetails.quietThreadAtom(ref);
  if (!appAtomRegistry.getNodes().has(quietAtom)) return [];
  return appAtomRegistry.get(quietAtom)?.projection.visibleTurnItems ?? [];
}

/**
 * Keeps the active thread's remote origin preconnected and prefetches its latest HTML renders
 * as soon as timeline entries hydrate or arrive over the live stream.
 */
export function useTimelineHtmlRenderPrefetch(
  environmentId: EnvironmentId,
  timelineEntries: ReadonlyArray<TimelineEntry>,
): void {
  const preparedConnection = usePreparedConnection(environmentId);
  const connectionPhase = useAtomValue(environmentPresentations.connectionPhaseAtom(environmentId));

  const recentRenders: Array<HtmlRenderReference> = [];
  const seen = new Set<string>();
  for (
    let index = timelineEntries.length - 1;
    index >= 0 && recentRenders.length < THREAD_HTML_RENDER_PREFETCH_LIMIT;
    index -= 1
  ) {
    const entry = timelineEntries[index]!;
    if (entry.kind !== "html-render") continue;
    if (seen.has(entry.htmlRender.attachmentId)) continue;
    seen.add(entry.htmlRender.attachmentId);
    recentRenders.push(entry.htmlRender);
  }
  const prefetchKey =
    recentRenders.length === 0
      ? ""
      : `${environmentId}\n${recentRenders.map((render) => render.attachmentId).join("\n")}`;
  const prefetchRecent = useEffectEvent(() => {
    for (const render of recentRenders) {
      prefetchHtmlRender(environmentId, render);
    }
  });

  const httpBaseUrl =
    preparedConnection._tag === "Some" ? preparedConnection.value.httpBaseUrl : null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- injects a DOM preconnect link for the active remote environment origin
  useEffect(() => {
    preconnectRemoteOrigin(httpBaseUrl);
  }, [httpBaseUrl]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- queues background HTML render prefetches into the cache when entries appear or the session connects
  useEffect(() => {
    if (connectionPhase !== "connected" || prefetchKey === "") return;
    prefetchRecent();
  }, [connectionPhase, prefetchKey]);
}

async function prefetchHoveredThread(
  environmentId: EnvironmentId,
  threadId: ThreadId,
): Promise<void> {
  preconnectEnvironment(environmentId);
  const phase = appAtomRegistry.get(environmentPresentations.connectionPhaseAtom(environmentId));
  if (phase !== "connected") return;

  const ref: ScopedThreadRef = { environmentId, threadId };
  let items = peekLoadedThreadTurnItems(ref);
  if (items.length === 0) {
    const cached = await runAtomCommand(appAtomRegistry, loadCachedThreadCommand, ref, {
      reportFailure: false,
    });
    if (cached._tag === "Success" && Option.isSome(cached.value)) {
      items = cached.value.value.projection.visibleTurnItems;
    }
  }
  if (items.length === 0) return;
  for (const render of selectRecentHtmlRenders(extractHtmlRendersFromItems(items))) {
    prefetchHtmlRender(environmentId, render);
  }
}

/**
 * Returns debounced pointer handlers for sidebar thread rows that warm the remote origin and
 * prefetch locally known HTML renders before the user clicks into the thread.
 */
export function useSidebarThreadHtmlRenderPrefetch(
  environmentId: EnvironmentId,
  threadId: ThreadId,
  enabled: boolean,
): {
  readonly onPointerEnter: () => void;
  readonly onPointerLeave: () => void;
} {
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearPendingTimer = () => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- cancels any pending hover-prefetch debounce timer when disabled or unmounted
  useEffect(() => {
    const clear = () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
    if (!enabled) clear();
    return clear;
  }, [enabled]);

  return {
    onPointerEnter: () => {
      if (!enabled) return;
      clearPendingTimer();
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        void prefetchHoveredThread(environmentId, threadId);
      }, SIDEBAR_HOVER_PREFETCH_DELAY_MS);
    },
    onPointerLeave: clearPendingTimer,
  };
}
