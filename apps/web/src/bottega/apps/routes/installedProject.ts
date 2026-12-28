/**
 * [INPUT]: Opaque installation and binding identifiers.
 * [OUTPUT]: A reserved surface key for panel persistence and standalone windows.
 * [POS]: Navigation only. The host resolves the binding again before opening it.
 * [PROTOCOL]: Update this header when making changes.
 */
import { InstalledAppId } from "@t3tools/contracts/bottega";
import * as Schema from "effect/Schema";
const installed = Schema.is(InstalledAppId);
export function installedProjectKey(installationId: InstalledAppId, bindingId: string) {
  return "installed@" + installationId + "@" + bindingId;
}
export function parseInstalledProjectKey(value: string) {
  const [prefix, installationId, bindingId, ...rest] = value.split("@");
  if (
    prefix !== "installed" ||
    !installed(installationId) ||
    !bindingId ||
    rest.length ||
    !/^[\w-]{8,128}$/.test(bindingId)
  )
    return;
  return { installationId, bindingId };
}
