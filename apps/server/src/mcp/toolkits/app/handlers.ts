/**
 * [INPUT]: AppToolkit, AppRegistry, AppCheck and the calling thread.
 * [OUTPUT]: Authorized App create, check, publication and error handlers.
 * [POS]: Scopes every tool to the same project as the caller's conversation.
 * [PROTOCOL]: Update this header when making changes.
 */

import { BOTTEGA_APP_TOOLS } from "@t3tools/contracts/bottega";
import { OrchestratorMcpFailure } from "@t3tools/contracts/orchestratorMcp";
import * as Effect from "effect/Effect";
import { AppCheck } from "../../../apps/check/AppCheck.ts";
import { AppRegistry } from "../../../apps/AppRegistry.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { loadCaller } from "../../threadAccess.ts";
import { AppToolkit } from "./tools.ts";

const caller = Effect.fn("AppToolkit.caller")(function* (write: boolean) {
  const { caller } = yield* loadCaller();
  if (caller === undefined)
    return yield* new OrchestratorMcpFailure({
      code: "thread_not_found",
      message: "Open a Bottega conversation to work on its Apps.",
    });
  if (write && caller.interactionMode === "plan")
    return yield* new OrchestratorMcpFailure({
      code: "capability_denied",
      message: "Switch to an editing mode before changing an App.",
    });
  return caller;
});

export const layer = McpToolAccess.toLayer(AppToolkit, {
  [BOTTEGA_APP_TOOLS.create]: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const thread = yield* caller(true);
      const registry = yield* AppRegistry;
      return yield* registry.create(thread.projectId, input);
    }),
  ),
  [BOTTEGA_APP_TOOLS.check]: McpToolAccess.readsAsCaller(({ id: appId, steps = [] }) =>
    Effect.gen(function* () {
      const { projectId } = yield* caller(false);
      const check = yield* AppCheck;
      return yield* check.check({ projectId, appId }, steps);
    }),
  ),
  [BOTTEGA_APP_TOOLS.publish]: McpToolAccess.actsAsCaller(({ id: appId }) =>
    Effect.gen(function* () {
      const thread = yield* caller(true);
      const check = yield* AppCheck;
      return yield* check.publish({ projectId: thread.projectId, appId }, thread.id);
    }),
  ),
  [BOTTEGA_APP_TOOLS.errors]: McpToolAccess.readsAsCaller(({ id: appId }) =>
    Effect.gen(function* () {
      const { projectId } = yield* caller(false);
      const registry = yield* AppRegistry;
      return yield* registry.errors({ projectId, appId });
    }),
  ),
});
