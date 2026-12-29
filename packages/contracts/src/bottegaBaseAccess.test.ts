/**
 * [INPUT]: Queries selected in an existing project table.
 * [OUTPUT]: Checks the wire format for filters and aggregates.
 * [POS]: The native and desktop project grids use the same Base query protocol.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as Schema from "effect/Schema";
import { expect, it } from "vite-plus/test";
import { BaseQuery } from "./bottegaBaseAccess.ts";

const decode = Schema.decodeUnknownSync(BaseQuery);

it("keeps empty field predicates and averages in project chart references", () => {
  const query = {
    filters: [
      { field: "notes", op: "empty", value: null },
      { field: "title", op: "notEmpty", value: null },
    ],
    aggregate: { group: "category", fn: "avg", field: "amount" },
  };
  expect(decode(query)).toEqual(query);
});
