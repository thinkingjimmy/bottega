/**
 * [INPUT]: Proxy settings and DNS answers as the system gives them.
 * [OUTPUT]: Coverage for the two ways in which a proxy takes the traffic.
 * [POS]: A wrong yes would blame a proxy that the user does not have.
 * [PROTOCOL]: Update this header when making changes.
 */
import { expect, it } from "vite-plus/test";

import { isBehindProxy } from "./networkProxyCheck.ts";

it.each([
  { proxy: "DIRECT", address: "104.21.27.249", behind: false },
  { proxy: "PROXY 127.0.0.1:7897; DIRECT", address: "104.21.27.249", behind: true },
  { proxy: "DIRECT", address: "198.18.0.93", behind: true },
  { proxy: null, address: null, behind: false },
])("$proxy with $address: $behind", async ({ proxy, address, behind }) => {
  const answer = isBehindProxy("https://prod-1.bottegarelay.com", {
    resolveProxy: async () => proxy ?? Promise.reject(new Error("no answer")),
    lookup: async () => (address ? [{ address }] : Promise.reject(new Error("no network"))),
  });
  expect(await answer).toBe(behind);
});
