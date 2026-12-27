/**
 * [INPUT]: Mobile-specific `TemplateInstallRequestCard` presentation helpers.
 * [OUTPUT]: Focused unit tests for mobile visibility gating, SF symbol icon mapping per outcome, and safety dialog field assembly.
 * [POS]: Platform-specific unit tests beside `templateInstallRequestCard.logic.ts`; shared answer/failure helpers are tested in `@t3tools/client-runtime`.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { TemplateInstallRequestItem } from "@t3tools/client-runtime/template-install-request";
import { ThreadId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";

import {
  formatTemplateInstallSafetyDetails,
  resolveTemplateInstallRequestPresentation,
} from "./templateInstallRequestCard.logic";

function makeItem(
  overrides: Partial<TemplateInstallRequestItem> = {},
): Pick<
  TemplateInstallRequestItem,
  | "id"
  | "threadId"
  | "name"
  | "version"
  | "base"
  | "repo"
  | "hostLabel"
  | "reason"
  | "safetySummary"
  | "installStatus"
  | "installedVersion"
  | "error"
> {
  return {
    id: TurnItemId.make("turn-item-tpl-1"),
    threadId: ThreadId.make("thread-1"),
    name: "Podcast Digest",
    version: "2.8.0",
    base: "docs",
    repo: "openartifactsai/open-artifacts-templates",
    hostLabel: "Mac mini",
    reason: "Install this template to format the interview transcript.",
    safetySummary: "Pure template · Static scan passed · Official repository",
    installStatus: "pending",
    ...overrides,
  };
}

describe("templateInstallRequestCard.logic", () => {
  it("keeps local pending requests interactive and maps inherited/terminal states to mobile SF symbols", () => {
    expect(resolveTemplateInstallRequestPresentation(makeItem(), "local")).toEqual({
      kind: "pending",
    });

    expect(resolveTemplateInstallRequestPresentation(makeItem(), "inherited")).toMatchObject({
      kind: "collapsed",
      icon: "cube",
      outcome: "pending-elsewhere",
    });

    expect(
      resolveTemplateInstallRequestPresentation(
        makeItem({ installStatus: "installed", installedVersion: "2.8.1" }),
        "local",
      ),
    ).toMatchObject({ kind: "collapsed", icon: "checkmark", outcome: "installed" });

    expect(
      resolveTemplateInstallRequestPresentation(
        makeItem({ installStatus: "auto_installed" }),
        "local",
      ),
    ).toMatchObject({ kind: "collapsed", icon: "checkmark", outcome: "auto_installed" });

    expect(
      resolveTemplateInstallRequestPresentation(makeItem({ installStatus: "declined" }), "local"),
    ).toMatchObject({ kind: "collapsed", icon: "minus", outcome: "declined" });

    expect(
      resolveTemplateInstallRequestPresentation(makeItem({ installStatus: "cancelled" }), "local"),
    ).toMatchObject({ kind: "collapsed", icon: "minus", outcome: "ended" });

    expect(
      resolveTemplateInstallRequestPresentation(
        makeItem({ installStatus: "failed", error: "Package checksum mismatch" }),
        "local",
      ),
    ).toMatchObject({ kind: "collapsed", icon: "exclamationmark.circle", outcome: "failed" });
  });

  it("includes repository, version, editor, host, and safety summary in mobile safety details", () => {
    const details = formatTemplateInstallSafetyDetails({
      item: makeItem(),
      baseEditorLabel: "Docs",
    });
    expect(details).toContain("openartifactsai/open-artifacts-templates");
    expect(details).toContain("v2.8.0");
    expect(details).toContain("Docs");
    expect(details).toContain("Mac mini");
    expect(details).toContain("Pure template · Static scan passed · Official repository");
  });
});
