/**
 * [INPUT]: A join refusal and usage snapshots before and after a slot is freed.
 * [OUTPUT]: Checks whether the account can retry joining a computer.
 * [POS]: Unit tests for the Sharing & access account limit.
 * [PROTOCOL]: Update this header when making changes.
 */

import { expect, it } from "vite-plus/test";
import { isSharingAccountFull } from "./AccessAccount.logic";

it("keeps the join refusal until usage confirms a free slot", () => {
  expect(isSharingAccountFull(2, { used: 2, limit: 2 })).toBe(true);
  expect(isSharingAccountFull(2, { used: null, limit: 2 })).toBe(true);
  expect(isSharingAccountFull(2, { used: 1, limit: null })).toBe(true);
  expect(isSharingAccountFull(2, { used: 1, limit: 2 })).toBe(false);
  expect(isSharingAccountFull(null, { used: 2, limit: 2 })).toBe(false);
});
