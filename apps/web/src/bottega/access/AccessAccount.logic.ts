/**
 * [INPUT]: The last refusal to join the account and the current computer slot usage.
 * [OUTPUT]: Whether the account still has no room for another computer.
 * [POS]: Shared account state for the guide and device management.
 * [PROTOCOL]: Update this header when making changes.
 */

export function isSharingAccountFull(
  tunnelLimit: number | null,
  { used, limit }: { readonly used: number | null; readonly limit: number | null },
): boolean {
  return tunnelLimit !== null && !(used !== null && limit !== null && used < limit);
}
