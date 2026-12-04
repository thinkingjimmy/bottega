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
  it("asks nothing when every agent has an answer", () => {
    expect(usageAccessAsk([{ accessRequests: [], hasAllowedAccess: true }])).toBeNull();
  });

  it("asks in one card while no agent is allowed", () => {
    expect(usageAccessAsk([{ accessRequests: ["codex"], hasAllowedAccess: false }])).toBe(
      "first-run",
    );
  });

  it("keeps the report and asks for new agents once one agent is allowed anywhere", () => {
    expect(
      usageAccessAsk([
        { accessRequests: ["codex", "cursor"], hasAllowedAccess: false },
        { accessRequests: [], hasAllowedAccess: true },
      ]),
    ).toBe("new-agents");
  });
});
