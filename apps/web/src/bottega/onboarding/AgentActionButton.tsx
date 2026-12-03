/**
 * [INPUT]: agentAction.logic's AgentAction, the product Button and PreviewCard, useCopyToClipboard.
 * [OUTPUT]: AgentActionButton — an agent row's one button; its color and icon carry the status, a hover or focus card the reason.
 * [POS]: apps/web/src/bottega/onboarding's row action; WelcomePage's AgentsSection renders one per agent that is not ready.
 * [PROTOCOL]: Update this header when making changes.
 */
import { CircleAlertIcon, TriangleAlertIcon } from "lucide-react";
import { useGT } from "gt-react";

import { Button } from "../../components/ui/button";
import {
  PreviewCard,
  PreviewCardPopup,
  PreviewCardTrigger,
} from "../../components/ui/preview-card";
import { useCopyToClipboard } from "../../hooks/useCopyToClipboard";
import { cn } from "../../lib/utils";
import type { AgentAction } from "./agentAction.logic";

function useAgentActionCopy() {
  const gt = useGT();
  return {
    label: (action: AgentAction) =>
      ({
        turnOn: gt("Turn on"),
        setUp: gt("Set up"),
        install: gt("Install"),
        signIn: gt("Sign in"),
        update: gt("Update", { $context: "verb, updates an agent CLI" }),
        fix: gt("Fix", { $context: "verb, repairs an agent CLI" }),
      })[action.label],
    // The short status the hover card leads with.
    tag: (action: AgentAction) =>
      action.label === "turnOn"
        ? gt("Turned off")
        : action.label === "install"
          ? gt("Not installed")
          : action.label === "update"
            ? gt("Update needed")
            : action.tone === "err"
              ? gt("Can't start")
              : action.tone === "warn"
                ? gt("Not signed in")
                : gt("Not set up"),
  };
}

export function AgentActionButton({
  agent,
  action,
  reason,
  disabled,
  onClick,
}: {
  readonly agent: string;
  readonly action: AgentAction;
  // The full reason from the agent's check, when it gave one.
  readonly reason: string | null;
  readonly disabled: boolean;
  readonly onClick: () => void;
}) {
  const gt = useGT();
  const copy = useAgentActionCopy();
  const { copyToClipboard, isCopied } = useCopyToClipboard();
  const label = copy.label(action);
  const tag = copy.tag(action);
  const Icon =
    action.tone === "err" ? CircleAlertIcon : action.tone === "warn" ? TriangleAlertIcon : null;
  const button = (
    <Button
      size="xs"
      variant={
        action.tone === "err"
          ? "destructive-outline"
          : action.tone === "warn"
            ? "warning-outline"
            : "outline"
      }
      aria-label={gt("{action}: {agent}", { action: label, agent })}
      aria-description={reason ? `${tag}. ${reason}` : tag}
      disabled={disabled}
      onClick={onClick}
    >
      {Icon ? <Icon aria-hidden /> : null}
      {label}
    </Button>
  );
  // A neutral button with nothing more to say needs no card.
  if (action.tone === "none" && reason === null) return button;
  return (
    <PreviewCard>
      <PreviewCardTrigger delay={250} render={button} />
      <PreviewCardPopup side="bottom" align="end">
        <div className="w-66 px-3 py-2.5 text-xs">
          <p
            className={cn(
              "flex items-center gap-1.5 font-medium",
              action.tone === "err"
                ? "text-destructive-foreground"
                : action.tone === "warn"
                  ? "text-warning-foreground"
                  : "text-foreground",
            )}
          >
            {Icon ? <Icon aria-hidden className="size-3.5" /> : null}
            {tag}
          </p>
          {reason ? (
            <p className="mt-1 line-clamp-5 leading-relaxed break-words text-muted-foreground">
              {reason}
            </p>
          ) : null}
          {reason && action.tone === "err" ? (
            <Button
              size="xs"
              variant="ghost-muted"
              className="mt-1.5 -ml-2"
              onClick={() => copyToClipboard(reason)}
            >
              {isCopied ? gt("Copied") : gt("Copy")}
            </Button>
          ) : null}
        </div>
      </PreviewCardPopup>
    </PreviewCard>
  );
}
