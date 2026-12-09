/**
 * [INPUT]: The Bottega product identity.
 * [OUTPUT]: Product names, URL schemes, MCP server name, source repository, and T3 Code baseline version.
 * [POS]: Shared branding for the clients, host, and provider adapters.
 * [PROTOCOL]: Update this header when making changes.
 */

export const BOTTEGA_NAME = "Bottega";
export const BOTTEGA_UPSTREAM_VERSION = "0.1.15";
export const BOTTEGA_CONNECT_NAME = "Bottega Connect";
export const BOTTEGA_URL_SCHEME = "bottega";
export const BOTTEGA_MCP_SERVER_NAME = "bottega";
export const BOTTEGA_REPOSITORY = "thinkingjimmy/bottega";
export const BOTTEGA_REPOSITORY_URL = `https://github.com/${BOTTEGA_REPOSITORY}`;
export const BOTTEGA_WEBSITE_URL = "https://www.getbottega.app";

export function bottegaDesktopScheme(development: boolean): string {
  return development ? `${BOTTEGA_URL_SCHEME}-dev` : BOTTEGA_URL_SCHEME;
}
