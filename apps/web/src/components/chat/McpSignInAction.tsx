/**
 * [INPUT]: An environment and MCP server, plus the existing sign-in commands.
 * [OUTPUT]: The sign-in button and authorization dialog.
 * [POS]: Runs the authorization flow from an MCP sign-in notice in the chat timeline.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId, ProviderThreadId, ThreadId } from "@t3tools/contracts";
import { useAtomValue } from "@effect/atom-react";
import { T, useGT } from "gt-react";

import { formatEnvironmentQueryError } from "../../state/query";
import { threadEnvironment } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import { useMcpSignInDialog } from "./McpSignInDialog";

/**
 * Signs an MCP server in from the notice that says it needs one. The agent keeps the
 * credential, or Bottega does when the Labs MCP gateway serves the server.
 */
export function McpSignInAction({
  environmentId,
  threadId,
  providerThreadId,
  server,
}: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly providerThreadId: ProviderThreadId;
  readonly server: string;
}) {
  const gt = useGT();
  const allowed = useAtomValue(threadEnvironment.mcpSignInStart.permissionAtom(environmentId));
  const start = useAtomCommand(threadEnvironment.mcpSignInStart, { reportFailure: false });
  const complete = useAtomCommand(threadEnvironment.mcpSignInComplete, { reportFailure: false });
  const input = { threadId, providerThreadId, server };
  const { begin, dialog } = useMcpSignInDialog({
    server,
    start: async () => {
      const result = await start({ environmentId, input });
      return result._tag === "Failure"
        ? { ok: false, message: formatEnvironmentQueryError(result.cause) }
        : { ok: true, value: result.value.authorizationUrl };
    },
    complete: async (callbackUrl) => {
      const result = await complete({ environmentId, input: { ...input, callbackUrl } });
      return result._tag === "Failure"
        ? { ok: false, message: formatEnvironmentQueryError(result.cause) }
        : { ok: true, value: result.value };
    },
  });
  if (!allowed) return null;

  return (
    <>
      {/* bottega: Keep the visible sign-in pill smaller than its hit target. */}
      <button
        type="button"
        aria-label={gt`Sign in to ${{ server }}`}
        aria-haspopup="dialog"
        onClick={() => void begin()}
        className="group/mcp-sign-in inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-md px-0.5 focus-visible:outline-2 focus-visible:outline-ring"
      >
        <span className="rounded-md bg-muted-foreground/10 px-2.5 py-1 text-xs font-medium group-hover/mcp-sign-in:bg-muted-foreground/15">
          <T>Sign in</T>
        </span>
      </button>
      {dialog}
    </>
  );
}
