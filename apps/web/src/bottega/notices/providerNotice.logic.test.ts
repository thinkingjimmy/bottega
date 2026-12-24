/**
 * [INPUT]: providerNotice.logic, ServerProvider fixtures.
 * [OUTPUT]: The ways the notice copy can mislead or hide the fix.
 * [POS]: Tests beside apps/web/src/bottega/notices/providerNotice.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProvider } from "@t3tools/contracts/server";
import { describe, expect, it } from "vite-plus/test";

import {
  providerNotice,
  readableVersionRange,
  summarizeProviderDetail,
} from "./providerNotice.logic";

const LAUNCHER_ENOENT =
  "Codex app-server provider probe failed: Codex App Server process exited with code 1: Error: spawn /Users/me/Library/pnpm/global/5/.pnpm/@openai+codex@0.120.0-darwin-arm64/node_modules/@openai/codex/vendor/aarch64-apple-darwin/codex/codex ENOENT.";

const base: ServerProvider = {
  instanceId: ProviderInstanceId.make("claudeAgent"),
  driver: ProviderDriverKind.make("claudeAgent"),
  displayName: "Claude",
  enabled: true,
  installed: true,
  version: "2.1.39",
  status: "ready",
  auth: { status: "authenticated" },
  checkedAt: "2026-11-23T00:00:00Z",
  models: [],
  skills: [],
  slashCommands: [],
};

const advisory = (
  status: "unsupported" | "broken",
  extra: Partial<NonNullable<ServerProvider["compatibilityAdvisory"]>> = {},
) => ({
  status,
  message: `Server copy. Use >=2.1.301.`,
  recommendedVersion: null,
  recommendedRange: ">=2.1.301",
  ...extra,
});

describe("readableVersionRange", () => {
  it.each([
    // Semver operators are not words a user reads.
    [">=2.1.301", "2.1.301 or later"],
    ["v2.1.301", "2.1.301"],
    ["^2.1.0", "2.1.0 or a later 2.x version"],
    // A range it cannot say plainly stays as written instead of saying something false.
    [">=1.0.0 <2.0.0", ">=1.0.0 <2.0.0"],
    ["1.0 || 2.0", "1.0 || 2.0"],
  ])("%s reads as %s", (range, expected) => {
    expect(readableVersionRange(range)).toBe(expected);
  });
});

describe("summarizeProviderDetail", () => {
  it("names a launcher whose native file is missing, and keeps the raw text for Details", () => {
    expect(summarizeProviderDetail(LAUNCHER_ENOENT)).toEqual({
      summary: "Its CLI can’t start. A file it needs is missing.",
      details: LAUNCHER_ENOENT,
    });
  });

  it("keeps a short message as it is, with nothing behind Details", () => {
    expect(summarizeProviderDetail("Not signed in.")).toEqual({
      summary: "Not signed in.",
      details: null,
    });
  });

  it("never shows a long raw message inline", () => {
    const long = `Something failed: ${"x".repeat(200)}`;
    const { summary, details } = summarizeProviderDetail(long);
    expect(summary.length).toBeLessThan(100);
    expect(details).toBe(long);
  });
});

describe("providerNotice", () => {
  it("says an unsupported version is out of date and names the version to get", () => {
    expect(
      providerNotice({ ...base, compatibilityAdvisory: advisory("unsupported") }),
    ).toMatchObject({
      tone: "warning",
      title: "Claude 2.1.39 is out of date",
      description: "Bottega needs 2.1.301 or later. Some features may fail.",
      action: { kind: "settings", label: "Update" },
    });
  });

  it("marks a broken version as an error and still offers Update", () => {
    expect(
      providerNotice({
        ...base,
        compatibilityAdvisory: advisory("broken", {
          recommendedRange: null,
          recommendedVersion: "2.1.301",
        }),
      }),
    ).toMatchObject({
      tone: "error",
      title: "Claude 2.1.39 doesn’t work with Bottega",
      description: "Update to 2.1.301 to keep using it.",
      action: { kind: "settings", label: "Update" },
    });
  });

  it("gives the Homebrew command as a copyable command, not prose", () => {
    const notice = providerNotice({
      ...base,
      compatibilityAdvisory: advisory("unsupported", {
        message:
          "Server copy. Homebrew's local package metadata may be stale. Run brew update && brew upgrade claude-code on this environment's host, then refresh provider status.",
      }),
    });
    expect(notice?.command).toBe("brew update");
    expect(notice?.action).toEqual({ kind: "settings", label: "Update" });
  });

  it("sends a signed-out agent with in-app setup to Sign in", () => {
    expect(
      providerNotice({
        ...base,
        status: "error",
        auth: { status: "unauthenticated" },
        setup: { canAuthenticate: true, canInstall: false },
      }),
    ).toMatchObject({ tone: "info", action: { kind: "settings", label: "Sign in" } });
  });

  it("asks to check again only when the fix happens outside Bottega", () => {
    expect(
      providerNotice({ ...base, status: "error", auth: { status: "unauthenticated" } })?.action,
    ).toEqual({ kind: "recheck" });
    expect(
      providerNotice({ ...base, status: "warning", message: "Some models failed to load." })
        ?.action,
    ).toEqual({ kind: "recheck" });
  });

  it("hides a raw probe error behind Details", () => {
    const notice = providerNotice({
      ...base,
      driver: ProviderDriverKind.make("codex"),
      displayName: "Codex",
      status: "error",
      auth: { status: "unknown" },
      message: LAUNCHER_ENOENT,
    });
    expect(notice).toMatchObject({
      tone: "error",
      title: "Codex can’t start",
      description: "Its CLI can’t start. A file it needs is missing.",
      details: LAUNCHER_ENOENT,
    });
  });

  it("does not call an agent that is not installed broken", () => {
    expect(
      providerNotice({ ...base, installed: false, status: "error", auth: { status: "unknown" } }),
    ).toMatchObject({ tone: "error", title: "Claude isn’t installed" });
  });
});
