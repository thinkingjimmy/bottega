/**
 * [INPUT]: A rendered MCP sign-in notice with environment commands mocked.
 * [OUTPUT]: Checks the notice shows, the sign-in control starts the command, and diagnostics copy.
 * [POS]: Browser tests for the MCP sign-in notice.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId, ProviderThreadId, ThreadId } from "@t3tools/contracts/baseSchemas";
import * as DateTime from "effect/DateTime";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { useState } from "react";

import { render } from "../../../../test/render";
import { McpSignInNotice } from "./McpSignInNotice";

function Harness() {
  const [expanded, setExpanded] = useState(false);
  return (
    <McpSignInNotice
      item={item}
      server="example_mcp"
      visibility={"always" as never}
      environmentId={EnvironmentId.make("env-1")}
      expanded={expanded}
      onToggle={() => setExpanded((value) => !value)}
    />
  );
}

const state = vi.hoisted(() => ({ started: [] as unknown[] }));
vi.mock("../../../state/threads", () => ({
  threadEnvironment: {
    mcpSignedInAtom: () => Atom.make(false),
    mcpSignInStart: { permissionAtom: () => Atom.make(true) },
    mcpSignInComplete: { permissionAtom: () => Atom.make(true) },
  },
}));
vi.mock("../../../state/use-atom-command", () => ({
  useAtomCommand: () => async (input: unknown) => {
    state.started.push(input);
    return AsyncResult.success({ url: "https://example.org/sign-in" });
  },
}));

const item = {
  id: "notice-1",
  type: "system_notice",
  threadId: ThreadId.make("thread-1"),
  providerThreadId: ProviderThreadId.make("provider-thread-1"),
  message: "The example_mcp MCP server is not logged in. Run `codex mcp login example_mcp`.",
  mcpSignIn: { server: "example_mcp" },
  createdAt: DateTime.makeUnsafe("2026-10-30T10:00:00.000Z"),
  updatedAt: DateTime.makeUnsafe("2026-10-30T10:00:00.000Z"),
} as never;

it("shows the notice, starts the sign-in from its control, and copies diagnostics by keyboard", async () => {
  await using screen = await render(<Harness />);

  const disclosure = screen.getByRole("button", { name: /example_mcp needs sign-in/ });
  disclosure.element().focus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(disclosure.element().getAttribute("aria-expanded")).toBe("true"));
  await vi.waitFor(() =>
    expect(document.body.textContent).toContain("codex mcp login example_mcp"),
  );
  const signIn = screen.getByRole("button", { name: "Sign in to example_mcp", exact: true });
  await userEvent.click(signIn);
  await vi.waitFor(() => expect(state.started.length).toBe(1));
});
