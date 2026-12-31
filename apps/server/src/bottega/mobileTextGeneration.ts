/**
 * [INPUT]: The client-approved recipients attached to this operation.
 * [OUTPUT]: A request-local restriction on implicit text generation fallback.
 * [POS]: Shared by mobile titles, branch names, Git text and review guides.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ApprovedAi } from "@t3tools/contracts/bottega";
import { allowsAiService, mobileGenerationFailure } from "@t3tools/contracts/bottega";
import { TextGenerationError } from "@t3tools/contracts/git";
import type { Runner } from "@t3tools/provider-core/server/textGenerationOperations";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";

export const RequireApprovedService = Context.Reference<boolean>("bottega/RequireApprovedService", {
  defaultValue: () => false,
});

export const ApprovedTextRecipients = Context.Reference<readonly string[] | undefined>(
  "bottega/ApprovedTextRecipients",
  { defaultValue: () => undefined },
);

export const protectApprovedService =
  (required: boolean, approval?: ApprovedAi) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>) => {
    const guarded = approval
      ? Effect.provideService(effect, ApprovedTextRecipients, approval.helpers)
      : effect;
    return required || approval
      ? Effect.provideService(guarded, RequireApprovedService, true)
      : guarded;
  };

export const limitTextRunner = Effect.fnUntraced(function* (
  instanceId: string,
  config: { kind: string; baseUrl: string },
  run: Runner,
) {
  const approved = yield* ApprovedTextRecipients;
  if (!approved) return run;
  const service = {
    instanceId,
    driver: config.kind,
    displayName: new URL(config.baseUrl).origin,
    models: [],
  };
  return ((request) =>
    allowsAiService(approved, [service], request.modelSelection)
      ? run(request)
      : Effect.fail(
          new TextGenerationError({
            operation: request.operation,
            detail: mobileGenerationFailure.unavailable,
          }),
        )) satisfies Runner;
});
