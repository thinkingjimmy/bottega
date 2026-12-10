import { describe, expect, it } from "vite-plus/test";

import { isManagedEndpointHostname, RELAY_WORKER_OBSERVABILITY } from "./deploymentConfig.ts";

describe("relay Worker observability", () => {
  it("keeps Workers Logs off", () => {
    expect(RELAY_WORKER_OBSERVABILITY).toEqual({
      enabled: false,
      logs: { enabled: false, invocationLogs: false },
    });
  });
});

describe("managed endpoint names", () => {
  it("rejects hostnames outside the relay zone", () => {
    expect(isManagedEndpointHostname("internal.example.net", "example.com")).toBe(false);
    expect(isManagedEndpointHostname("example.com.attacker.test", "example.com")).toBe(false);
    expect(isManagedEndpointHostname("dev-julius.example.com.", "example.com")).toBe(false);
  });
});
