/**
 * [INPUT]: Fixture notice items and the mFallback message resolver.
 * [OUTPUT]: Checks the notice presentation branches for MCP startup and shutdown notices.
 * [POS]: Unit tests for the work-log notice presentation rules.
 * [PROTOCOL]: Update this header when making changes.
 */
import { expect, it } from "vite-plus/test";
import { mFallback } from "gt-i18n";

import { presentWorkLogNotice, type WorkLogNoticeItem } from "./presentation.js";

const resolve = (encoded: unknown, options?: unknown) =>
  mFallback(encoded as never, options as never) as unknown as string;

function systemNotice(overrides: Record<string, unknown>): WorkLogNoticeItem {
  return { type: "system_notice", title: "", message: "", level: "warning", ...overrides } as never;
}

it("extracts the server and timeout seconds from a startup timeout message", () => {
  const notice = presentWorkLogNotice(
    systemNotice({
      title: "MCP server github failed to start",
      message:
        "MCP client for `github` timed out after 30 seconds. Adjust startup_timeout_sec in Codex’s config.toml.",
    }),
    resolve as never,
  );
  expect(notice.tone).toBe("warning");
  expect(notice.summary).toContain("github");
  expect(notice.summary).toContain("30");
  expect(notice.help).toBeTruthy();
});

it("omits the seconds when the message timeout does not match the title server", () => {
  const notice = presentWorkLogNotice(
    systemNotice({
      title: "MCP server github failed to start",
      message: "MCP client for `other` timed out after 30 seconds.",
    }),
    resolve as never,
  );
  expect(notice.summary).toBe("github");
  expect(notice.help).toBeUndefined();
});

it("presents a server shutdown as an interruption with the original message as detail", () => {
  const notice = presentWorkLogNotice(
    systemNotice({ title: "Server shut down", message: "raw detail line" }),
    resolve as never,
  );
  expect(notice.tone).toBe("warning");
  expect(notice.detail).toBe("raw detail line");
});

it("keeps the signed-in MCP notice on the success tone with its accessible label", () => {
  const notice = presentWorkLogNotice(
    systemNotice({
      message: "The github MCP server is not logged in.",
      mcpSignIn: { server: "github" },
    }),
    resolve as never,
    { signedIn: true },
  );
  expect(notice.tone).toBe("success");
  expect(notice.accessibleLabel).toContain("github");
});
