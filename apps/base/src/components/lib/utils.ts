/**
 * [INPUT]: Depends on clsx for conditional class lists and tailwind-merge for conflict resolution.
 * [OUTPUT]: Provides cn, the single class-merging helper every shared component composes its class strings with.
 * [POS]: Base UI primitive ported from the legacy UI package.
 * [PROTOCOL]: Update this header when making changes.
 */
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
