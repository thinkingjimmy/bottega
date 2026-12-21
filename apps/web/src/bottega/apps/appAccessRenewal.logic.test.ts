/**
 * [INPUT]: Deferred responses for renewable App grants.
 * [OUTPUT]: Checks coalescing and rejection of stale grants after document replacement.
 * [POS]: Unit tests for AppFrame access renewal.
 * [PROTOCOL]: Update this header when making changes.
 */

import { expect, it } from "vite-plus/test";
import { createAppAccessRenewal } from "./appAccessRenewal.logic";
import type { AppAccess } from "./appBridge";

it("shares one request for each mount and applies only the response for the live document", async () => {
  const renew = createAppAccessRenewal();
  const old = Promise.withResolvers<AppAccess>();
  const fresh = Promise.withResolvers<AppAccess>();
  let mount = "old";
  const applied: AppAccess[] = [];
  const options = {
    readMount: () => mount,
    request: (mount: string | undefined) => (mount === "old" ? old.promise : fresh.promise),
    apply: (access: AppAccess) => {
      applied.push(access);
    },
  };
  const first = renew(options);
  expect(renew(options)).toBe(first);
  mount = "new";
  const second = renew(options);
  expect(second).not.toBe(first);
  const current = {
    entryUrl: "https://host.example/new",
    fileUrlPrefix: "https://host.example/new/",
    expiresAt: 4_102_444_800_000,
  };
  old.resolve({
    entryUrl: "https://host.example/old",
    fileUrlPrefix: "https://host.example/old/",
    expiresAt: 4_102_444_800_000,
  });
  expect(await first).toBeUndefined();
  expect(renew(options)).toBe(second);
  fresh.resolve(current);
  expect(await second).toBe(current);
  expect(applied).toEqual([current]);
});
