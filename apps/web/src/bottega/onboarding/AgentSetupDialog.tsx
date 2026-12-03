/**
 * [INPUT]: agentAction.logic's AgentAction, the product Dialog and Alert, CommandTerminal, useCopyToClipboard.
 * [OUTPUT]: AgentSetupDialog — the one dialog for Install, Sign in, Update, Fix and Set up of an agent during setup.
 * [POS]: apps/web/src/bottega/onboarding's agent dialog; WelcomePage's AgentsSection opens it from a row and closes it once the agent is ready.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentId, ProviderInstanceId, ServerConfig } from "@t3tools/contracts";
import { CircleAlertIcon, TriangleAlertIcon } from "lucide-react";
import { useGT } from "gt-react";
import { useState, type ReactNode } from "react";

import { Alert, AlertDescription, AlertTitle } from "../../components/ui/alert";
import { Button } from "../../components/ui/button";
import {
  Dialog,
  DialogAction,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../../components/ui/dialog";
import { Spinner } from "../../components/ui/spinner";
import { useCopyToClipboard } from "../../hooks/useCopyToClipboard";
import { CommandTerminal } from "../notices/CommandTerminal";
import type { AgentAction } from "./agentAction.logic";

export interface AgentSetupTerminal {
  readonly environmentId: EnvironmentId;
  readonly providerInstanceId: ProviderInstanceId;
  readonly cwd: string;
  readonly command: string;
  readonly keybindings: ServerConfig["keybindings"];
}

/**
 * × is the only way out. The footer holds at most one helper on the left and one primary on the
 * right; a running command has no footer, since Stop sits in the terminal. Success closes the
 * dialog from outside, when the agent's row turns Ready.
 */
export function AgentSetupDialog({
  agent,
  action,
  reason,
  setupPanel,
  terminal,
  onCheckAgain,
  onClose,
}: {
  readonly agent: string;
  readonly action: AgentAction;
  readonly reason: string | null;
  // The agent's own setup card, for `opens: "setup"`.
  readonly setupPanel?: ReactNode;
  readonly terminal?: AgentSetupTerminal | undefined;
  // Checks the agent again; resolves once the check is back.
  readonly onCheckAgain: () => Promise<unknown>;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const { copyToClipboard, isCopied } = useCopyToClipboard();
  // Set once a check after the user's step came back and the agent is still not ready.
  const [stillNotReady, setStillNotReady] = useState(false);
  const [checking, setChecking] = useState(false);
  const [run, setRun] = useState(0);
  const checkAgain = async () => {
    setChecking(true);
    await onCheckAgain();
    setChecking(false);
    setStillNotReady(true);
  };

  const title = {
    turnOn: gt("Turn on {agent}", { agent }),
    setUp: gt("Set up {agent}", { agent }),
    install: gt("Install {agent}", { agent }),
    signIn: gt("Sign in to {agent}", { agent }),
    update: gt("Update {agent}", { agent }),
    fix: gt("Fix {agent}", { agent }),
  }[action.label];
  const description =
    action.opens === "terminal"
      ? action.label === "signIn"
        ? gt(
            "Run {agent}'s own sign-in. It may open your browser. Bottega checks again when it finishes.",
            { agent },
          )
        : action.label === "update"
          ? gt("Installing the latest version fixes this. Bottega checks again when it finishes.")
          : action.label === "fix"
            ? gt(
                "{agent} can't start. Installing it again usually fixes this. Bottega checks again when it finishes.",
                { agent },
              )
            : gt("Run the install command here. Bottega checks again when it finishes.")
      : action.opens === "manual"
        ? action.label === "install"
          ? gt("Bottega can't install {agent} by itself. Install it, then check again here.", {
              agent,
            })
          : action.label === "signIn"
            ? gt("Sign in to {agent} from your own terminal, then check again here.", { agent })
            : action.label === "update"
              ? gt("Update {agent} the way you installed it, then check again here.", { agent })
              : gt("{agent} can't start, and Bottega can't repair it by itself.", { agent })
        : null;

  // What went wrong leads the dialog: the reason for a broken agent, or a check that found no change.
  const alert =
    stillNotReady && action.opens === "manual" && action.label === "install" ? (
      <Alert variant="warning">
        <TriangleAlertIcon />
        <AlertTitle>{gt("Still not found on this computer")}</AlertTitle>
        <AlertDescription>
          {gt("If you just installed it, open a new terminal once, then check again.")}
        </AlertDescription>
      </Alert>
    ) : stillNotReady || (action.opens === "manual" && action.tone !== "none" && reason) ? (
      <Alert variant={action.tone === "warn" && !stillNotReady ? "warning" : "error"}>
        {action.tone === "warn" && !stillNotReady ? <TriangleAlertIcon /> : <CircleAlertIcon />}
        <AlertTitle>
          {stillNotReady ? gt("{agent} still isn't ready", { agent }) : gt("What Bottega found")}
        </AlertTitle>
        {reason ? (
          <AlertDescription>
            <code className="font-mono text-xs break-words whitespace-pre-wrap">{reason}</code>
          </AlertDescription>
        ) : null}
      </Alert>
    ) : null;
  const copyError =
    alert !== null && reason ? (
      <Button variant="ghost-muted" className="-ml-3" onClick={() => copyToClipboard(reason)}>
        {isCopied ? gt("Copied") : gt("Copy error")}
      </Button>
    ) : null;
  const footer =
    action.opens === "manual" ? (
      <>
        {copyError}
        <span className="flex-1" />
        <DialogAction disabled={checking} onClick={() => void checkAgain()}>
          {checking ? <Spinner className="size-3.5" /> : null}
          {gt("Check again")}
        </DialogAction>
      </>
    ) : action.opens === "terminal" && stillNotReady ? (
      <>
        {copyError}
        <span className="flex-1" />
        <DialogAction
          onClick={() => {
            setStillNotReady(false);
            setRun(run + 1);
          }}
        >
          {gt("Try again")}
        </DialogAction>
      </>
    ) : null;

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogPopup className="max-w-120">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description ? <DialogDescription>{description}</DialogDescription> : null}
        </DialogHeader>
        <DialogPanel>
          {alert}
          {action.opens === "setup" ? setupPanel : null}
          {action.opens === "terminal" && terminal ? (
            <CommandTerminal
              key={run}
              environmentId={terminal.environmentId}
              providerInstanceId={terminal.providerInstanceId}
              cwd={terminal.cwd}
              command={terminal.command}
              keybindings={terminal.keybindings}
              label={title}
              onCommandFinished={() => void checkAgain()}
            />
          ) : null}
        </DialogPanel>
        {footer ? <DialogFooter className="sm:justify-start">{footer}</DialogFooter> : null}
      </DialogPopup>
    </Dialog>
  );
}
