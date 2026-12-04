/**
 * [INPUT]: Codex environments and the endpoint issued to a test session.
 * [OUTPUT]: Regression coverage for proxy routing to Bottega's MCP tools.
 * [POS]: Tests the child process environment built by codexMcpProxy.
 * [PROTOCOL]: Update this header when making changes.
 */

import { expect, it } from "vite-plus/test";
import { codexMcpProxyEnvironment } from "./codexMcpProxy.ts";

it.each([
  {
    name: "keeps a configured proxy and its exceptions when the listener uses IPv6",
    endpoint: "http://[::1]:43123/mcp",
    environment: { HTTPS_PROXY: "http://proxy.example:8080", no_proxy: ".example.org" },
    expected: { NO_PROXY: ".example.org,::1", no_proxy: ".example.org,::1" },
  },
  {
    name: "adds a bound interface address only to lists that need it",
    endpoint: "http://192.0.2.10:43123/mcp",
    environment: { NO_PROXY: "localhost,192.0.2.10", no_proxy: ".example.org" },
    expected: { NO_PROXY: "localhost,192.0.2.10", no_proxy: ".example.org,192.0.2.10" },
  },
  {
    name: "honors a wildcard proxy exception",
    endpoint: "http://127.0.0.1:43123/mcp",
    environment: { NO_PROXY: "*" },
    expected: { NO_PROXY: "*", no_proxy: "*" },
  },
  {
    name: "keeps the original routing for a session without Bottega MCP",
    endpoint: undefined,
    environment: { NO_PROXY: ".example.org" },
    expected: {},
  },
])("$name", ({ environment, endpoint, expected }) => {
  expect(codexMcpProxyEnvironment(Object.freeze(environment), endpoint)).toEqual({
    ...environment,
    ...expected,
  });
});
