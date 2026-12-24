/**
 * [INPUT]: ActionService and the authenticated WebSocket session metadata (sessionId, subject, granted scopes).
 * [OUTPUT]: WS RPC handler bindings for `bottega.actions.{listForScope,execute,subscribe}` enforcing human-operator identity.
 * [POS]: Keeps Action Cards WebSocket dispatch logic out of inherited `apps/server/src/ws.ts`.
 * [PROTOCOL]: Update this header when making changes.
 */

import { AuthOrchestrationOperateScope, type AuthEnvironmentScope } from "@t3tools/contracts/auth";
import {
  BottegaActionError,
  type BottegaActionExecuteInput,
  type BottegaActionScopeInput,
} from "@t3tools/contracts/bottega";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import type { ActionCaller, ActionService } from "./ActionService.ts";

const actionsUnavailable = () =>
  Effect.fail(
    new BottegaActionError({
      code: "INTERNAL_ERROR",
      message: "Action cards service is unavailable on this host.",
    }),
  );

export function makeActionWsHandlers(deps: {
  readonly actionService: ActionService["Service"] | undefined;
  readonly session: {
    readonly sessionId: string;
    readonly subject: string;
    readonly scopes: ReadonlyArray<AuthEnvironmentScope>;
  };
}) {
  const { actionService, session } = deps;
  const isMcpSubject =
    session.subject === "mcp-client" || session.subject.toLowerCase().startsWith("mcp");
  const caller: ActionCaller = {
    kind: isMcpSubject ? "mcp" : "human_client",
    sessionId: session.sessionId,
    subject: session.subject,
    canOperateThread: !isMcpSubject && session.scopes.includes(AuthOrchestrationOperateScope),
  };

  return {
    [WS_METHODS.actionsListForScope]: (input: BottegaActionScopeInput) =>
      actionService?.listForScope(input).pipe(Effect.map((actions) => ({ actions }))) ??
      actionsUnavailable(),
    [WS_METHODS.actionsExecute]: (input: BottegaActionExecuteInput) =>
      actionService?.execute(caller, input) ?? actionsUnavailable(),
    [WS_METHODS.actionsSubscribe]: (input: BottegaActionScopeInput) =>
      actionService?.subscribe(input) ?? Stream.empty,
  } as const;
}
