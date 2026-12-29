/**
 * [INPUT]: multiColumnGroupArtifacts.logic pure deduplication helpers with synthetic multi-member panels and preview snapshots.
 * [OUTPUT]: Unit tests for canonical Open Artifact winner selection, duplicate suppression, layout stability, and environment isolation.
 * [POS]: Unit coverage beside apps/web/src/bottega/panel/multiColumnGroupArtifacts.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import type { PreviewSessionSnapshot } from "@t3tools/contracts/preview";
import { describe, expect, it } from "vite-plus/test";

import type { ThreadPreviewState } from "~/previewStateStore";
import type { RightPanelSurface, ThreadRightPanelState } from "~/rightPanelStore";

import { closedArtifactIdentityKey } from "./multiColumnClosed.logic";
import {
  resolveMemberPreviewSessions,
  resolveMultiColumnGroupArtifacts,
} from "./multiColumnGroupArtifacts.logic";
import { groupToolColumnKey } from "./multiColumnGroupWorkspace.logic";

const ENV_A = EnvironmentId.make("env-local");
const ENV_B = EnvironmentId.make("env-remote");
const THREAD_A = scopeThreadRef(ENV_A, ThreadId.make("thread-a"));
const THREAD_B = scopeThreadRef(ENV_A, ThreadId.make("thread-b"));
const THREAD_REMOTE = scopeThreadRef(ENV_B, ThreadId.make("thread-remote"));

function makePreviewSurface(tabId: string, targetThreadRef?: typeof THREAD_A): RightPanelSurface {
  return {
    id: `browser:${tabId}`,
    kind: "preview",
    resourceId: tabId,
    ...(targetThreadRef ? { targetThreadRef } : {}),
  };
}

function makeSnapshot(input: {
  readonly threadId: ThreadId;
  readonly tabId: string;
  readonly url: string;
  readonly artifactItemId?: string;
  readonly updatedAt?: string;
}): PreviewSessionSnapshot {
  return {
    threadId: input.threadId,
    tabId: input.tabId,
    runtime: "server",
    ...(input.artifactItemId ? { artifactItemId: TurnItemId.make(input.artifactItemId) } : {}),
    navStatus: {
      _tag: "Success",
      url: input.url,
      title: input.tabId,
    },
    canGoBack: false,
    canGoForward: false,
    updatedAt: input.updatedAt ?? "2026-12-28T00:00:00.000Z",
  };
}

function makePreviewState(
  sessions: readonly PreviewSessionSnapshot[],
): Pick<ThreadPreviewState, "sessions"> {
  return {
    sessions: Object.fromEntries(sessions.map((session) => [session.tabId, session])),
  };
}

describe("multiColumnGroupArtifacts.logic", () => {
  it("preserves an already-visible artifact column when another group member opens the same artifact", () => {
    const sharedUrl = "http://127.0.0.1:4321/a/art_shared123456";
    const surfaceA = makePreviewSurface("tab-a");
    const surfaceB = makePreviewSurface("tab-b");
    const panelA: ThreadRightPanelState = {
      isOpen: true,
      activeSurfaceId: surfaceA.id,
      surfaces: [surfaceA],
    };
    const panelB: ThreadRightPanelState = {
      isOpen: true,
      activeSurfaceId: surfaceB.id,
      surfaces: [surfaceB],
    };

    const plan = resolveMultiColumnGroupArtifacts({
      members: [
        {
          ref: THREAD_A,
          memberKey: scopedThreadKey(THREAD_A),
          panel: panelA,
          surfaces: [surfaceA],
        },
        {
          ref: THREAD_B,
          memberKey: scopedThreadKey(THREAD_B),
          panel: panelB,
          surfaces: [surfaceB],
        },
      ],
      activePreviewSessionsByThreadKey: {
        [scopedThreadKey(THREAD_A)]: makePreviewState([
          makeSnapshot({
            threadId: THREAD_A.threadId,
            tabId: "tab-a",
            url: sharedUrl,
            artifactItemId: "item-a",
            updatedAt: "2026-12-28T00:00:00.000Z",
          }),
        ]),
        [scopedThreadKey(THREAD_B)]: makePreviewState([
          makeSnapshot({
            threadId: THREAD_B.threadId,
            tabId: "tab-b",
            url: `${sharedUrl}#frame-2`,
            artifactItemId: "item-b",
            updatedAt: "2026-12-28T00:05:00.000Z",
          }),
        ]),
      },
      existingVisibleColumnKeys: new Set([groupToolColumnKey(THREAD_A, surfaceA.id)]),
    });

    const key = closedArtifactIdentityKey(ENV_A, sharedUrl);
    const canonical = plan.canonicalByArtifactKey.get(key);
    expect(canonical?.canonical.memberKey).toBe(scopedThreadKey(THREAD_A));
    expect(canonical?.peers.map((peer) => peer.surface.id)).toEqual([
      "browser:tab-a",
      "browser:tab-b",
    ]);
    expect(plan.suppressedSurfaceIdsByMemberKey.get(scopedThreadKey(THREAD_A))).toBeUndefined();
    expect(plan.suppressedSurfaceIdsByMemberKey.get(scopedThreadKey(THREAD_B))).toEqual(
      new Set(["browser:tab-b"]),
    );
  });

  it("promotes a visible artifact over a minimized duplicate and ignores regular non-artifact browsers", () => {
    const sharedUrl = "http://127.0.0.1:4321/a/art_promoted1234";
    const browserUrl = "http://localhost:3000/dashboard";
    const artA = makePreviewSurface("tab-art-a");
    const artB = makePreviewSurface("tab-art-b");
    const webA = makePreviewSurface("tab-web-a");
    const webB = makePreviewSurface("tab-web-b");

    const plan = resolveMultiColumnGroupArtifacts({
      members: [
        {
          ref: THREAD_A,
          memberKey: scopedThreadKey(THREAD_A),
          panel: {
            isOpen: true,
            activeSurfaceId: webA.id,
            surfaces: [artA, webA],
            minimizedSurfaceIds: [artA.id],
          },
          surfaces: [artA, webA],
        },
        {
          ref: THREAD_B,
          memberKey: scopedThreadKey(THREAD_B),
          panel: {
            isOpen: true,
            activeSurfaceId: artB.id,
            surfaces: [artB, webB],
          },
          surfaces: [artB, webB],
        },
      ],
      activePreviewSessionsByThreadKey: {
        [scopedThreadKey(THREAD_A)]: makePreviewState([
          makeSnapshot({
            threadId: THREAD_A.threadId,
            tabId: "tab-art-a",
            url: sharedUrl,
            artifactItemId: "item-a",
          }),
          makeSnapshot({
            threadId: THREAD_A.threadId,
            tabId: "tab-web-a",
            url: browserUrl,
          }),
        ]),
        [scopedThreadKey(THREAD_B)]: makePreviewState([
          makeSnapshot({
            threadId: THREAD_B.threadId,
            tabId: "tab-art-b",
            url: sharedUrl,
            artifactItemId: "item-b",
          }),
          makeSnapshot({
            threadId: THREAD_B.threadId,
            tabId: "tab-web-b",
            url: browserUrl,
          }),
        ]),
      },
      existingVisibleColumnKeys: new Set(),
    });

    const key = closedArtifactIdentityKey(ENV_A, sharedUrl);
    expect(plan.canonicalByArtifactKey.get(key)?.canonical.surface.id).toBe("browser:tab-art-b");
    expect(plan.suppressedSurfaceIdsByMemberKey.get(scopedThreadKey(THREAD_A))).toEqual(
      new Set(["browser:tab-art-a"]),
    );
    expect(plan.suppressedSurfaceIdsByMemberKey.get(scopedThreadKey(THREAD_B))).toBeUndefined();
  });

  it("keeps artifacts from different environments distinct and merges cross-thread targetThreadRef snapshots", () => {
    const sharedUrl = "http://127.0.0.1:4321/a/art_sameid123456";
    const localSurface = makePreviewSurface("tab-local");
    const remoteSurface = makePreviewSurface("tab-remote");
    const inheritedOnB = makePreviewSurface("tab-inherited", THREAD_A);

    const activePreviewSessionsByThreadKey = {
      [scopedThreadKey(THREAD_A)]: makePreviewState([
        makeSnapshot({
          threadId: THREAD_A.threadId,
          tabId: "tab-local",
          url: sharedUrl,
          artifactItemId: "item-local",
        }),
        makeSnapshot({
          threadId: THREAD_A.threadId,
          tabId: "tab-inherited",
          url: sharedUrl,
          artifactItemId: "item-local",
        }),
      ]),
      [scopedThreadKey(THREAD_REMOTE)]: makePreviewState([
        makeSnapshot({
          threadId: THREAD_REMOTE.threadId,
          tabId: "tab-remote",
          url: sharedUrl,
          artifactItemId: "item-remote",
        }),
      ]),
    };

    const plan = resolveMultiColumnGroupArtifacts({
      members: [
        {
          ref: THREAD_A,
          memberKey: scopedThreadKey(THREAD_A),
          panel: { isOpen: true, activeSurfaceId: localSurface.id, surfaces: [localSurface] },
          surfaces: [localSurface],
        },
        {
          ref: THREAD_B,
          memberKey: scopedThreadKey(THREAD_B),
          panel: { isOpen: true, activeSurfaceId: inheritedOnB.id, surfaces: [inheritedOnB] },
          surfaces: [inheritedOnB],
        },
        {
          ref: THREAD_REMOTE,
          memberKey: scopedThreadKey(THREAD_REMOTE),
          panel: { isOpen: true, activeSurfaceId: remoteSurface.id, surfaces: [remoteSurface] },
          surfaces: [remoteSurface],
        },
      ],
      activePreviewSessionsByThreadKey,
      existingVisibleColumnKeys: new Set(),
    });

    expect(plan.canonicalByArtifactKey.size).toBe(2);
    expect(plan.suppressedSurfaceIdsByMemberKey.get(scopedThreadKey(THREAD_B))).toEqual(
      new Set(["browser:tab-inherited"]),
    );
    expect(
      plan.suppressedSurfaceIdsByMemberKey.get(scopedThreadKey(THREAD_REMOTE)),
    ).toBeUndefined();

    const mergedB = resolveMemberPreviewSessions(
      THREAD_B,
      [inheritedOnB],
      activePreviewSessionsByThreadKey,
    );
    expect(mergedB["tab-inherited"]?.artifactItemId).toBe("item-local");
  });

  it("preserves the previous visible canonical column across visible-to-minimized transitions even when a duplicate is newer", () => {
    const sharedUrl = "http://127.0.0.1:4321/a/art_keeppos12345";
    const surfaceA = makePreviewSurface("tab-a");
    const surfaceB = makePreviewSurface("tab-b");
    const colA = groupToolColumnKey(THREAD_A, surfaceA.id);

    const plan = resolveMultiColumnGroupArtifacts({
      members: [
        {
          ref: THREAD_A,
          memberKey: scopedThreadKey(THREAD_A),
          panel: {
            isOpen: true,
            activeSurfaceId: null,
            surfaces: [surfaceA],
            minimizedSurfaceIds: [surfaceA.id],
          },
          surfaces: [surfaceA],
        },
        {
          ref: THREAD_B,
          memberKey: scopedThreadKey(THREAD_B),
          panel: {
            isOpen: true,
            activeSurfaceId: null,
            surfaces: [surfaceB],
            minimizedSurfaceIds: [surfaceB.id],
          },
          surfaces: [surfaceB],
        },
      ],
      activePreviewSessionsByThreadKey: {
        [scopedThreadKey(THREAD_A)]: makePreviewState([
          makeSnapshot({
            threadId: THREAD_A.threadId,
            tabId: "tab-a",
            url: sharedUrl,
            artifactItemId: "item-a",
            updatedAt: "2026-12-28T00:00:00.000Z",
          }),
        ]),
        [scopedThreadKey(THREAD_B)]: makePreviewState([
          makeSnapshot({
            threadId: THREAD_B.threadId,
            tabId: "tab-b",
            url: sharedUrl,
            artifactItemId: "item-b",
            updatedAt: "2026-12-28T00:10:00.000Z",
          }),
        ]),
      },
      // On the render right after clicking Minimize, previous layout still records colA in visibleColumnKeys.
      existingVisibleColumnKeys: new Set([colA]),
      existingShelvedColumnKeys: new Set(),
    });

    const key = closedArtifactIdentityKey(ENV_A, sharedUrl);
    expect(plan.canonicalByArtifactKey.get(key)?.canonical.columnKey).toBe(colA);
    expect(plan.suppressedSurfaceIdsByMemberKey.get(scopedThreadKey(THREAD_B))).toEqual(
      new Set(["browser:tab-b"]),
    );
  });

  it("prefers a confirmed active-source tab over already-mounted settled or missing/archived-source tabs", () => {
    const sharedUrl = "http://127.0.0.1:4321/a/art_settledvsact";
    const settledThreadId = ThreadId.make("thread-settled");
    const archivedThreadId = ThreadId.make("thread-archived");
    const settledSurface = makePreviewSurface("tab-settled");
    const archivedSurface = makePreviewSurface("tab-archived");
    const activeSurface = makePreviewSurface("tab-active");

    const plan = resolveMultiColumnGroupArtifacts({
      members: [
        {
          ref: THREAD_A,
          memberKey: scopedThreadKey(THREAD_A),
          panel: {
            isOpen: true,
            activeSurfaceId: activeSurface.id,
            surfaces: [settledSurface, archivedSurface, activeSurface],
          },
          surfaces: [settledSurface, archivedSurface, activeSurface],
        },
      ],
      activePreviewSessionsByThreadKey: {
        [scopedThreadKey(THREAD_A)]: makePreviewState([
          {
            ...makeSnapshot({
              threadId: THREAD_A.threadId,
              tabId: "tab-settled",
              url: sharedUrl,
              artifactItemId: "item-settled",
              updatedAt: "2026-12-28T00:00:00.000Z",
            }),
            artifactThreadId: settledThreadId,
          },
          {
            ...makeSnapshot({
              threadId: THREAD_A.threadId,
              tabId: "tab-archived",
              url: sharedUrl,
              artifactItemId: "item-archived",
              updatedAt: "2026-12-28T00:02:00.000Z",
            }),
            artifactThreadId: archivedThreadId,
          },
          makeSnapshot({
            threadId: THREAD_A.threadId,
            tabId: "tab-active",
            url: sharedUrl,
            artifactItemId: "item-active",
            updatedAt: "2026-12-28T00:05:00.000Z",
          }),
        ]),
      },
      existingVisibleColumnKeys: new Set([
        groupToolColumnKey(THREAD_A, settledSurface.id),
        groupToolColumnKey(THREAD_A, archivedSurface.id),
      ]),
      getSourceThreadActivity: (sourceRef) => {
        if (sourceRef.threadId === settledThreadId) return "inactive";
        if (sourceRef.threadId === archivedThreadId) return "unknown";
        return "active";
      },
    });

    const key = closedArtifactIdentityKey(ENV_A, sharedUrl);
    expect(plan.canonicalByArtifactKey.get(key)?.canonical.surface.id).toBe("browser:tab-active");
    expect(plan.suppressedSurfaceIdsByMemberKey.get(scopedThreadKey(THREAD_A))).toEqual(
      new Set(["browser:tab-settled", "browser:tab-archived"]),
    );
  });
});
