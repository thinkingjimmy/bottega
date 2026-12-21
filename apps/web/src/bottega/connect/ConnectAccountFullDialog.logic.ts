/**
 * [INPUT]: The account's relay listing, the relay discovery's reading of each computer, and this computer's id.
 * [OUTPUT]: The computers a full account offers to replace, and the one that is chosen before the user chooses.
 * [POS]: Pure logic of the "switch to this computer" dialog (ConnectAccountFullDialog.tsx).
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId } from "@t3tools/contracts";
import type { RelayClientEnvironmentRecord } from "@t3tools/contracts/relay";

export interface AccountFullChoice {
  readonly environmentId: EnvironmentId;
  readonly name: string;
  /** The relay could not reach the computer. It can still be replaced: it learns when it is back. */
  readonly offline: boolean;
}

/**
 * The account's other computers with remote control on, in the listing's order. `availability`
 * comes from the relay discovery; a computer that it has not checked yet is not called offline.
 */
export function accountFullChoices(input: {
  readonly listed: ReadonlyArray<RelayClientEnvironmentRecord>;
  readonly availability: (environmentId: EnvironmentId) => string | undefined;
  readonly thisEnvironmentId: EnvironmentId;
}): ReadonlyArray<AccountFullChoice> {
  return input.listed
    .filter(
      (environment) =>
        environment.environmentId !== input.thisEnvironmentId &&
        environment.endpoint.providerKind === "cloudflare_tunnel",
    )
    .map((environment) => ({
      environmentId: environment.environmentId,
      name: environment.label,
      offline: input.availability(environment.environmentId) === "offline",
    }));
}

/**
 * The choice the dialog starts with. A single computer needs no choosing. With several, the
 * user chooses: turning one off is theirs to decide. A choice that left the list is dropped.
 */
export function resolveAccountFullChoice(
  choices: ReadonlyArray<AccountFullChoice>,
  chosen: EnvironmentId | null,
): EnvironmentId | null {
  if (choices.length === 1) return choices[0]!.environmentId;
  return choices.some((choice) => choice.environmentId === chosen) ? chosen : null;
}
