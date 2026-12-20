/**
 * [INPUT]: The host's linked account ID, known profiles, and computer slot usage.
 * [OUTPUT]: The linked account label, whether the account has room for another computer, and what a look at this computer says about a switch of remote control that waits for its confirmation.
 * [POS]: Shared account state for the guide and device management.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentCloudLinkStateResult } from "@t3tools/contracts";
import * as Schema from "effect/Schema";

import { isManagedTunnelActive } from "~/cloud/t3ConnectState";

export const SharingAccountProfile = Schema.Struct({ id: Schema.String, label: Schema.String });
type Profile = typeof SharingAccountProfile.Type;

export function linkedAccountLabel(
  id: string | null,
  viewer: Profile | null,
  saved: Profile | null,
) {
  if (id === null) return null;
  if (viewer?.id === id) return viewer.label;
  return saved?.id === id ? saved.label : id;
}

export function isSharingAccountFull(
  tunnelLimit: number | null,
  { used, limit }: { readonly used: number | null; readonly limit: number | null },
): boolean {
  return tunnelLimit !== null && !(used !== null && limit !== null && used < limit);
}

type TunnelUsage = { readonly used: number | null; readonly limit: number | null };

/**
 * True when turning remote control on here would be refused: the relay refused it before and
 * no place was freed since, or the account's listing shows every place taken. The relay has
 * the last word: it answers "not full" when this reading is out of date.
 */
export function sharingAccountReadsFull(tunnelLimit: number | null, usage: TunnelUsage): boolean {
  return (
    isSharingAccountFull(tunnelLimit, usage) ||
    (usage.used !== null && usage.limit !== null && usage.used >= usage.limit)
  );
}

/**
 * A switch of remote control to this computer, after its link was made and before the
 * computer confirmed it. "switched": the relay's listing shows this computer as on.
 * "failed": the computer turned its tunnel off again, which it does when the relay refuses
 * the confirmation. `linkState` must be a reading from after the link, or null.
 */
export function remoteControlSwitchProgress(input: {
  readonly linkState: EnvironmentCloudLinkStateResult | null;
  readonly listedTunnelActive: boolean;
}): "switched" | "failed" | "waiting" {
  if (input.linkState === null) return "waiting";
  if (!isManagedTunnelActive(input.linkState, undefined)) return "failed";
  return input.listedTunnelActive ? "switched" : "waiting";
}
