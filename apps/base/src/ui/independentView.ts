/**
 * [INPUT]: Source-resolved calendar dates or relative view rules.
 * [OUTPUT]: Values used by the date picker, without a client time zone conversion.
 * [POS]: Table and chart toolbar presentation.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { BaseQuery } from "@t3tools/contracts/bottega";
export function viewDate(date: BaseQuery["date"]) {
  if (typeof date !== "object") return { value: date ?? "all" };
  const { start, end } = date;
  return { value: "fixed", label: start === end ? start : `${start} – ${end}` };
}
