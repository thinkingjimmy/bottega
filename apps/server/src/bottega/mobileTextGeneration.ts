/**
 * [INPUT]: The client-approved recipients attached to this operation.
 * [OUTPUT]: A request-local restriction on implicit text generation fallback.
 * [POS]: Shared by mobile titles, branch names, Git text and review guides.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ApprovedAi } from "@t3tools/contracts/bottegaAiSharing";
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
