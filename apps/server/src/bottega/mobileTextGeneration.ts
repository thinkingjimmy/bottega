/**
 * [INPUT]: Whether the client authorized a specific service for this action.
 * [OUTPUT]: A request-local restriction on implicit text generation fallback.
 * [POS]: Shared by mobile title, branch and review guide generation.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";

export const RequireApprovedService = Context.Reference<boolean>("bottega/RequireApprovedService", {
  defaultValue: () => false,
});

export const protectApprovedService =
  (required: boolean) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    required ? Effect.provideService(effect, RequireApprovedService, true) : effect;
