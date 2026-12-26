/**
 * [INPUT]: A manual connection's authenticated permissions and account link.
 * [OUTPUT]: Proof that adoption needs matching owner, tunnel, target, and access.
 * [POS]: Covers the independent-to-managed route boundary.
 * [PROTOCOL]: Update this header when making changes.
 */

import { AuthStandardClientScopes } from "@t3tools/contracts/auth";
import { expect, it } from "@effect/vitest";
import { matchesAccountRoute } from "./verifiedAccountRoute.ts";

it("never joins an independent pairing by name, address or environment id alone", () => {
  const link = {
    linked: true,
    cloudUserId: "account",
    relayUrl: "https://relay.example.test",
    tunnelHostname: "mini.example.test",
    remoteControl: "on" as const,
    managedTunnelActive: true,
    relayIssuer: null,
    publishAgentActivity: false,
  };
  const session = { authenticated: true, permissions: AuthStandardClientScopes };
  const input = {
    link,
    session,
    relayUrl: link.relayUrl,
    accountId: "account",
    endpoint: "https://mini.example.test",
    environmentId: "mini",
    reportedId: "mini",
  };
  expect(matchesAccountRoute(input)).toBe(true);
  for (const change of [
    { accountId: "other" },
    { reportedId: "other" },
    { endpoint: "http://mini.example.test" },
    { relayUrl: "https://another.example.test" },
    { endpoint: "https://other.example.test" },
    { session: { authenticated: true, permissions: ["orchestration:read"] as const } },
    { session: { ...session, authenticated: false } },
    { link: { ...link, linkRevoked: true } },
    { link: { ...link, remoteControl: "paused" as const } },
  ])
    expect(matchesAccountRoute({ ...input, ...change })).toBe(false);
});
