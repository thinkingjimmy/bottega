/**
 * [INPUT]: Thread-owned command projections and live provider sessions.
 * [OUTPUT]: Stops the selected commands from finished turns and reports provider failures.
 * [POS]: Resolves client task IDs before ThreadManagementService calls a provider.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  StopBackgroundCommandsError,
  type StopBackgroundCommandsInput,
} from "@t3tools/contracts/bottega";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import type { OrchestratorV2 } from "../orchestration-v2/Orchestrator.ts";
import type { ProviderSessionManagerV2 } from "../orchestration-v2/ProviderSessionManager.ts";

export function makeStopBackgroundCommands(
  orchestrator: OrchestratorV2["Service"],
  sessions: ProviderSessionManagerV2["Service"],
) {
  return Effect.fn("ThreadManagementService.stopBackgroundCommands")(function* (
    input: StopBackgroundCommandsInput,
  ) {
    const fail = (message: string, cause?: unknown) =>
      new StopBackgroundCommandsError({ threadId: input.threadId, message, cause });
    const records = yield* orchestrator
      .getThreadRecords(input.threadId, ["providerThreads", "runs", "turnItems"], {
        runStatuses: ["queued", "preparing", "starting", "running", "rolled_back"],
        turnItemTypes: ["command_execution"],
        turnItemStatuses: ["pending", "running", "waiting"],
      })
      .pipe(
        Effect.mapError((cause) => fail("Could not read the thread's background commands.", cause)),
      );
    if (records.thread.deletedAt !== null) return yield* fail("This thread was deleted.");
    const excludedRuns = new Set(records.runs.map((run) => run.id));
    const taskIds = new Set(input.taskIds);
    const stops = [];
    for (const item of records.turnItems) {
      const taskId = item.nativeItemRef?.nativeId;
      if (!taskId || !taskIds.has(taskId)) continue;
      if (item.runId === null || excludedRuns.has(item.runId)) {
        return yield* fail("This command does not belong to a finished turn.");
      }
      const owner = records.providerThreads.find((thread) => thread.id === item.providerThreadId);
      if (
        owner?.appThreadId !== input.threadId ||
        owner.driver !== "codex" ||
        !owner.providerSessionId
      ) {
        return yield* fail("This command has no independently stoppable terminal in this thread.");
      }
      const session = yield* sessions
        .get(owner.providerSessionId)
        .pipe(Effect.mapError((cause) => fail("Could not reach the command's provider.", cause)));
      if (Option.isNone(session) || !session.value.stopTask) {
        return yield* fail("The command's provider session is no longer available.");
      }
      stops.push(session.value.stopTask({ providerThread: owner, taskId }));
    }
    // Commands that already exited are absent. Retries act only on those that still run.
    yield* Effect.validate(stops, (stop) => stop, { concurrency: 4, discard: true }).pipe(
      Effect.mapError(([error]) => fail(error.message, error)),
    );
  });
}
