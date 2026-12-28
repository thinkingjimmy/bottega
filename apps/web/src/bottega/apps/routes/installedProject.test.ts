/**
 * [INPUT]: Host installation and project binding keys.
 * [OUTPUT]: Panel key round-trip and malformed-key coverage.
 * [POS]: Unit coverage for the installed App navigation namespace.
 * [PROTOCOL]: Update this header when making changes.
 */
import { expect, it } from "vite-plus/test";
import { installedProjectKey, parseInstalledProjectKey } from "./installedProject";

it("keeps two project installations distinct from published App IDs and window routes", () => {
  const key = installedProjectKey("inst_projecttest", "binding-01");
  expect(parseInstalledProjectKey(decodeURIComponent(encodeURIComponent(key)))).toEqual({
    installationId: "inst_projecttest",
    bindingId: "binding-01",
  });
  expect(parseInstalledProjectKey("notes")).toBeUndefined();
  expect(parseInstalledProjectKey(key + "@other")).toBeUndefined();
});
