/**
 * [INPUT]: resolveLaneRowLines from ./laneRowModel and resolveSidebarRowLayout from @t3tools/client-runtime/thread-row-layout.
 * [OUTPUT]: Unit tests for folder/outline stray-spacer trimming and card line resolution.
 * [POS]: Unit test suite for apps/web/src/bottega/sidebar/rows/laneRowModel.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import { describe, expect, it } from "vite-plus/test";
import { resolveSidebarRowLayout } from "@t3tools/client-runtime/thread-row-layout";

import { resolveLaneRowLines } from "./laneRowModel";

describe("resolveLaneRowLines", () => {
  it("drops trailing spacers on folder-multiline title lines when title and spacer share a line", () => {
    const layout = resolveSidebarRowLayout({
      top: ["projectIcon", "title", "spacer", "time"],
      middle: [],
      bottom: ["environment:wide", "spacer", "pullRequest", "agents"],
      hidden: ["projectName", "branch:wide", "terminals", "devices", "subagents", "issues"],
    });

    const resolved = resolveLaneRowLines(
      layout,
      "folder-multiline",
      (token) => token.id === "environment" || token.id === "agents" || token.id === "spacer",
    );

    expect(resolved.lines.middle?.map((token) => token.id)).toEqual([]);
    expect(resolved.lines.bottom?.map((token) => token.id)).toEqual([
      "environment",
      "spacer",
      "pullRequest",
      "agents",
    ]);
  });

  it("drops a spacer on a folder-multiline title line when only absent items follow it", () => {
    const layout = resolveSidebarRowLayout({
      top: ["projectIcon", "title", "spacer", "pullRequest", "time"],
      middle: [],
      bottom: ["environment:wide", "spacer", "agents"],
      hidden: ["projectName", "branch:wide", "terminals", "devices", "subagents", "issues"],
    });

    const withoutPr = resolveLaneRowLines(
      layout,
      "folder-multiline",
      (token) => token.id === "environment" || token.id === "agents" || token.id === "spacer",
    );
    expect(withoutPr.lines.middle?.map((token) => token.id)).toEqual([]);

    const withPr = resolveLaneRowLines(
      layout,
      "folder-multiline",
      (token) =>
        token.id === "pullRequest" ||
        token.id === "environment" ||
        token.id === "agents" ||
        token.id === "spacer",
    );
    expect(withPr.lines.middle?.map((token) => token.id)).toEqual(["spacer", "pullRequest"]);
  });

  it("keeps a title-line spacer before agents folded up from an otherwise empty bottom line, and drops it when agents has no content", () => {
    const layout = resolveSidebarRowLayout({
      top: ["projectIcon", "title", "spacer", "time"],
      middle: [],
      bottom: ["pullRequest", "spacer", "agents"],
      hidden: [
        "projectName",
        "environment:wide",
        "branch:wide",
        "terminals",
        "devices",
        "subagents",
        "issues",
      ],
    });

    const withAgents = resolveLaneRowLines(
      layout,
      "folder-multiline",
      (token) => token.id === "agents" || token.id === "spacer",
    );

    expect(withAgents.lines.bottom).toBeNull();
    expect(withAgents.lines.middle?.map((token) => token.id)).toEqual(["spacer", "agents"]);

    const withoutAgents = resolveLaneRowLines(
      layout,
      "folder-multiline",
      (token) => token.id === "spacer",
    );
    expect(withoutAgents.lines.bottom).toBeNull();
    expect(withoutAgents.lines.middle?.map((token) => token.id)).toEqual([]);
  });

  it("removes the corner slot time before trimming trailing spacers on cards and keeps intentional blank lines", () => {
    const blankMiddleLayout = resolveSidebarRowLayout({
      top: ["projectIcon", "title", "spacer", "time"],
      middle: ["spacer"],
      bottom: ["environment:wide", "spacer", "pullRequest"],
      keep: ["middle"],
      hidden: [
        "projectName",
        "branch:wide",
        "terminals",
        "devices",
        "subagents",
        "issues",
        "agents",
      ],
    });

    const resolved = resolveLaneRowLines(
      blankMiddleLayout,
      "card",
      (token) =>
        token.id === "projectIcon" ||
        token.id === "title" ||
        token.id === "time" ||
        token.id === "environment" ||
        token.id === "spacer",
    );

    expect(resolved.lines.top?.map((token) => token.id)).toEqual(["projectIcon", "title"]);
    expect(resolved.slotTime?.id).toBe("time");
    expect(resolved.lines.middle?.map((token) => token.id)).toEqual(["spacer"]);
    expect(resolved.lines.bottom?.map((token) => token.id)).toEqual(["environment"]);
  });
});
