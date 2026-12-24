/**
 * [INPUT]: agentAction.logic's AgentAction, AgentSetupDialogParts, the product Dialog and Alert, CommandTerminal, useCopyToClipboard.
 * [OUTPUT]: AgentSetupDialog (unified Scheme A dialog for Install, Sign in, Update, Fix and Set up of an agent) and useRegisterDialogCloseHandler (cancels active sign-in when the user closes the dialog).
 * [POS]: apps/web/src/bottega/onboarding's agent dialog; WelcomePage's AgentsSection opens it from a row and closes it once the agent is ready.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerConfig } from "@t3tools/contracts/server";
import { ChevronRightIcon, CircleAlertIcon, RefreshCwIcon, TriangleAlertIcon } from "lucide-react";
import { useGT } from "gt-react";
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";

import { Alert, AlertDescription, AlertTitle } from "../../components/ui/alert";
import { Button } from "../../components/ui/button";
import {
  Dialog,
  DialogAction,
  DialogFooter,
  DialogPanel,
  DialogPopup,
} from "../../components/ui/dialog";
import { Spinner } from "../../components/ui/spinner";
import { useCopyToClipboard } from "../../hooks/useCopyToClipboard";
import { cn } from "../../lib/utils";
import { CommandTerminal } from "../notices/CommandTerminal";
import { AgentDialogHeader } from "./AgentSetupDialogParts";
import type { AgentAction } from "./agentAction.logic";

export interface AgentSetupTerminal {
  readonly environmentId: EnvironmentId;
  readonly providerInstanceId: ProviderInstanceId;
  readonly cwd: string;
  readonly command: string;
  readonly keybindings: ServerConfig["keybindings"];
}

const DialogCloseHandlerContext = createContext<RefObject<(() => void) | null> | null>(null);

/** Registers a cleanup callback invoked only when the user closes AgentSetupDialog. */
export function useRegisterDialogCloseHandler(handler: (() => void) | null): void {
  const closeHandlerRef = useContext(DialogCloseHandlerContext);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- binds the active setup panel's close cleanup into the enclosing AgentSetupDialog ref
  useEffect(() => {
    if (closeHandlerRef === null) return;
    closeHandlerRef.current = handler;
    return () => {
      if (closeHandlerRef.current === handler) closeHandlerRef.current = null;
    };
  }, [closeHandlerRef, handler]);
}

/**
 * × is the only way out. The footer holds at most one helper on the left and one primary on the
 * right; a running command has no footer, since Stop sits in the terminal. Success closes the
 * dialog from outside, when the agent's row turns Ready.
 */
export function AgentSetupDialog({
  driver,
  agent,
  action,
  reason,
  setupPanel,
  terminal,
  onCheckAgain,
  onClose,
}: {
  readonly driver: ProviderDriverKind;
  readonly agent: string;
  readonly action: AgentAction;
  readonly reason: string | null;
  // The agent's own full dialog contents (header + panel + footer), for `opens: "setup"` and `opens: "guided"`.
  readonly setupPanel?: ReactNode;
  readonly terminal?: AgentSetupTerminal | undefined;
  // Checks the agent again; resolves once the check is back.
  readonly onCheckAgain: () => Promise<unknown>;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const popupRef = useRef<HTMLDivElement>(null);
  const closeHandlerRef = useRef<(() => void) | null>(null);
  const manualCmdId = useId();
  const { copyToClipboard, isCopied } = useCopyToClipboard();
  // Set once a check after the user's step came back and the agent is still not ready.
  const [stillNotReady, setStillNotReady] = useState(false);
  const [manualCmdOpen, setManualCmdOpen] = useState(false);
  const [checking, setChecking] = useState(false);
  const [run, setRun] = useState(0);
  const checkAgain = async () => {
    setChecking(true);
    await onCheckAgain();
    setChecking(false);
    setStillNotReady(true);
  };

  const title = {
    turnOn: gt`Turn on ${{ agent }}`,
    setUp: gt`Set up ${{ agent }}`,
    install: gt`Install ${{ agent }}`,
    signIn: gt`Sign in to ${{ agent }}`,
    update: gt`Update ${{ agent }}`,
    fix: gt`Fix ${{ agent }}`,
  }[action.label];
  const description =
    action.opens === "terminal"
      ? stillNotReady
        ? action.label === "signIn"
          ? gt`Sign-in didn't finish. Check your connection and try again.`
          : gt`Installation didn't finish. Check your network or proxy settings and try again.`
        : action.label === "signIn"
          ? gt`Run ${{ agent }}'s own sign-in. It may open your browser. Bottega checks again when it finishes.`
          : action.label === "update"
            ? gt`Installing the latest version fixes this. Bottega checks again when it finishes.`
            : action.label === "fix"
              ? gt`${{ agent }} can't start. Installing it again usually fixes this. Bottega checks again when it finishes.`
              : gt`Run the official install command here. Bottega checks again when it finishes.`
      : action.opens === "manual"
        ? action.label === "install"
          ? gt`Bottega can't install ${{ agent }} by itself. Install it, then check again here.`
          : action.label === "signIn"
            ? gt`Sign in to ${{ agent }} from your own terminal, then check again here.`
            : action.label === "update"
              ? gt`Update ${{ agent }} the way you installed it, then check again here.`
              : gt`${{ agent }} can't start, and Bottega can't repair it by itself.`
        : null;

  // What went wrong leads the dialog: the reason for a broken agent, or a check that found no change.
  const alert =
    stillNotReady && action.opens === "manual" && action.label === "install" ? (
      <Alert variant="warning">
        <TriangleAlertIcon />
        <AlertTitle>{gt`Still not found on this computer`}</AlertTitle>
        <AlertDescription>
          {gt`If you just installed it, open a new terminal once, then check again.`}
        </AlertDescription>
      </Alert>
    ) : stillNotReady || (action.opens === "manual" && action.tone !== "none" && reason) ? (
      <Alert variant={action.tone === "warn" && !stillNotReady ? "warning" : "error"}>
        {action.tone === "warn" && !stillNotReady ? <TriangleAlertIcon /> : <CircleAlertIcon />}
        <AlertTitle>
          {stillNotReady ? gt`${{ agent }} still isn't ready` : gt`What Bottega found`}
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
        {isCopied ? gt`Copied` : gt`Copy error`}
      </Button>
    ) : null;
  const footer =
    action.opens === "manual" ? (
      <>
        {copyError}
        <span className="flex-1" />
        <DialogAction disabled={checking} onClick={() => void checkAgain()}>
          {checking ? <Spinner className="size-3.5" /> : null}
          {gt`Check again`}
        </DialogAction>
      </>
    ) : action.opens === "terminal" && stillNotReady ? (
      <>
        {copyError}
        <span className="flex-1" />
        <DialogAction
          onClick={() => {
            setStillNotReady(false);
            setManualCmdOpen(false);
            setRun(run + 1);
          }}
        >
          <RefreshCwIcon className="size-3.5" />
          {gt`Try again`}
        </DialogAction>
      </>
    ) : null;

  const commandTerminal =
    action.opens === "terminal" && terminal ? (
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
    ) : null;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (open) return;
        closeHandlerRef.current?.();
        onClose();
      }}
    >
      <DialogCloseHandlerContext.Provider value={closeHandlerRef}>
        <DialogPopup
          ref={popupRef}
          initialFocus={popupRef}
          finalFocus={(interaction) => interaction === "keyboard"}
          className="max-w-120"
        >
          {action.opens === "setup" || action.opens === "guided" ? (
            setupPanel
          ) : (
            <>
              <AgentDialogHeader
                driver={driver}
                agent={agent}
                title={title}
                description={description}
              />
              {alert || commandTerminal ? (
                <DialogPanel>
                  {alert}
                  {commandTerminal ? (
                    <div
                      className={cn(
                        "w-full",
                        action.opens === "terminal" &&
                          stillNotReady &&
                          "flex flex-col items-start gap-2",
                      )}
                    >
                      {action.opens === "terminal" && stillNotReady ? (
                        <button
                          type="button"
                          aria-expanded={manualCmdOpen}
                          aria-controls={manualCmdId}
                          className="inline-flex cursor-pointer items-center gap-1 rounded-sm py-0.5 text-xs font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                          onClick={() => setManualCmdOpen((open) => !open)}
                        >
                          <span>{gt`Run manually in your own terminal`}</span>
                          <ChevronRightIcon
                            aria-hidden
                            className={cn(
                              "size-3.5 transition-transform",
                              manualCmdOpen && "rotate-90",
                            )}
                          />
                        </button>
                      ) : null}
                      <div
                        id={manualCmdId}
                        hidden={action.opens === "terminal" && stillNotReady && !manualCmdOpen}
                        className="w-full"
                      >
                        {commandTerminal}
                      </div>
                    </div>
                  ) : null}
                </DialogPanel>
              ) : null}
              {footer ? <DialogFooter className="sm:justify-start">{footer}</DialogFooter> : null}
            </>
          )}
        </DialogPopup>
      </DialogCloseHandlerContext.Provider>
    </Dialog>
  );
}
