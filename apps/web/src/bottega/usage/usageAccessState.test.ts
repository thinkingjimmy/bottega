/**
 * [INPUT]: usageAccessState's decisions.
 * [OUTPUT]: Cases for the first-run card and the new-agent rows on the Usage page.
 * [POS]: Unit tests beside the decision they cover.
 * [PROTOCOL]: Update this header when making changes.
 */
import { describe, expect, it } from "vite-plus/test";

import { hasAllowedUsageAccess, usageAccessAsk } from "./usageAccessState";

const config = (providerInstances: Record<string, { usageAccess?: "allowed" | "denied" }>) =>
  ({ settings: { providerInstances } }) as unknown as Parameters<typeof hasAllowedUsageAccess>[0];

describe("hasAllowedUsageAccess", () => {
  it("is false until settings load and while no agent is allowed", () => {
    expect(hasAllowedUsageAccess(null)).toBe(false);
    expect(hasAllowedUsageAccess(config({ codex: { usageAccess: "denied" }, cursor: {} }))).toBe(
      false,
    );
  });

  it("is true once any agent is allowed", () => {
    expect(
      hasAllowedUsageAccess(
        config({ codex: { usageAccess: "denied" }, antigravity: { usageAccess: "allowed" } }),
      ),
    ).toBe(true);
  });
});

describe("usageAccessAsk", () => {
  const ready = {
    accessRequests: [] as readonly string[],
    hasAllowedAccess: false,
    isPending: false,
    canReadDiagnostics: true,
    isConnected: true,
    error: null,
    summary: { buckets: [], sources: [] },
  } satisfies Parameters<typeof usageAccessAsk>[0][number];

  it("asks nothing when every agent has an answer", () => {
    expect(usageAccessAsk([{ ...ready, hasAllowedAccess: true }])).toBeNull();
  });

  it("asks in one card when no agent is allowed and the report is ready", () => {
    expect(usageAccessAsk([{ ...ready, accessRequests: ["codex"] }])).toBe("first-run");
  });

  it("keeps the report and asks for new agents once one agent is allowed anywhere", () => {
    expect(
      usageAccessAsk([
        { ...ready, accessRequests: ["codex", "cursor"] },
        { ...ready, hasAllowedAccess: true },
      ]),
    ).toBe("new-agents");
  });

  it("waits for another environment's session before showing the first-run question", () => {
    expect(
      usageAccessAsk([
        { ...ready, accessRequests: ["codex"] },
        {
          ...ready,
          isConnected: false,
          isPending: true,
          canReadDiagnostics: false,
          summary: null,
        },
      ]),
    ).toBeNull();
  });

  it("keeps requests visible with a completed report during refresh", () => {
    expect(
      usageAccessAsk([
        { ...ready, accessRequests: ["codex"], hasAllowedAccess: true, isPending: true },
        { ...ready, isConnected: false, isPending: true, summary: null },
      ]),
    ).toBe("new-agents");
  });
});
