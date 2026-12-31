/**
 * [INPUT]: Closed panels, preview snapshots, host thread references and their order of closure.
 * [OUTPUT]: Stable resource identities, per-thread history and grouping in recency order.
 * [POS]: Shared by the global reopen shortcut and the Multi-column Closed menu.
 * [PROTOCOL]: Update this header when making changes.
 */

import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import {
  ARTIFACT_REFERENCE_PREFIX,
  isOpenArtifactId,
  parseOpenArtifactLink,
} from "@t3tools/contracts/bottega";
import { DEFAULT_BROWSER_PROFILE_ID } from "@t3tools/contracts/browserProfile";
import { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { PreviewSessionSnapshot } from "@t3tools/contracts/preview";

import * as Schema from "effect/Schema";

import type { ClosedView, ClosedViewEntry } from "~/closedViewStore";
import type { RightPanelSurface } from "~/rightPanelStore";
import { sameCheckoutTarget } from "./multiColumnStore.logic";

const isThreadRef = Schema.is(ScopedThreadRef);

export function hasValidClosedTarget(surface: RightPanelSurface) {
  return (
    !("targetThreadRef" in surface) ||
    surface.targetThreadRef === undefined ||
    isThreadRef(surface.targetThreadRef)
  );
}

export function retainsSurface(
  surfaces: readonly RightPanelSurface[] | undefined,
  surface: RightPanelSurface,
  host: ScopedThreadRef,
) {
  return (
    surfaces?.some(
      (candidate) =>
        candidate.id === surface.id &&
        (candidate.kind !== "diff" ||
          surface.kind !== "diff" ||
          sameCheckoutTarget(candidate.targetThreadRef, surface.targetThreadRef, host)),
    ) ?? false
  );
}

export function closedViewHost(view: ClosedView): ScopedThreadRef {
  return view.kind === "browser" ? (view.panelHostThreadRef ?? view.threadRef) : view.threadRef;
}

export function snapshotArtifactId(snapshot: PreviewSessionSnapshot) {
  const { artifactItemId, navStatus } = snapshot;
  if (!artifactItemId) return null;
  const id = "url" in navStatus ? parseOpenArtifactLink(navStatus.url) : null;
  if (id || !artifactItemId.startsWith(ARTIFACT_REFERENCE_PREFIX)) return id;
  const reference = artifactItemId.slice(ARTIFACT_REFERENCE_PREFIX.length);
  return isOpenArtifactId(reference) ? reference : null;
}

export function closedArtifactIdentityKey(
  environmentId: ScopedThreadRef["environmentId"],
  url: string,
): string {
  const id = parseOpenArtifactLink(url);
  return id ? `${environmentId}:artifact:${id}` : `${environmentId}:url:${url}`;
}

// A new tab can point at the same canvas. A private tab must never replace a regular one.
export function closedResourceKey(view: ClosedView): string {
  if (view.kind === "panel-tab") {
    const { surface } = view;
    if (
      surface.kind === "diff" ||
      surface.kind === "files" ||
      (surface.kind === "file" && !surface.attachment)
    ) {
      const target = scopedThreadKey(surface.targetThreadRef ?? view.threadRef);
      return JSON.stringify([
        target,
        surface.kind,
        surface.kind === "file" ? surface.relativePath : null,
      ]);
    }
    if (surface.kind === "app") return JSON.stringify([view.threadRef.environmentId, surface.id]);
    if (surface.kind === "pull-request" || surface.kind === "issue") {
      // Thread panels can omit the environment prefix that shared lists include in the tab ID.
      const project = [
        surface.kind,
        surface.environmentId ?? view.threadRef.environmentId,
        surface.projectId,
        surface.host?.toLowerCase(),
      ];
      return surface.kind === "pull-request"
        ? JSON.stringify([...project, surface.repository, surface.number])
        : JSON.stringify([...project, surface.tracker, surface.scope.toLowerCase(), surface.key]);
    }
    return JSON.stringify([scopedThreadKey(view.threadRef), surface.id]);
  }
  const { snapshot, threadRef } = view;
  const { navStatus, tabId, artifactItemId, profileId } = snapshot;
  if (artifactItemId !== undefined) {
    const id = snapshotArtifactId(snapshot);
    if (id) return `${threadRef.environmentId}:artifact:${id}`;
    if ("url" in navStatus) return `${threadRef.environmentId}:url:${navStatus.url}`;
    return JSON.stringify([
      "artifact",
      scopedThreadKey(threadRef),
      snapshot.artifactThreadId,
      artifactItemId,
    ]);
  }
  return JSON.stringify([
    "browser",
    threadRef.environmentId,
    profileId ?? DEFAULT_BROWSER_PROFILE_ID,
    "url" in navStatus && navStatus.url ? navStatus.url : tabId,
  ]);
}

// Entries are immutable. Avoid reparsing old URLs on every close and reopen.
const targetKeys = new WeakMap<ClosedView, string>();

export function closedTargetKey(view: ClosedView): string {
  const cached = targetKeys.get(view);
  if (cached) return cached;
  const key = JSON.stringify([
    scopedThreadKey(closedViewHost(view)),
    view.kind,
    closedResourceKey(view),
  ]);
  targetKeys.set(view, key);
  return key;
}

export function rememberClosedView(entries: ClosedViewEntry[], entry: ClosedViewEntry) {
  const target = closedTargetKey(entry);
  return [entry, ...entries.filter((previous) => closedTargetKey(previous) !== target)];
}

export function uniqueClosedViews(entries: ClosedViewEntry[]) {
  const seen = new Set<string>();
  return entries.filter((entry) => {
    const key = closedTargetKey(entry);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// Keep one chronological stack for the shortcut. Index it only once per immutable snapshot so
// rendering a workspace never walks every other thread's history on a preview update.
const historyIndexes = new WeakMap<readonly ClosedViewEntry[], Map<string, ClosedViewEntry[]>>();

export function scopedClosedViews(entries: readonly ClosedViewEntry[], scope: ReadonlySet<string>) {
  // A group must preserve the cross-thread order, including closes in the same millisecond.
  if (scope.size > 1)
    return entries.filter((entry) => scope.has(scopedThreadKey(closedViewHost(entry))));
  let index = historyIndexes.get(entries);
  if (!index) {
    index = new Map<string, ClosedViewEntry[]>();
    for (const entry of entries) {
      const key = scopedThreadKey(closedViewHost(entry));
      const bucket = index.get(key);
      if (bucket) bucket.push(entry);
      else index.set(key, [entry]);
    }
    historyIndexes.set(entries, index);
  }
  const key = scope.values().next().value;
  return key === undefined ? [] : (index.get(key) ?? []);
}
