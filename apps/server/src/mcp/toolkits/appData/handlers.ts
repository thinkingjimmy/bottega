/**
 * [INPUT]: A live MCP invocation, provider credential, task reference and structured arguments.
 * [OUTPUT]: Requests, authorized rows or a proposal pending a separate user decision.
 * [POS]: Binds each Base tool call to its real execution and hides internal errors.
 * [PROTOCOL]: Update this header when making changes.
 */
import { BaseAccessTools } from "@t3tools/contracts/bottega";
import { OrchestratorMcpFailure } from "@t3tools/contracts/orchestratorMcp";
import * as Schema from "effect/Schema";
import * as Effect from "effect/Effect";
import { BaseAccessService } from "../../../bottega/baseAccess/BaseAccessService.ts";
import { AccessError, type Task } from "../../../bottega/baseAccess/BaseAccessStore.ts";
import { McpInvocationContext } from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { loadCaller } from "../../threadAccess.ts";
import { AppDataToolkit } from "./tools.ts";

const isAccessError = Schema.is(AccessError);
const withTask = Effect.fn("BaseAccess.withTask")(
  function* <A, E>(
    ref: string,
    run: (service: BaseAccessService["Service"], task: Task) => Effect.Effect<A, E>,
  ) {
    const { thread, inlineQuestion, client } = yield* McpInvocationContext;
    const access = yield* Effect.serviceOption(BaseAccessService);
    if (!thread || client || thread.subagent || inlineQuestion || access._tag === "None")
      return yield* new AccessError({ code: "unavailable" });
    const { caller } = yield* loadCaller();
    if (!caller?.activeRunId) return yield* new AccessError({ code: "ended" });
    const task = yield* access.value.resolve({
      threadId: thread.threadId,
      runId: caller.activeRunId,
      sessionId: thread.providerSessionId,
      provider: thread.providerInstanceId,
      ref,
    });
    return yield* run(access.value, task);
  },
  Effect.mapError(
    (e) =>
      new OrchestratorMcpFailure({
        code: "invalid_request",
        message: `Base request could not be fulfilled (${isAccessError(e) ? e.code : "unavailable"}). Do not attempt another access method.`,
      }),
  ),
);
export const layer = McpToolAccess.toLayer(AppDataToolkit, {
  [BaseAccessTools.request]: McpToolAccess.readsAsCaller(({ taskRef, ...intent }) =>
    withTask(taskRef, (service, task) => service.request(task, intent)),
  ),
  [BaseAccessTools.read]: McpToolAccess.readsAsCaller(({ taskRef, requestId, cursor }) =>
    withTask(taskRef, (service, task) => service.read(task, requestId, cursor)),
  ),
  [BaseAccessTools.propose]: McpToolAccess.actsAsCaller(({ taskRef, ...draft }) =>
    withTask(taskRef, (service, task) => service.propose(task, draft)),
  ),
});
