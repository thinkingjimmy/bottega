/**
 * [INPUT]: The Codex process environment and Bottega's session MCP endpoint.
 * [OUTPUT]: The child environment with a proxy exception for that listener.
 * [POS]: Used when Bottega launches a Codex session.
 * [PROTOCOL]: Update this header when making changes.
 */

import { normalizeHostname } from "@t3tools/shared/hostClassification";
import { parseUrl } from "@t3tools/shared/url";

function includeHost(list: string | undefined, host: string): string {
  if (!list?.trim()) return host;
  const entries = list.split(",").map((entry) => entry.trim());
  return entries.includes("*") || entries.includes(host) ? list : `${list},${host}`;
}

export function codexMcpProxyEnvironment(
  environment: NodeJS.ProcessEnv,
  endpoint: string | undefined,
): NodeJS.ProcessEnv {
  const hostname = endpoint && parseUrl(endpoint)?.hostname;
  if (!hostname) return environment;

  // Codex can inherit a system proxy even when HTTP_PROXY is unset.
  const host = normalizeHostname(hostname);
  const upper = environment.NO_PROXY;
  const lower = environment.no_proxy;
  return {
    ...environment,
    NO_PROXY: includeHost(upper ?? lower, host),
    no_proxy: includeHost(lower ?? upper, host),
  };
}
