/**
 * [INPUT]: The host's linked account ID, known profiles, and computer slot usage.
 * [OUTPUT]: The linked account label and whether the account has room for another computer.
 * [POS]: Shared account state for the guide and device management.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as Schema from "effect/Schema";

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
