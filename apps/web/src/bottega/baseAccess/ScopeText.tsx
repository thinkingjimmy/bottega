/**
 * [INPUT]: The authorized query and optional selection size.
 * [OUTPUT]: A localized description shared by the approval card and permission list.
 * [POS]: Displays the operation and field of an aggregate without exposing row data.
 * [PROTOCOL]: Update this header when making changes.
 */
import { describeBaseQuery } from "@t3tools/client-runtime/bottega/base-access";
import type { BaseQuery } from "@t3tools/contracts/bottega";
import { part, plural, useGT } from "gt-react";

export function selectedRowCount(count: number, gt: ReturnType<typeof useGT>) {
  return gt`${plural({ count }, { one: part`${{ count }} row selected`, other: part`${{ count }} rows selected` })}`;
}

export function ScopeText({ query, count }: { query: BaseQuery; count?: number | undefined }) {
  const gt = useGT();
  const scope = describeBaseQuery(query, {
    searchIn: (term, fields) => gt`Search for “${{ term }}” in ${{ fields }}`,
    today: gt`Today`,
    yesterday: gt`Yesterday`,
    last7: gt`Last 7 days`,
    last30: gt`Last 30 days`,
    all: gt`All dates`,
    day: gt`Day viewed`,
    posts: gt`Authors, handles, post text, completeness, quotes, reposts and links`,
    count: gt`Count`,
    countDistinct: (field) => gt`Count distinct values in ${{ field }}`,
    distinctRows: (field) => gt`One row per value in ${{ field }}`,
    sum: gt`Sum`,
    avg: gt`Average`,
    empty: gt`is empty`,
    notEmpty: gt`is not empty`,
  });
  const text = count ? selectedRowCount(count, gt) + " · " + scope : scope;
  return <span className="break-words">{text}</span>;
}
