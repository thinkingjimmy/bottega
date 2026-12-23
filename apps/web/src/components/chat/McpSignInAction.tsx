/**
 * [INPUT]: An environment and MCP server, plus the existing sign-in commands.
 * [OUTPUT]: The sign-in button, dismiss control, and authorization dialog.
 * [POS]: Runs the authorization flow from an MCP sign-in notice in the chat timeline.
 * [PROTOCOL]: Update this header when making changes.
 */

import { AuthSettingsWriteScope } from "@t3tools/contracts/auth";
import type { EnvironmentId, ProviderThreadId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { McpStartupFailure } from "@t3tools/contracts/server";
import { useAtomValue } from "@effect/atom-react";
import { writeAgentMcpServerOff } from "@t3tools/client-runtime/state/server";
import { isAgentMcpServerOff, isT3McpServer } from "@t3tools/shared/agentTools";
// bottega: Hide turning off an agent's MCP server from the sign-in notice until approved.
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { getMessages, T, useGT } from "gt-react";

import { formatEnvironmentQueryError } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useEnvironmentScope } from "../../state/session";
import { threadEnvironment } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import { useMcpSignInDialog } from "./McpSignInDialog";

/**
 * Signs an MCP server in from the notice that says it needs one. "Turn off" keeps the agent's
 * own server out of Bottega's sessions on this environment without editing its config; a server
 * Bottega gives agents offers "Don't ask again", which stops the notice until it is signed in.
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
  const canDismiss = useEnvironmentScope(environmentId, AuthSettingsWriteScope);
  const settings = useAtomValue(serverEnvironment.settingsValueAtom(environmentId));
  const dismissedServers = settings?.dismissedMcpSignIns;
  // bottega: Hide turning off an agent's MCP server from the sign-in notice until approved.
  const canDisableAgentMcp = !isHidden("mcp-sign-in-disable-server");
  // A server Bottega gives agents is switched in Settings → Tools; the agent's own one is turned off.
  // Codex config overrides split keys on every dot, so a dotted name cannot be turned off there.
  const ownServer =
    canDisableAgentMcp &&
    settings != null &&
    !isT3McpServer(settings, server) &&
    !server.includes(".");
  const turnedOff = canDisableAgentMcp && settings != null && isAgentMcpServerOff(settings, server);
  const updateSettings = useAtomCommand(serverEnvironment.updateSettings);
  if (!allowed) return null;

  return (
    <>
      {turnedOff ? (
        <span className="shrink-0 text-xs text-muted-foreground">
          <T context="an MCP server agents no longer load">Turned off</T>
        </span>
      ) : (
        <>
          <McpSessionSignIn
            environmentId={environmentId}
            target={{ threadId, providerThreadId }}
            server={server}
          />
          {canDismiss && settings != null && ownServer ? (
            <button
              type="button"
              aria-label={gt`Turn off ${{ server }} for agents in Bottega`}
              onClick={() =>
                void writeAgentMcpServerOff(
                  environmentId,
                  settings.disabledAgentMcpServers,
                  { server, off: true },
                  (disabledAgentMcpServers) =>
                    updateSettings({
                      environmentId,
                      input: { patch: { disabledAgentMcpServers } },
                    }),
                )
              }
              className="inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-md px-1.5 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
            >
              <T context="stops agents loading an MCP server">Turn off</T>
            </button>
          ) : canDismiss && dismissedServers !== undefined && !dismissedServers.includes(server) ? (
            <button
              type="button"
              aria-label={gt`Don't ask to sign in to ${{ server }} again`}
              onClick={() =>
                void updateSettings({
                  environmentId,
                  input: { patch: { dismissedMcpSignIns: [...dismissedServers, server] } },
                })
              }
              className="inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-md px-1.5 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
            >
              <T>Don't ask again</T>
            </button>
          ) : null}
        </>
      )}
    </>
  );
}

export function McpSessionSignIn({
  environmentId,
  target,
  server,
}: {
  readonly environmentId: EnvironmentId;
  readonly target: McpStartupFailure["signIn"];
  readonly server: string;
}) {
  const gt = useGT();
  const start = useAtomCommand(threadEnvironment.mcpSignInStart, { reportFailure: false });
  const complete = useAtomCommand(threadEnvironment.mcpSignInComplete, { reportFailure: false });
  const input = target && { ...target, server };
  const { begin, dialog } = useMcpSignInDialog(
    input
      ? {
          server,
          start: async () => {
            const result = await start({ environmentId, input });
            return result._tag === "Failure"
              ? {
                  ok: false,
                  message: formatEnvironmentQueryError(result.cause, await getMessages()),
                }
              : { ok: true, value: result.value.authorizationUrl };
          },
          complete: async (callbackUrl) => {
            const result = await complete({ environmentId, input: { ...input, callbackUrl } });
            return result._tag === "Failure"
              ? {
                  ok: false,
                  message: formatEnvironmentQueryError(result.cause, await getMessages()),
                }
              : { ok: true, value: result.value };
          },
        }
      : null,
  );
  return (
    <>
      {target ? (
        /* bottega: Keep the visible sign-in pill smaller than its hit target. */
        <button
          type="button"
          aria-label={gt`Sign in to ${{ server }}`}
          aria-haspopup="dialog"
          onClick={(event) => {
            event.stopPropagation();
            void begin();
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") event.stopPropagation();
          }}
          className="group/mcp-sign-in inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-md px-0.5 focus-visible:outline-2 focus-visible:outline-ring"
        >
          <span className="rounded-md bg-muted-foreground/10 px-2.5 py-1 text-xs font-medium group-hover/mcp-sign-in:bg-muted-foreground/15">
            <T>Sign in</T>
          </span>
        </button>
      ) : null}
      {dialog}
    </>
  );
}
