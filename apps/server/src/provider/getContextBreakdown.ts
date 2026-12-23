/**
 * [INPUT]: The active provider thread projection and the live session manager.
 * [OUTPUT]: A context breakdown when the requested conversation still owns a live report.
 * [POS]: Read-only thread management operation for local and remote clients.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { GetContextBreakdownInput } from "@t3tools/contracts/bottega";
import { OrchestrationV2GetThreadProjectionError } from "@t3tools/contracts/orchestrationV2";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import type { OrchestratorV2 } from "../orchestration-v2/Orchestrator.ts";
import type { ProviderSessionManagerV2 } from "../orchestration-v2/ProviderSessionManager.ts";

export function makeGetContextBreakdown(
  orchestrator: OrchestratorV2["Service"],
  sessions: ProviderSessionManagerV2["Service"],
) {
  return Effect.fn("ThreadManagementService.getContextBreakdown")(function* (
    input: GetContextBreakdownInput,
  ) {
    const { thread, providerThreads } = yield* orchestrator
      .getThreadRecords(input.threadId, ["providerThreads"])
      .pipe(
        Effect.mapError(
          (cause) =>
            new OrchestrationV2GetThreadProjectionError({
              threadId: input.threadId,
              message: "Could not load the thread's context usage.",
              cause,
            }),
        ),
      );
    if (thread.deletedAt !== null || thread.activeProviderThreadId !== input.providerThreadId)
      return null;
    const owner = providerThreads.find(
      (row) => row.id === input.providerThreadId && row.appThreadId === input.threadId,
    );
    if (!owner?.providerSessionId) return null;
    const session = Option.getOrNull(
      yield* sessions.get(owner.providerSessionId).pipe(Effect.orElseSucceed(() => Option.none())),
    );
    if (!session?.getContextBreakdown) return null;
    return yield* session.getContextBreakdown(owner).pipe(
      Effect.timeout("3 seconds"),
      Effect.orElseSucceed(() => null),
    );
  });
}
