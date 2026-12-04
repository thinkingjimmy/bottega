/**
 * [INPUT]: Linked account IDs, viewer profiles, and computer slot usage.
 * [OUTPUT]: Checks displayed account identity and when a computer can retry joining.
 * [POS]: Unit tests for Sharing & access account presentation.
 * [PROTOCOL]: Update this header when making changes.
 */

import { expect, it } from "vite-plus/test";
import { isSharingAccountFull, linkedAccountLabel } from "./AccessAccount.logic";

it("only displays a profile that belongs to the host's linked account", () => {
  const owner = { id: "owner", label: "Owner" };
  const visitor = { id: "visitor", label: "Visitor" };
  expect(linkedAccountLabel("owner", { ...owner, label: "New name" }, owner)).toBe("New name");
  expect(linkedAccountLabel("owner", visitor, owner)).toBe("Owner");
  expect(linkedAccountLabel("owner", null, visitor)).toBe("owner");
  expect(linkedAccountLabel(null, owner, owner)).toBeNull();
});

it("keeps the join refusal until usage confirms a free slot", () => {
  expect(isSharingAccountFull(2, { used: 2, limit: 2 })).toBe(true);
  expect(isSharingAccountFull(2, { used: null, limit: 2 })).toBe(true);
  expect(isSharingAccountFull(2, { used: 1, limit: null })).toBe(true);
  expect(isSharingAccountFull(2, { used: 1, limit: 2 })).toBe(false);
  expect(isSharingAccountFull(null, { used: 2, limit: 2 })).toBe(false);
});
