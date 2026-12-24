import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import type { VcsInitInput } from "@t3tools/contracts/git";
import {
  type VcsDriverKind,
  type VcsError,
  VcsRepositoryDetectionError,
  VcsUnsupportedOperationError,
} from "@t3tools/contracts/vcs";
// bottega: Existing ledgers need repository-local protection when Git is enabled.
import { protectProjectFolder } from "../projectDb/ProjectFolder.ts";
import * as VcsDriverRegistry from "./VcsDriverRegistry.ts";

export class VcsProvisioningService extends Context.Service<
  VcsProvisioningService,
  {
    readonly initRepository: (input: VcsInitInput) => Effect.Effect<void, VcsError>;
  }
>()("bottega/vcs/VcsProvisioningService") {}

function resolveRequestedKind(
  kind: VcsDriverKind | undefined,
): Effect.Effect<VcsDriverKind, VcsUnsupportedOperationError> {
  if (kind === undefined) {
    return Effect.succeed("git");
  }
  if (kind === "unknown") {
    return Effect.fail(
      new VcsUnsupportedOperationError({
        operation: "VcsProvisioningService.resolveRequestedKind",
        kind,
        detail: "A concrete VCS driver kind is required for repository provisioning.",
      }),
    );
  }
  return Effect.succeed(kind);
}

/** @public */
export const make = Effect.gen(function* () {
  const registry = yield* VcsDriverRegistry.VcsDriverRegistry;

  const initRepository: VcsProvisioningService["Service"]["initRepository"] = Effect.fn(
    "VcsProvisioningService.initRepository",
  )(function* (input) {
    const kind = yield* resolveRequestedKind(input.kind);
    const driver = yield* registry.get(kind);
    yield* driver.initRepository(input);
    // bottega: Complete protection before callers refresh the new repository's status.
    if (kind === "git") {
      yield* Effect.tryPromise({
        try: () => protectProjectFolder(input.cwd),
        catch: (cause) =>
          new VcsRepositoryDetectionError({
            operation: "VcsProvisioningService.initRepository",
            cwd: input.cwd,
            detail:
              cause instanceof Error
                ? `Git was initialized. ${cause.message}`
                : "Git was initialized. Could not verify that it ignores .bottega/.",
            cause,
          }),
      });
    }
  });

  return VcsProvisioningService.of({
    initRepository,
  });
});

export const layer = Layer.effect(VcsProvisioningService, make);
