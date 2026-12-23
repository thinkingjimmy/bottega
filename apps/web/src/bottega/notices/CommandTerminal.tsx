/**
 * [INPUT]: terminalEnvironment open/write/close, useThreadRunningTerminalIds, ThreadTerminalDrawer's TerminalViewport, NoticeCommand-style copy.
 * [OUTPUT]: CommandTerminal — one setup command shown as a line with Copy and Run; Run opens the shell and shows the live output below, with Stop while it runs.
 * [POS]: apps/web/src/bottega/notices' way to run an install or sign-in command. Onboarding's AgentSetupDialog and ProviderRepairSection use it.
 * [PROTOCOL]: Update this header when making changes.
 */
import { AuthTerminalOperateScope } from "@t3tools/contracts/auth";
import { type EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerConfig } from "@t3tools/contracts/server";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import * as Schema from "effect/Schema";
import { CheckIcon, CopyIcon, TerminalIcon, XIcon } from "lucide-react";
import { useGT } from "gt-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import { TYPOGRAPHY_ADVANCED_STORAGE_KEY } from "../../appearanceFonts";
import { TerminalViewport } from "../../components/ThreadTerminalDrawer";
import { Button } from "../../components/ui/button";
import { Spinner } from "../../components/ui/spinner";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../../components/ui/tooltip";
import { useCopyToClipboard } from "../../hooks/useCopyToClipboard";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { randomUUID } from "../../lib/utils";
import { readEnvironmentScope, useEnvironmentScope } from "../../state/session";
import { terminalEnvironment } from "../../state/terminal";
import { useThreadRunningTerminalIds } from "../../state/terminalSessions";
import { useAtomCommand } from "../../state/use-atom-command";

// Setup terminals share one thread that no conversation uses.
const SETUP_THREAD_ID = ThreadId.make("onboarding-agent-setup");

type Phase =
  | "idle"
  | "openFailed"
  | "starting"
  | "running"
  | "finished"
  | "writeFailed"
  // Sent, but the server never reported it running (no process telemetry): Check again instead.
  | "unobserved";

// How long a sent command may go unseen before the card stops claiming it runs.
const UNOBSERVED_AFTER_MS = 4_000;
const SHELL_SETTLE_MS = 600;

/**
 * Nothing runs until Run: Run opens the shell, lets it print its prompt, then types the command
 * with Enter. The output appears below only then, and the command finishing is what asks the
 * agent to be checked again. Close (or unmounting) ends the shell.
 */
export function CommandTerminal({
  environmentId,
  providerInstanceId,
  cwd,
  command,
  keybindings,
  label,
  onCommandFinished,
  onClose,
}: {
  readonly environmentId: EnvironmentId;
  readonly providerInstanceId: ProviderInstanceId;
  readonly cwd: string;
  readonly command: string;
  readonly keybindings: ServerConfig["keybindings"];
  // Names the terminal for screen readers, such as "Install codex".
  readonly label: string;
  readonly onCommandFinished: () => void;
  // Also hides the card. Without it, Close only ends the shell and the card stays at Run.
  readonly onClose?: () => void;
}) {
  const gt = useGT();
  const canOperate = useEnvironmentScope(environmentId, AuthTerminalOperateScope);
  const [advancedTypography] = useLocalStorage(
    TYPOGRAPHY_ADVANCED_STORAGE_KEY,
    false,
    Schema.Boolean,
  );
  const openTerminal = useAtomCommand(terminalEnvironment.open, { reportFailure: false });
  const writeTerminal = useAtomCommand(terminalEnvironment.write, { reportFailure: false });
  const closeTerminal = useAtomCommand(terminalEnvironment.close, { reportFailure: false });
  const { copyToClipboard, isCopied } = useCopyToClipboard();
  const [terminalId] = useState(() => `setup-${randomUUID()}`);
  const [phase, setPhase] = useState<Phase>("idle");
  // True from a successful open until Close or unmount; the output view needs a live session.
  const [opened, setOpened] = useState(false);
  const openedRef = useRef(false);
  const commandRunning = useThreadRunningTerminalIds({
    environmentId,
    threadId: SETUP_THREAD_ID,
  }).includes(terminalId);
  const startedRef = useRef(false);
  const handleFinished = useEffectEvent(onCommandFinished);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the shell stays open after the command, so the command exiting is the only signal to check the agent again
  useEffect(() => {
    if (commandRunning) {
      startedRef.current = true;
    } else if (startedRef.current) {
      startedRef.current = false;
      setPhase("finished");
      handleFinished();
    }
  }, [commandRunning]);

  const endShell = () => {
    if (!openedRef.current) return;
    openedRef.current = false;
    // Revocation leaves the PTY running; close only while terminal access remains.
    if (!readEnvironmentScope(environmentId, AuthTerminalOperateScope)) return;
    void closeTerminal({
      environmentId,
      input: { threadId: SETUP_THREAD_ID, terminalId, deleteHistory: true },
    });
  };
  const endShellOnUnmount = useEffectEvent(endShell);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- ends the setup PTY when the card goes away
  useEffect(() => () => endShellOnUnmount(), []);

  const run = async () => {
    if (!readEnvironmentScope(environmentId, AuthTerminalOperateScope)) return;
    setPhase("starting");
    if (!openedRef.current) {
      const result = await openTerminal({
        environmentId,
        input: { threadId: SETUP_THREAD_ID, terminalId, cwd, providerInstanceId },
      });
      if (result._tag !== "Success") {
        setPhase("openFailed");
        return;
      }
      openedRef.current = true;
      setOpened(true);
      // Typed before the prompt, the shell echoes the command twice; let it print its prompt first.
      await new Promise((resolve) => window.setTimeout(resolve, SHELL_SETTLE_MS));
    }
    const wrote = await writeTerminal({
      environmentId,
      input: { threadId: SETUP_THREAD_ID, terminalId, data: `${command}\r` },
    });
    if (wrote._tag !== "Success") {
      setPhase("writeFailed");
      return;
    }
    window.setTimeout(() => {
      if (!startedRef.current) {
        setPhase((current) => (current === "starting" ? "unobserved" : current));
      }
    }, UNOBSERVED_AFTER_MS);
  };
  // Ctrl-C ends the command and keeps the shell, so Run can start it again.
  const stop = () => {
    if (!readEnvironmentScope(environmentId, AuthTerminalOperateScope)) return;
    void writeTerminal({
      environmentId,
      input: { threadId: SETUP_THREAD_ID, terminalId, data: "\u0003" },
    });
  };
  const close = () => {
    endShell();
    setOpened(false);
    startedRef.current = false;
    setPhase("idle");
    onClose?.();
  };

  const shown: Phase = commandRunning ? "running" : phase;
  const ran =
    opened &&
    (shown === "starting" || shown === "running" || shown === "finished" || shown === "unobserved");
  const status = !canOperate
    ? gt`This connection cannot control terminals.`
    : phase === "openFailed"
      ? gt`Could not open a terminal.`
      : phase === "writeFailed"
        ? gt`Could not run it here. Copy it and run it in your own terminal.`
        : null;

  return (
    <div
      data-thread-terminal-drawer
      className="overflow-hidden rounded-lg border border-border/70 bg-background text-foreground"
    >
      <div className="flex min-h-10 items-center gap-2 py-1.5 pr-1.5 pl-3">
        <TerminalIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
        <Tooltip>
          <TooltipTrigger render={<code className="min-w-0 flex-1 truncate font-mono text-2xs" />}>
            {command}
          </TooltipTrigger>
          <TooltipPopup side="top" variant="code">
            {command}
          </TooltipPopup>
        </Tooltip>
        {shown === "running" || shown === "starting" ? (
          <>
            <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
              <Spinner className="size-3" />
              {gt`Running…`}
            </span>
            {shown === "running" ? (
              <Button size="xs" variant="outline" onClick={stop}>
                {gt({ context: "verb, stops a running setup command" })`Stop`}
              </Button>
            ) : null}
          </>
        ) : shown === "unobserved" ? (
          <Button size="xs" variant="outline" onClick={() => handleFinished()}>
            {gt`Check again`}
          </Button>
        ) : shown === "finished" ? (
          <span className="flex shrink-0 items-center gap-1 text-xs font-medium text-success-foreground">
            <CheckIcon className="size-3.5" />
            {gt({ context: "a setup command ended" })`Finished`}
          </span>
        ) : (
          <>
            <Button
              size="icon-xs"
              variant="ghost-muted"
              aria-label={gt`Copy ${{ command }}`}
              onClick={() => copyToClipboard(command)}
            >
              {isCopied ? <CheckIcon /> : <CopyIcon />}
            </Button>
            {phase === "openFailed" ? (
              <Button size="xs" variant="outline" disabled={!canOperate} onClick={() => void run()}>
                {gt`Retry`}
              </Button>
            ) : phase === "writeFailed" ? null : (
              <Button size="xs" variant="outline" disabled={!canOperate} onClick={() => void run()}>
                {gt({ context: "verb, runs a setup command" })`Run`}
              </Button>
            )}
          </>
        )}
        {ran || onClose ? (
          <Button size="icon-xs" variant="ghost-muted" aria-label={gt`Close`} onClick={close}>
            <XIcon />
          </Button>
        ) : null}
      </div>
      {status ? <p className="px-3 pb-2 text-xs text-muted-foreground">{status}</p> : null}
      {ran ? (
        <div className="h-36 border-t border-border/60">
          <TerminalViewport
            threadRef={scopeThreadRef(environmentId, SETUP_THREAD_ID)}
            threadId={SETUP_THREAD_ID}
            terminalId={terminalId}
            terminalLabel={label}
            cwd={cwd}
            providerInstanceId={providerInstanceId}
            advancedTypography={advancedTypography}
            onSessionExited={close}
            autoFocus
            visible
            keybindings={keybindings}
          />
        </div>
      ) : null}
    </div>
  );
}
