/**
 * [INPUT]: Enabled navigation tabs.
 * [OUTPUT]: Unit tests for Proposal 1's Track header capsule vs single-capability title degradation.
 * [POS]: Guards header capsule mode selection when PRs and/or Issues are enabled.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it } from "vite-plus/test";

import { resolveTrackHeaderMode } from "./trackHeader.logic";

describe("trackHeader.logic", () => {
  it("shows the PRs | Issues capsule only when both pullRequests and issues are enabled", () => {
    expect(resolveTrackHeaderMode(["threads", "pullRequests", "issues"])).toBe("capsule");
    expect(resolveTrackHeaderMode(["threads", "pullRequests"])).toBe("single");
    expect(resolveTrackHeaderMode(["threads", "issues"])).toBe("single");
    expect(resolveTrackHeaderMode(["threads"])).toBe("single");
  });
});
