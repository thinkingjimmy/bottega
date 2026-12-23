/**
 * [INPUT]: CodexAdapter imageGeneration lifecycle events and an optional ThreadGeneratedMedia service.
 * [OUTPUT]: Single-call helpers for registering generated images, binding/completing/terminating pending Base writebacks, and expiring residual armed jobs.
 * [POS]: Keeps Bottega generated-media lifecycle logic out of the inherited CodexAdapter file.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import * as Effect from "effect/Effect";
import type { ThreadGeneratedMedia } from "./threadGeneratedMedia.ts";

export interface CodexImageGenerationOutcome {
  readonly id: string;
  readonly savedPath?: string | null | undefined;
  readonly status?: string | undefined;
  readonly failure?: { readonly type: string } | null | undefined;
}

export const onCodexImageGenerationStarted = Effect.fn(
  "CodexGeneratedMedia.onImageGenerationStarted",
)(function* (
  threadGeneratedMedia: ThreadGeneratedMedia["Service"] | undefined,
  input: {
    readonly threadId: ThreadId;
    readonly runId: RunId;
    readonly sourceItemId: string;
    readonly isSubagent?: boolean | undefined;
  },
) {
  if (threadGeneratedMedia === undefined) return;
  // Codex built-in imageGeneration has no requestId. Main-turn serial items confirm serial
  // attribution (while ThreadGeneratedMedia still rejects concurrent candidates or mixed keyed
  // runs); provider-native subagent items are marked ambiguous so they cannot steal parent jobs.
  yield* threadGeneratedMedia.onImageGenerationStarted({
    threadId: input.threadId,
    runId: input.runId,
    sourceItemId: input.sourceItemId,
    attribution: input.isSubagent ? "ambiguous" : "exclusive_serial",
  });
});

export const registerCodexCompletedImage = Effect.fn("CodexGeneratedMedia.registerCompletedImage")(
  function* (
    threadGeneratedMedia: ThreadGeneratedMedia["Service"] | undefined,
    input: {
      readonly threadId: ThreadId;
      readonly item: CodexImageGenerationOutcome;
    },
  ) {
    const { id, savedPath, status, failure } = input.item;
    if (
      !savedPath?.trim() ||
      status !== "completed" ||
      failure != null ||
      threadGeneratedMedia === undefined
    ) {
      return undefined;
    }
    const registered = yield* threadGeneratedMedia
      .registerGeneratedImage({
        threadId: input.threadId,
        sourceItemId: id,
        sourcePath: savedPath,
      })
      .pipe(
        Effect.catch((error) =>
          Effect.logWarning("bottega.thread-generated-image-register-failed", {
            threadId: input.threadId,
            sourceItemId: id,
            error,
          }).pipe(Effect.as(undefined)),
        ),
      );
    return registered?.threadAttachmentId;
  },
);

export const settleCodexCompletedImage = Effect.fn("CodexGeneratedMedia.settleCompletedImage")(
  function* (
    threadGeneratedMedia: ThreadGeneratedMedia["Service"] | undefined,
    input: {
      readonly threadId: ThreadId;
      readonly runId: RunId;
      readonly item: CodexImageGenerationOutcome;
      readonly threadAttachmentId: string | undefined;
      readonly settled: boolean;
      readonly remainingRunningCount: number;
    },
  ) {
    if (threadGeneratedMedia === undefined) return;
    const { id, savedPath, status, failure } = input.item;
    if (status === "completed" && failure == null && input.threadAttachmentId !== undefined) {
      yield* threadGeneratedMedia.onImageGenerationCompleted({
        threadId: input.threadId,
        runId: input.runId,
        sourceItemId: id,
        threadAttachmentId: input.threadAttachmentId,
        savedPath: savedPath ?? undefined,
      });
    } else {
      yield* threadGeneratedMedia.onImageGenerationTerminated({
        threadId: input.threadId,
        runId: input.runId,
        sourceItemId: id,
        outcome: status === "cancelled" ? "cancelled" : "failed",
        reason:
          failure != null
            ? `Image generation failed (${failure.type}).`
            : status === "cancelled"
              ? "Image generation cancelled."
              : "Image generation did not produce a saved file.",
      });
    }
    if (input.settled && input.remainingRunningCount === 0) {
      yield* threadGeneratedMedia.expireResidualArmed({
        threadId: input.threadId,
        runId: input.runId,
      });
    }
  },
);

export const clearCodexImageWork = Effect.fn("CodexGeneratedMedia.clearImageWork")(function* (
  threadGeneratedMedia: ThreadGeneratedMedia["Service"] | undefined,
  input: {
    readonly threadId: ThreadId;
    readonly runId: RunId;
    readonly runningItemIds: Iterable<string>;
  },
) {
  if (threadGeneratedMedia === undefined) return;
  for (const id of input.runningItemIds) {
    yield* threadGeneratedMedia.onImageGenerationTerminated({
      threadId: input.threadId,
      runId: input.runId,
      sourceItemId: id,
      outcome: "cancelled",
      reason: "Image generation cancelled.",
    });
  }
  yield* threadGeneratedMedia.expireResidualArmed({
    threadId: input.threadId,
    runId: input.runId,
  });
});

export const expireCodexResidualArmed = Effect.fn("CodexGeneratedMedia.expireResidualArmed")(
  function* (
    threadGeneratedMedia: ThreadGeneratedMedia["Service"] | undefined,
    input: {
      readonly threadId: ThreadId;
      readonly runId: RunId;
      readonly hasRunningImages: boolean;
    },
  ) {
    if (threadGeneratedMedia === undefined || input.hasRunningImages) return;
    yield* threadGeneratedMedia.expireResidualArmed({
      threadId: input.threadId,
      runId: input.runId,
    });
  },
);
