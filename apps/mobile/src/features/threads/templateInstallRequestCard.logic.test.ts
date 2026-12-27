/**
 * [INPUT]: Pure `TemplateInstallRequestCard` presentation helpers and client-runtime install request helpers.
 * [OUTPUT]: Unit test coverage for pending, pending-elsewhere, installed, auto_installed, declined, cancelled, failed states, safety details, and RPC answer/failure helpers.
 * [POS]: Unit test suite for `templateInstallRequestCard.logic.ts`.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  templateInstallRequestAnswerInput,
  templateInstallRequestFailureMessage,
  type TemplateInstallRequestItem,
} from "@t3tools/client-runtime/template-install-request";
import { ThreadId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import { OpenArtifactTemplateError } from "@t3tools/contracts/bottega";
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
  it("renders interactive pending state only for local pending requests and collapses inherited ones", () => {
    const item = makeItem();
    expect(resolveTemplateInstallRequestPresentation(item, "local")).toEqual({ kind: "pending" });

    const inherited = resolveTemplateInstallRequestPresentation(item, "inherited");
    expect(inherited).toEqual({
      kind: "collapsed",
      icon: "cube",
      outcome: "pending-elsewhere",
      text: "Podcast Digest · Waiting for an answer in the original thread",
    });
  });

  it("collapses installed, auto_installed, declined, cancelled, and failed states with matching icons", () => {
    const installed = resolveTemplateInstallRequestPresentation(
      makeItem({ installStatus: "installed", installedVersion: "2.8.1" }),
      "local",
    );
    expect(installed).toEqual({
      kind: "collapsed",
      icon: "checkmark",
      outcome: "installed",
      text: 'Install official template "Podcast Digest" · Installed v2.8.1 on Mac mini',
    });

    const autoInstalled = resolveTemplateInstallRequestPresentation(
      makeItem({ installStatus: "auto_installed" }),
      "local",
    );
    expect(autoInstalled).toEqual({
      kind: "collapsed",
      icon: "checkmark",
      outcome: "auto_installed",
      text: 'Install official template "Podcast Digest" · Auto-installed v2.8.0 on Mac mini',
    });

    const declined = resolveTemplateInstallRequestPresentation(
      makeItem({ installStatus: "declined" }),
      "local",
    );
    expect(declined).toEqual({
      kind: "collapsed",
      icon: "minus",
      outcome: "declined",
      text: 'Install official template "Podcast Digest" · Declined',
    });

    const cancelled = resolveTemplateInstallRequestPresentation(
      makeItem({ installStatus: "cancelled" }),
      "local",
    );
    expect(cancelled).toEqual({
      kind: "collapsed",
      icon: "minus",
      outcome: "ended",
      text: 'Install official template "Podcast Digest" · Request ended',
    });

    const failed = resolveTemplateInstallRequestPresentation(
      makeItem({ installStatus: "failed", error: "Package checksum mismatch" }),
      "local",
    );
    expect(failed).toEqual({
      kind: "collapsed",
      icon: "exclamationmark.circle",
      outcome: "failed",
      text: 'Install official template "Podcast Digest" · Package checksum mismatch',
    });
  });

  it("formats safety dialog details and builds answer/failure helpers cleanly", () => {
    const item = makeItem();
    const details = formatTemplateInstallSafetyDetails({
      item,
      baseEditorLabel: "Docs",
    });
    expect(details).toContain("Source: openartifactsai/open-artifacts-templates");
    expect(details).toContain("Version: v2.8.0");
    expect(details).toContain("Editor: Docs");
    expect(details).toContain("Computer: Mac mini");
    expect(details).toContain("Pure template · Static scan passed · Official repository");

    expect(templateInstallRequestAnswerInput(item, "install")).toEqual({
      threadId: item.threadId,
      turnItemId: item.id,
      decision: "install",
    });

    expect(
      templateInstallRequestFailureMessage(
        new OpenArtifactTemplateError({
          code: "agent_stopped",
          message: "The agent that asked has stopped.",
        }),
      ),
    ).toBe("The agent that asked has stopped.");

    expect(templateInstallRequestFailureMessage(new Error("internal stack"))).toBe(
      "Could not answer the template install request. Try again.",
    );
  });
});
