/**
 * [INPUT]: Main-process observe config objects and the guest webview's DOM/viewport state.
 * [OUTPUT]: Visible card snapshots, with thumbnail work scoped to active observation.
 * [POS]: Used by AppBrowserPreload in the isolated guest preload and directly tested in jsdom without mocks.
 * [PROTOCOL]: Update this header when making changes.
 */

import type {
  AppBrowserObserveEvent,
  AppBrowserObserveManifest,
  AppBrowserResetReason,
} from "@t3tools/contracts/bottega";
import {
  configFromObserveManifest,
  normalizePreloadPathname,
  projectCardSnapshot,
  snapshotCardIdentitySignature,
} from "./cardSnapshot.ts";
import { createCardThumbnailCache } from "./cardThumbnails.ts";

export interface AppBrowserPreloadObserveConfig {
  readonly active: boolean;
  readonly generation: number;
  readonly origin?: string | undefined;
  readonly observe?: AppBrowserObserveManifest | undefined;
}

interface TrackedCard {
  itemKey: string;
  identitySignature: string;
  snapshotJson: string;
  visibleHeight: number;
  itemHeight: number;
  viewportHeight: number;
}

interface ActiveObservation {
  readonly generation: number;
  readonly origin: string;
  readonly observe: AppBrowserObserveManifest;
  readonly allowedPaths: ReadonlySet<string>;
}

const MODAL_SELECTOR = '[role="dialog"], [aria-modal="true"]';

function isElementVisible(element: Element): boolean {
  if (!element.isConnected) return false;
  if (element.getAttribute("aria-hidden") === "true" || element.hasAttribute("hidden")) {
    return false;
  }
  if (typeof HTMLElement !== "undefined" && element instanceof HTMLElement) {
    if (element.style.display === "none" || element.style.visibility === "hidden") return false;
  }
  const rect = element.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function isEditableElement(element: Element | null): boolean {
  if (!element) return false;
  const tag = element.tagName.toLowerCase();
  if (tag === "input" || tag === "textarea" || tag === "select") return true;
  const editable = element.getAttribute("contenteditable");
  return editable !== null && editable.toLowerCase() !== "false";
}

function isModalOpen(doc: Document): boolean {
  const dialogs = doc.querySelectorAll(MODAL_SELECTOR);
  for (const dialog of dialogs) {
    if (isElementVisible(dialog)) return true;
  }
  return false;
}

function matchesAnySelector(element: Element, selectors: readonly string[]): boolean {
  for (const selector of selectors) {
    try {
      if (element.matches(selector)) return true;
    } catch {}
  }
  return false;
}

function isInsideExcluded(element: Element, exclude: readonly string[]): boolean {
  for (const selector of exclude) {
    try {
      if (element.closest(selector) !== null) return true;
    } catch {}
  }
  return false;
}

export function createAppBrowserPreloadController(deps: {
  readonly win: Window;
  readonly doc: Document;
  readonly sendEvent: (event: AppBrowserObserveEvent) => void;
  readonly cacheThumbnail?: (generation: number, bytes: Uint8Array) => Promise<string | null>;
}) {
  const { win, doc, sendEvent } = deps;
  let active: ActiveObservation | null = null;
  let seq = 0;
  let nextItemCounter = 0;
  const tracked = new Map<Element, TrackedCard>();
  let pausedReason: AppBrowserResetReason | null = null;
  let mutationObserver: MutationObserver | null = null;
  let rafId: number | null = null;
  let listenersAttached = false;
  let thumbnails: ReturnType<typeof createCardThumbnailCache> | undefined;

  const nextSeq = () => ++seq;
  const nextItemKey = (generation: number) => `g${generation}-c${++nextItemCounter}`;

  const emitReset = (generation: number, reason: AppBrowserResetReason) => {
    thumbnails?.dispose();
    thumbnails = undefined;
    tracked.clear();
    sendEvent({
      kind: "reset",
      generation,
      seq: nextSeq(),
      reason,
    });
  };

  const cancelScheduledScan = () => {
    if (rafId !== null) {
      win.cancelAnimationFrame(rafId);
      rafId = null;
    }
  };

  const scheduleScan = () => {
    if (!active || rafId !== null) return;
    rafId = win.requestAnimationFrame(() => {
      rafId = null;
      scanNow();
    });
  };

  // Lazy images can finish loading or fade into view without a further DOM mutation.
  const handleImageReady = (event: Event) => {
    if (!active?.observe.thumbnails || !(event.target instanceof Element)) return;
    if (
      event.target.localName === "img" ||
      event.target.localName === "video" ||
      (event.type === "transitionend" &&
        "propertyName" in event &&
        event.propertyName === "opacity")
    )
      scheduleScan();
  };

  const handleLifecycleUnload = () => {
    if (!active) return;
    const generation = active.generation;
    stop();
    emitReset(generation, "navigation");
  };

  const attachListeners = () => {
    if (listenersAttached) return;
    listenersAttached = true;
    win.addEventListener("scroll", scheduleScan, true);
    win.addEventListener("resize", scheduleScan, true);
    win.addEventListener("popstate", scheduleScan);
    win.addEventListener("hashchange", scheduleScan);
    win.addEventListener("pagehide", handleLifecycleUnload);
    win.addEventListener("beforeunload", handleLifecycleUnload);
    doc.addEventListener("focusin", scheduleScan, true);
    doc.addEventListener("focusout", scheduleScan, true);
    doc.addEventListener("visibilitychange", scheduleScan);
    doc.addEventListener("load", handleImageReady, true);
    doc.addEventListener("transitionend", handleImageReady, true);
    if (typeof MutationObserver !== "undefined" && doc.documentElement) {
      mutationObserver = new MutationObserver(scheduleScan);
      mutationObserver.observe(doc.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
        characterData: true,
      });
    }
  };

  const detachListeners = () => {
    cancelScheduledScan();
    if (mutationObserver) {
      mutationObserver.disconnect();
      mutationObserver = null;
    }
    if (!listenersAttached) return;
    listenersAttached = false;
    win.removeEventListener("scroll", scheduleScan, true);
    win.removeEventListener("resize", scheduleScan, true);
    win.removeEventListener("popstate", scheduleScan);
    win.removeEventListener("hashchange", scheduleScan);
    win.removeEventListener("pagehide", handleLifecycleUnload);
    win.removeEventListener("beforeunload", handleLifecycleUnload);
    doc.removeEventListener("focusin", scheduleScan, true);
    doc.removeEventListener("focusout", scheduleScan, true);
    doc.removeEventListener("visibilitychange", scheduleScan);
    doc.removeEventListener("load", handleImageReady, true);
    doc.removeEventListener("transitionend", handleImageReady, true);
  };

  const checkBlockReason = (obs: ActiveObservation): AppBrowserResetReason | null => {
    if (doc.visibilityState !== "visible") return "background";
    if (win.location.origin !== obs.origin) return "out_of_scope";
    const canonicalPath = normalizePreloadPathname(win.location.pathname);
    if (!canonicalPath || !obs.allowedPaths.has(canonicalPath)) return "out_of_scope";
    if (isEditableElement(doc.activeElement)) return "input_focus";
    if (isModalOpen(doc)) return "modal";
    return null;
  };

  const collectTopLevelCards = (scopeRoot: Element, obs: ActiveObservation): Element[] => {
    const exclude = obs.observe.exclude ?? [];
    const matched = new Set<Element>();
    for (const selector of obs.observe.items) {
      try {
        for (const el of scopeRoot.querySelectorAll(selector)) {
          matched.add(el);
        }
      } catch {}
    }
    const ordered: Element[] = [];
    for (const el of matched) {
      if (
        exclude.length > 0 &&
        (matchesAnySelector(el, exclude) || isInsideExcluded(el, exclude))
      ) {
        continue;
      }
      let nested = false;
      for (
        let parent = el.parentElement;
        parent && parent !== scopeRoot;
        parent = parent.parentElement
      ) {
        if (matched.has(parent)) {
          nested = true;
          break;
        }
      }
      if (!nested) ordered.push(el);
    }
    return ordered;
  };

  const scanNow = () => {
    const obs = active;
    if (!obs) return;

    const blockReason = checkBlockReason(obs);
    if (blockReason !== null) {
      if (pausedReason !== blockReason) {
        pausedReason = blockReason;
        emitReset(obs.generation, blockReason);
      }
      return;
    }
    pausedReason = null;

    let scopeRoot: Element | null = null;
    try {
      scopeRoot = doc.querySelector(obs.observe.scope);
    } catch {
      scopeRoot = null;
    }

    const viewportWidth = win.innerWidth || doc.documentElement?.clientWidth || 0;
    const viewportHeight = Math.max(
      0,
      Math.round(win.innerHeight || doc.documentElement?.clientHeight || 0),
    );
    const currentVisible = new Set<Element>();
    if (obs.observe.thumbnails && !thumbnails) {
      const save = deps.cacheThumbnail;
      thumbnails = createCardThumbnailCache(
        scheduleScan,
        obs.observe.thumbnails.cache && save ? (bytes) => save(obs.generation, bytes) : undefined,
      );
    }
    const projectorConfig = {
      ...configFromObserveManifest(obs.origin, obs.observe),
      readThumbnail: thumbnails?.read,
    };

    if (scopeRoot && viewportHeight > 0) {
      const cards = collectTopLevelCards(scopeRoot, obs);
      for (const element of cards) {
        const rect = element.getBoundingClientRect();
        if (Math.min(viewportWidth, rect.right) <= Math.max(0, rect.left)) continue;
        const itemHeight = Math.max(0, Math.round(rect.height));
        if (itemHeight <= 0) continue;
        const visibleTop = Math.max(0, rect.top);
        const visibleBottom = Math.min(viewportHeight, rect.bottom);
        const visibleHeight = Math.max(0, Math.round(visibleBottom - visibleTop));
        if (visibleHeight <= 0) continue;

        const projected = projectCardSnapshot(element, projectorConfig);
        if (projected.structuralTruncated || projected.snapshot === null) {
          continue;
        }

        const snapshotJson = JSON.stringify(projected.snapshot);
        const identitySignature = snapshotCardIdentitySignature(projected.snapshot);
        currentVisible.add(element);

        const previous = tracked.get(element);
        if (!previous) {
          const itemKey = nextItemKey(obs.generation);
          tracked.set(element, {
            itemKey,
            identitySignature,
            snapshotJson,
            visibleHeight,
            itemHeight,
            viewportHeight,
          });
          sendEvent({
            kind: "enter",
            generation: obs.generation,
            seq: nextSeq(),
            itemKey,
            visibleHeight,
            itemHeight,
            viewportHeight,
            bodyTruncated: projected.bodyTruncated,
            structuralTruncated: false,
            snapshot: projected.snapshot,
          });
          continue;
        }

        if (
          previous.identitySignature !== "" &&
          identitySignature !== "" &&
          previous.identitySignature !== identitySignature
        ) {
          sendEvent({
            kind: "leave",
            generation: obs.generation,
            seq: nextSeq(),
            itemKey: previous.itemKey,
            visibleHeight: 0,
            itemHeight: previous.itemHeight,
            viewportHeight,
            bodyTruncated: false,
            structuralTruncated: false,
          });
          const itemKey = nextItemKey(obs.generation);
          tracked.set(element, {
            itemKey,
            identitySignature,
            snapshotJson,
            visibleHeight,
            itemHeight,
            viewportHeight,
          });
          sendEvent({
            kind: "enter",
            generation: obs.generation,
            seq: nextSeq(),
            itemKey,
            visibleHeight,
            itemHeight,
            viewportHeight,
            bodyTruncated: projected.bodyTruncated,
            structuralTruncated: false,
            snapshot: projected.snapshot,
          });
          continue;
        }

        if (
          previous.snapshotJson !== snapshotJson ||
          previous.visibleHeight !== visibleHeight ||
          previous.itemHeight !== itemHeight ||
          previous.viewportHeight !== viewportHeight
        ) {
          previous.identitySignature = identitySignature;
          previous.snapshotJson = snapshotJson;
          previous.visibleHeight = visibleHeight;
          previous.itemHeight = itemHeight;
          previous.viewportHeight = viewportHeight;
          sendEvent({
            kind: "update",
            generation: obs.generation,
            seq: nextSeq(),
            itemKey: previous.itemKey,
            visibleHeight,
            itemHeight,
            viewportHeight,
            bodyTruncated: projected.bodyTruncated,
            structuralTruncated: false,
            snapshot: projected.snapshot,
          });
        }
      }
    }

    for (const [element, entry] of tracked) {
      if (!currentVisible.has(element) || !element.isConnected) {
        tracked.delete(element);
        sendEvent({
          kind: "leave",
          generation: obs.generation,
          seq: nextSeq(),
          itemKey: entry.itemKey,
          visibleHeight: 0,
          itemHeight: entry.itemHeight,
          viewportHeight,
          bodyTruncated: false,
          structuralTruncated: false,
        });
      }
    }
  };

  const stop = () => {
    thumbnails?.dispose();
    thumbnails = undefined;
    active = null;
    pausedReason = null;
    tracked.clear();
    detachListeners();
  };

  const applyConfig = (config: AppBrowserPreloadObserveConfig) => {
    if (!config.active || !config.origin || !config.observe) {
      stop();
      return;
    }
    if (
      active !== null &&
      active.generation === config.generation &&
      active.origin === config.origin &&
      JSON.stringify(active.observe) === JSON.stringify(config.observe)
    ) {
      scanNow();
      return;
    }
    stop();
    seq = 0;
    const allowedPaths = new Set<string>();
    for (const path of config.observe.paths) {
      const normalized = normalizePreloadPathname(path);
      if (normalized) allowedPaths.add(normalized);
    }
    active = {
      generation: config.generation,
      origin: config.origin,
      observe: config.observe,
      allowedPaths,
    };
    attachListeners();
    scanNow();
  };

  return {
    applyConfig,
    scanNow,
    stop,
    isActive: () => active !== null,
  };
}
