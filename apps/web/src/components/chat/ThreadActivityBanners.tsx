/**
 * [INPUT]: Thread lifecycle state, goals, and checkout information.
 * [OUTPUT]: Status items for the timeline and notices for the composer.
 * [POS]: Presents child input, goals, stop requests, provider extensions, and branch changes.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type {
  OrchestrationV2ProviderGoal,
  OrchestrationV2ProviderSession,
} from "@t3tools/contracts/orchestrationV2";
import type { ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import {
  sideThreadOpenIntentOf,
  type SideThreadOpenIntent,
} from "@t3tools/client-runtime/side-thread";
import {
  presentProviderGoal,
  providerGoalControls,
  type RunStopPresentation,
} from "@t3tools/client-runtime/state/thread-execution";
import { childThreadInputsTitle } from "@t3tools/client-runtime/state/threads";
import { mSource, msg, T } from "gt-react";
import {
  CircleStopIcon,
  GitBranchIcon,
  MessageCircleIcon,
  ShieldQuestionIcon,
  TargetIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { Fragment } from "react";
import { BranchMismatchActions } from "~/bottega/composer/BranchMismatchActions";
import { MiddleTruncate } from "~/components/ui/middle-truncate";
import type { MessageResolver } from "~/i18n/messages";
import { tickLiveDuration } from "~/lib/tickTextContent";
import { isMacPlatform } from "~/lib/utils";
import { InlineButton } from "../ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import type { ComposerBannerStackItem } from "./ComposerBannerStack";
import type { ThreadNowItem } from "./ThreadNow";

export function extensionStatusBannerItem(
  statuses: NonNullable<OrchestrationV2ProviderSession["extensionStatuses"]>,
): ComposerBannerStackItem | null {
  if (statuses.length === 0) return null;
  return {
    id: "pi-extension-status",
    variant: "default",
    icon: <span>▸</span>,
    title: <output>{`Pi · ${statuses.map((status) => status.text).join(" · ")}`}</output>,
  };
}

/** Subagents and side chats waiting on the user, unless the parent is itself waiting on them. */
export function childInputNowItem(
  input: {
    readonly childThreadInputs: ReadonlyArray<EnvironmentThreadShell>;
    readonly parentAwaitingUser: boolean;
    // A task delegated to a linked environment lives there, not where the parent runs.
    readonly onOpenThread: (
      threadId: ThreadId,
      environmentId: EnvironmentId,
      intent?: SideThreadOpenIntent,
    ) => void;
  },
  resolve: MessageResolver = mSource,
): (ThreadNowItem & { readonly waitingLabel: string }) | null {
  const { childThreadInputs, onOpenThread } = input;
  const first = childThreadInputs[0];
  if (!first || input.parentAwaitingUser) return null;
  return {
    id: `child-input:${first.id}`,
    // The only line at the end of the timeline that needs you gets the info color.
    icon: first.hasPendingApprovals ? (
      <ShieldQuestionIcon className="text-info-foreground" />
    ) : (
      <MessageCircleIcon className="text-info-foreground" />
    ),
    title: childThreadInputsTitle(childThreadInputs, resolve),
    waitingLabel: childThreadInputs.every((child) => child.lineage.sideChat === true)
      ? resolve(msg("Side chat waiting"))
      : resolve(msg("Subagent waiting")),
    description: childThreadInputs.map((child, index) => (
      <Fragment key={child.id}>
        {index > 0 ? " " : null}
        <span className="whitespace-nowrap">
          <InlineButton
            tone="muted"
            onClick={(event) =>
              onOpenThread(
                child.id,
                child.environmentId,
                sideThreadOpenIntentOf(event, isMacPlatform(navigator.platform)),
              )
            }
          >
            {child.title}
          </InlineButton>
          {index < childThreadInputs.length - 1 ? "," : null}
        </span>
      </Fragment>
    )),
    actions: (
      <InlineButton
        onClick={(event) =>
          onOpenThread(
            first.id,
            first.environmentId,
            sideThreadOpenIntentOf(event, isMacPlatform(navigator.platform)),
          )
        }
      >
        {first.hasPendingApprovals ? <T>Open approval</T> : <T>Open question</T>}
      </InlineButton>
    ),
  };
}

/** The thread's goal, for the end of the timeline. */
export function goalNowItem(
  input: {
    readonly threadId: ThreadId;
    readonly goal: OrchestrationV2ProviderGoal;
    /** The driver of the thread's provider; it decides which controls the server accepts. */
    readonly driver: ProviderDriverKind | null;
    readonly isWorking: boolean;
    readonly onSendCommand: (text: string, failureMessage: string) => Promise<void>;
    readonly locale: string | undefined;
  },
  resolve: MessageResolver = mSource,
): ThreadNowItem {
  const { isWorking, onSendCommand } = input;
  const presentation = presentProviderGoal(input.goal, isWorking, resolve, input.locale);
  const controls = providerGoalControls({
    goal: input.goal,
    driver: input.driver,
    busy: isWorking,
  });
  return {
    id: `goal:${input.threadId}`,
    icon: <TargetIcon />,
    title: (
      <Popover>
        <PopoverTrigger openOnHover render={<InlineButton />}>
          {presentation.title}
          {presentation.usage === null ? null : ` · ${presentation.usage}`}
        </PopoverTrigger>
        <PopoverPopup
          side="top"
          width="md"
          padding="compact"
          aria-label={resolve(msg("Goal objective"))}
        >
          <p className="whitespace-pre-wrap wrap-anywhere text-sm">{presentation.objective}</p>
        </PopoverPopup>
      </Popover>
    ),
    description: presentation.objective,
    actions: controls.canClear ? (
      <>
        {controls.canResume ? (
          <>
            <InlineButton
              onClick={() =>
                void onSendCommand("/goal resume", resolve(msg("Failed to resume goal.")))
              }
            >
              <T context="verb, resumes the goal">Resume</T>
            </InlineButton>
            <span aria-hidden>·</span>
          </>
        ) : null}
        <InlineButton
          tone="muted"
          onClick={() => void onSendCommand("/goal clear", resolve(msg("Failed to clear goal.")))}
        >
          <T context="verb, clears the goal">Clear</T>
        </InlineButton>
      </>
    ) : undefined,
  };
}

/** A Stop the provider has not finished; Force stop once it stops answering. */
export function runStopNowItem(input: {
  readonly resolve: MessageResolver;
  readonly locale: string | undefined;
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly stop: RunStopPresentation;
  readonly canForceStop: boolean;
  readonly forceStopping: boolean;
  readonly onForceStop: () => void;
}): ThreadNowItem {
  const unresponsive = input.stop.state === "unresponsive";
  const requestedAtMs = Date.parse(input.stop.requestedAt);
  return {
    id: `run-stop:${input.threadId}`,
    icon: unresponsive ? (
      <TriangleAlertIcon className="text-warning-foreground" />
    ) : (
      <CircleStopIcon />
    ),
    title: unresponsive ? (
      <T>Agent not responding to Stop</T>
    ) : (
      <T context="run status">Stopping</T>
    ),
    description: unresponsive ? (
      <T>It may be short on memory. Force stop kills its processes.</T>
    ) : undefined,
    actions: (
      <>
        <span
          ref={tickLiveDuration(input.environmentId, requestedAtMs, input.resolve, input.locale)}
          className="tabular-nums"
        />
        {unresponsive && input.canForceStop ? (
          <InlineButton disabled={input.forceStopping} onClick={input.onForceStop}>
            {input.forceStopping ? <T>Force stopping...</T> : <T>Force stop</T>}
          </InlineButton>
        ) : null}
      </>
    ),
  };
}

/** The local checkout moved off the branch this thread last ran on. */
export function branchMismatchBannerItem(input: {
  readonly mismatchKey: string;
  readonly mismatch: { readonly threadBranch: string; readonly currentBranch: string };
  readonly restoreDisabled: boolean;
  readonly restoring: boolean;
  readonly onRestore: () => void;
  readonly onStay: () => void;
}): ComposerBannerStackItem {
  const { mismatch } = input;
  return {
    id: `branch-mismatch:${input.mismatchKey}`,
    variant: "info",
    textOverflow: "ellipsis",
    icon: null,
    title: (
      <span className="flex min-w-0 items-center gap-1.5">
        <GitBranchIcon
          aria-hidden
          className="size-3.5 shrink-0 text-muted-foreground @max-[450px]:hidden"
        />
        <span className="max-w-1/2 shrink-0 truncate font-normal text-muted-foreground">
          <T>Current branch</T>
        </span>
        <code dir="auto" className="inline-flex min-w-0 font-semibold text-foreground">
          <MiddleTruncate value={mismatch.currentBranch} tail={6} />
        </code>
      </span>
    ),
    actions: (
      <BranchMismatchActions
        previousBranch={mismatch.threadBranch}
        restoreDisabled={input.restoreDisabled}
        restoring={input.restoring}
        onRestore={input.onRestore}
        onStay={input.onStay}
      />
    ),
  };
}
