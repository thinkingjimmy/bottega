/**
 * [INPUT]: Enabled navigation tabs, localized title strings, Dynamic Type font scale, measured tab bounds, and tab transitions.
 * [OUTPUT]: Unit tests for Proposal A's editorial dual-title Track header logic.
 * [POS]: Guards dual-title mode degradation, width/Dynamic Type PR label fallback, active underline geometry, and iOS/Android glide detection.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it } from "vite-plus/test";

import {
  computeTrackHeaderIndicator,
  resolveTrackHeaderMode,
  resolveTrackHeaderPullRequestsLabel,
  resolveTrackHeaderTransitionFrom,
} from "./trackHeader.logic";

describe("trackHeader.logic", () => {
  it("shows editorial dual-title tabs only when both pullRequests and issues are enabled", () => {
    expect(resolveTrackHeaderMode(["threads", "pullRequests", "issues"])).toBe("tabs");
    expect(resolveTrackHeaderMode(["threads", "pullRequests"])).toBe("single");
    expect(resolveTrackHeaderMode(["threads", "issues"])).toBe("single");
    expect(resolveTrackHeaderMode(["threads"])).toBe("single");
  });

  it("keeps the full Pull requests title when width and font scale allow, falling back to compact when tight", () => {
    expect(
      resolveTrackHeaderPullRequestsLabel({
        fullLabel: "Pull requests",
        compactLabel: "PRs",
        issuesLabel: "Issues",
        availableWidth: 290,
        fontSize: 20,
        gap: 16,
      }),
    ).toBe("Pull requests");

    expect(
      resolveTrackHeaderPullRequestsLabel({
        fullLabel: "Pull requests",
        compactLabel: "PRs",
        issuesLabel: "Issues",
        availableWidth: 0,
        fontSize: 20,
        gap: 16,
      }),
    ).toBe("Pull requests");

    // 1.4x iOS Dynamic Type expands the full English pair past a 240pt header slot.
    expect(
      resolveTrackHeaderPullRequestsLabel({
        fullLabel: "Pull requests",
        compactLabel: "PRs",
        issuesLabel: "Issues",
        availableWidth: 240,
        fontSize: 20,
        fontScale: 1.4,
        gap: 16,
      }),
    ).toBe("PRs");

    expect(
      resolveTrackHeaderPullRequestsLabel({
        fullLabel: "Pull requesty",
        compactLabel: "PR-y",
        issuesLabel: "Zgłoszenia",
        availableWidth: 210,
        fontSize: 20,
        gap: 16,
      }),
    ).toBe("PR-y");
  });

  it("centers and clamps the active indicator bar beneath the measured tab", () => {
    expect(computeTrackHeaderIndicator({}, "pullRequests")).toBeNull();

    expect(
      computeTrackHeaderIndicator(
        {
          pullRequests: { x: 0, width: 120 },
          issues: { x: 136, width: 60 },
        },
        "pullRequests",
      ),
    ).toEqual({ x: 46, width: 28 });

    expect(
      computeTrackHeaderIndicator(
        {
          pullRequests: { x: 0, width: 120 },
          issues: { x: 136, width: 60 },
        },
        "issues",
      ),
    ).toEqual({ x: 156, width: 20 });

    expect(
      computeTrackHeaderIndicator({ pullRequests: { x: 4, width: 14 } }, "pullRequests"),
    ).toEqual({
      x: 4,
      width: 14,
    });
  });

  it("glides across retained iOS tabs and in-place Android app bar switches, but stays still on revisit or no-op renders", () => {
    // iOS retained tab becoming visible from sibling Track tab.
    expect(
      resolveTrackHeaderTransitionFrom({
        wasActive: false,
        isActive: true,
        previousTab: "issues",
        tab: "issues",
        lastActiveTrackTab: "pullRequests",
      }),
    ).toBe("pullRequests");

    // Returning to the same Track tab from another dock tab (Chats / Space / Settings).
    expect(
      resolveTrackHeaderTransitionFrom({
        wasActive: false,
        isActive: true,
        previousTab: "pullRequests",
        tab: "pullRequests",
        lastActiveTrackTab: "pullRequests",
      }),
    ).toBeNull();

    // Android shared WorkspaceAppBar switching props.tab in place while staying visible.
    expect(
      resolveTrackHeaderTransitionFrom({
        wasActive: true,
        isActive: true,
        previousTab: "pullRequests",
        tab: "issues",
        lastActiveTrackTab: "pullRequests",
      }),
    ).toBe("pullRequests");

    // Re-rendering while staying on the same visible tab does not re-trigger a glide.
    expect(
      resolveTrackHeaderTransitionFrom({
        wasActive: true,
        isActive: true,
        previousTab: "issues",
        tab: "issues",
        lastActiveTrackTab: "issues",
      }),
    ).toBeNull();
  });
});
