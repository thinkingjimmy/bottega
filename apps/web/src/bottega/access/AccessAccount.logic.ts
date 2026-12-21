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
