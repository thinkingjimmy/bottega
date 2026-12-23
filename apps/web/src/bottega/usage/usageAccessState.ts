/**
 * [INPUT]: An environment's saved provider settings and the selected environments' usage statuses.
 * [OUTPUT]: Whether any agent is allowed, and which way the Usage page asks for the rest.
 * [POS]: Pure decision behind the Usage page's first-run card and its new-agent rows.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ServerConfig } from "@t3tools/contracts/server";
import type { UsageSummary } from "@t3tools/contracts/usage";

export function hasAllowedUsageAccess(config: Pick<ServerConfig, "settings"> | null): boolean {
  if (config === null) return false;
  return Object.values(config.settings.providerInstances).some(
    (instance) => instance?.usageAccess === "allowed",
  );
}

/** Asks after the report has loaded, with inline requests when usage is already allowed. */
export function usageAccessAsk(
  environments: readonly {
    readonly accessRequests: readonly unknown[];
    readonly hasAllowedAccess?: boolean;
    readonly canReadDiagnostics: boolean;
    readonly isConnected: boolean;
    readonly isPending: boolean;
    readonly error: string | null;
    readonly summary: Pick<UsageSummary, "buckets" | "sources"> | null;
  }[],
): "first-run" | "new-agents" | null {
  if (!environments.some((environment) => environment.accessRequests.length > 0)) return null;

  const loading = environments.some((environment) => {
    if (!environment.isPending || environment.error !== null) return false;
    if (!environment.canReadDiagnostics) return true;
    if (!environment.isConnected) return false;
    // A provisional answer can contain requests while the first scan is still finding figures.
    const { summary } = environment;
    return summary === null || summary.sources.some((source) => source.refreshing === true);
  });
  if (loading) return null;

  return environments.some(
    (environment) => environment.hasAllowedAccess || (environment.summary?.buckets.length ?? 0) > 0,
  )
    ? "new-agents"
    : "first-run";
}
