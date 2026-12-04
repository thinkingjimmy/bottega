/**
 * [INPUT]: An environment's saved provider settings and the selected environments' usage statuses.
 * [OUTPUT]: Whether any agent is allowed, and which way the Usage page asks for the rest.
 * [POS]: Pure decision behind the Usage page's first-run card and its new-agent rows.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ServerConfig } from "@t3tools/contracts";

export function hasAllowedUsageAccess(config: Pick<ServerConfig, "settings"> | null): boolean {
  if (config === null) return false;
  return Object.values(config.settings.providerInstances).some(
    (instance) => instance?.usageAccess === "allowed",
  );
}

/**
 * "first-run" while no selected environment has an allowed agent: there is nothing to show yet.
 * "new-agents" once one has: the report stays, and only the unanswered agents are asked for.
 */
export function usageAccessAsk(
  environments: readonly {
    readonly accessRequests: readonly unknown[];
    readonly hasAllowedAccess: boolean;
  }[],
): "first-run" | "new-agents" | null {
  if (!environments.some((environment) => environment.accessRequests.length > 0)) return null;
  return environments.some((environment) => environment.hasAllowedAccess)
    ? "new-agents"
    : "first-run";
}
