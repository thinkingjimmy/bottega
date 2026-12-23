/**
 * [INPUT]: Entry origins (thread/space/pinned), bound thread states, live shell hints, and collaboration triggers.
 * [OUTPUT]: Unit tests for Ask agent visibility, settled-thread Send to agent guard, and Space/Dock threadState routing.
 * [POS]: Covers pure mobile Open Artifact collaboration decisions without rendering native components.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";

import {
  resolveArtifactCollaborationDecision,
  resolveArtifactCollaborationThread,
  resolveArtifactPreviewEntryOrigin,
  shouldShowAskAgentButton,
} from "./artifactCollaboration.logic";

const THREAD_ACTIVE = "thread-active" as ThreadId;
const THREAD_SETTLED = "thread-settled" as ThreadId;
const THREAD_ARCHIVED = "thread-archived" as ThreadId;

describe("artifactCollaboration.logic", () => {
  it("hides Ask agent for Thread entries and shows it for Space and pinned entries", () => {
    expect(
      resolveArtifactPreviewEntryOrigin({ hasThreadArtifact: true, spaceArtifact: undefined }),
    ).toBe("thread");
    expect(shouldShowAskAgentButton("thread")).toBe(false);
    expect(shouldShowAskAgentButton("space")).toBe(true);
    expect(shouldShowAskAgentButton("pinned")).toBe(true);
    expect(shouldShowAskAgentButton(null)).toBe(false);
  });

  it("blocks Send to agent on a settled thread opened from Thread without silently waking it", () => {
    expect(
      resolveArtifactCollaborationDecision({
        origin: "thread",
        trigger: "ask-agent",
        threadId: THREAD_SETTLED,
        threadState: "settled",
      }),
    ).toEqual({ kind: "noop" });

    expect(
      resolveArtifactCollaborationDecision({
        origin: "thread",
        trigger: "send-to-agent",
        threadId: THREAD_SETTLED,
        threadState: "settled",
      }),
    ).toEqual({ kind: "blocked-settled-thread" });

    expect(
      resolveArtifactCollaborationDecision({
        origin: "thread",
        trigger: "send-to-agent",
        threadId: THREAD_ACTIVE,
        threadState: "active",
      }),
    ).toEqual({ kind: "allow-thread-send" });
  });

  it("routes Space and pinned Ask agent / Send to agent actions across active, none, settled, and archived states", () => {
    for (const origin of ["space", "pinned"] as const) {
      for (const trigger of ["ask-agent", "send-to-agent"] as const) {
        expect(
          resolveArtifactCollaborationDecision({
            origin,
            trigger,
            threadId: THREAD_ACTIVE,
            threadState: "active",
            threadTitle: "Design review",
          }),
        ).toEqual({ kind: "navigate-thread", threadId: THREAD_ACTIVE });

        expect(
          resolveArtifactCollaborationDecision({
            origin,
            trigger,
            threadId: undefined,
            threadState: "none",
          }),
        ).toEqual({ kind: "adopt-new-thread" });

        expect(
          resolveArtifactCollaborationDecision({
            origin,
            trigger,
            threadId: THREAD_SETTLED,
            threadState: "settled",
            threadTitle: "Sprint planning",
          }),
        ).toEqual({
          kind: "prompt-reopen-or-adopt",
          threadState: "settled",
          threadTitle: "Sprint planning",
        });

        expect(
          resolveArtifactCollaborationDecision({
            origin,
            trigger,
            threadId: THREAD_ARCHIVED,
            threadState: "archived",
            threadTitle: "Q4 prototype",
          }),
        ).toEqual({
          kind: "prompt-reopen-or-adopt",
          threadState: "archived",
          threadTitle: "Q4 prototype",
        });
      }
    }
  });

  it("prefers live thread shell archivedAt/settledAt/settledOverride over stale artifact metadata", () => {
    expect(
      resolveArtifactCollaborationThread({
        artifact: {
          threadId: THREAD_ACTIVE,
          threadState: "active",
          threadTitle: "Old title",
        },
        liveShell: {
          title: "Updated title",
          settledAt: "2026-12-10T00:00:00.000Z",
          archivedAt: null,
          settledOverride: null,
        },
      }),
    ).toEqual({
      threadId: THREAD_ACTIVE,
      threadState: "settled",
      threadTitle: "Updated title",
    });

    // settledOverride === "settled" must be detected even when settledAt is null.
    expect(
      resolveArtifactCollaborationThread({
        artifact: {
          threadId: THREAD_ACTIVE,
          threadState: "active",
          threadTitle: "Old title",
        },
        liveShell: {
          title: "Manually settled",
          settledAt: null,
          archivedAt: null,
          settledOverride: "settled",
        },
      }),
    ).toEqual({
      threadId: THREAD_ACTIVE,
      threadState: "settled",
      threadTitle: "Manually settled",
    });

    // settledOverride === "active" explicitly overrides a stale settled artifact snapshot.
    expect(
      resolveArtifactCollaborationThread({
        artifact: {
          threadId: THREAD_SETTLED,
          threadState: "settled",
          threadTitle: "Reopened thread",
        },
        liveShell: {
          title: "Reopened thread",
          settledAt: "2026-12-09T00:00:00.000Z",
          archivedAt: null,
          settledOverride: "active",
        },
      }),
    ).toEqual({
      threadId: THREAD_SETTLED,
      threadState: "active",
      threadTitle: "Reopened thread",
    });

    expect(
      resolveArtifactCollaborationThread({
        artifact: {
          threadId: THREAD_ACTIVE,
          threadState: "active",
          threadTitle: "Old title",
        },
        liveShell: {
          title: "Archived thread",
          settledAt: null,
          archivedAt: "2026-12-11T00:00:00.000Z",
          settledOverride: "settled",
        },
      }),
    ).toEqual({
      threadId: THREAD_ACTIVE,
      threadState: "archived",
      threadTitle: "Archived thread",
    });
  });
});
