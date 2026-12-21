/**
 * [INPUT]: Resolved background work rows, inline disclosure state, and live command output.
 * [OUTPUT]: BackgroundWorkDetails with named command groups, full invocations, output, and child-thread links.
 * [POS]: The inline details region expanded under the composer's background work shelf.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { OrchestrationV2RemoteTaskChild } from "@t3tools/contracts/orchestrationV2";
import type { SideThreadOpenIntent } from "@t3tools/client-runtime/side-thread";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { backgroundWorkHoldsCompletion } from "@t3tools/shared/orchestrationV2PendingBackgroundWork";
import { T, useGT } from "gt-react";
import type { ReactNode } from "react";

// bottega: The shelf and the inline details share each task's command and output identity.
import type { BackgroundWorkRow } from "~/bottega/composer/backgroundWork/rows";
import { textDirection } from "~/textDirection";
import { useSideThreadTrigger } from "../../hooks/useSideThreadTrigger";
import { useLinkedThreadOpener } from "../../state/linkedThreadView";
import { Button } from "../ui/button";
import { CommandOutputPanel, useCommandOutputStreaming } from "./CommandOutputPanel";
import { ShellCommandBlock } from "./ShellCommandBlock";
import { useThreadNowDisclosure } from "./ThreadNow";

function BackgroundWorkBranchRow({
  isLast,
  children,
}: {
  readonly isLast: boolean;
  readonly children: ReactNode;
}) {
  return (
    <div className="relative ps-6">
      {/* One opacity group so the spine and rounded branch never double-darken where they meet. */}
      <span
        aria-hidden
        className="pointer-events-none absolute start-2.5 -top-px bottom-0 w-3 text-muted-foreground opacity-45"
      >
        {isLast ? null : <span className="absolute inset-y-0 start-0 border-s border-current" />}
        <span className="absolute start-0 top-0 h-[calc(50%+1px)] w-full rounded-es-md border-s border-b border-current" />
      </span>
      {children}
    </div>
  );
}

function RemoteSubagentOpenButton(props: {
  readonly parentRef: ScopedThreadRef;
  readonly remoteChild: OrchestrationV2RemoteTaskChild;
  readonly title: string;
}) {
  const opener = useLinkedThreadOpener(props.parentRef, props.remoteChild, props.title);
  const trigger = useSideThreadTrigger();
  if (!opener) return null;
  return (
    <Button
      size="sm"
      variant="outline"
      {...trigger((intent) => opener.open(intent), { panel: opener.mode === "linked" })}
    >
      <T>Open subagent</T>
    </Button>
  );
}

function BackgroundWorkDetailsContent(props: {
  readonly panelId: string;
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly rows: ReadonlyArray<BackgroundWorkRow>;
  readonly onOpenThread: (
    threadId: ThreadId,
    environmentId?: EnvironmentId,
    intent?: SideThreadOpenIntent,
  ) => void;
}) {
  const gt = useGT();
  const trigger = useSideThreadTrigger();
  const streamsOutput = useCommandOutputStreaming(props.environmentId);
  const parentRef = scopeThreadRef(props.environmentId, props.threadId);
  return (
    <div
      id={props.panelId}
      role="region"
      aria-label={gt`Background work`}
      className="grid grid-rows-[1fr] opacity-100 transition-[grid-template-rows,opacity] duration-200 ease-out starting:grid-rows-[0fr] starting:opacity-0 motion-reduce:transition-none"
    >
      <div className="min-h-0 overflow-hidden">
        <div className="relative mb-1.5 max-h-96 overflow-y-auto px-2 pe-2.5 [&>section:not(:first-child)]:pt-1">
          {props.rows.map(({ task, item, command, label, isCommandLabel, progress }, index) => {
            // bottega: Headings distinguish grouped terminals while a longer invocation stays available below.
            const commandHeading = isCommandLabel && props.rows.length > 1;
            const title =
              isCommandLabel && !commandHeading
                ? gt({ context: "title of a background shell command" })`Command`
                : label;
            const itemId =
              task.itemId ?? (item?.type === "command_execution" ? item.id : undefined);
            const showCommand = Boolean(command && !(commandHeading && command === label));
            const showOutput = Boolean(itemId && streamsOutput && item?.status === "running");
            const childThreadId = task.kind === "subagent" ? task.childThreadId : undefined;
            const remoteChild =
              task.kind === "subagent" && item?.type === "subagent" ? item.remoteChild : undefined;
            const isLast = index === props.rows.length - 1;
            return (
              <BackgroundWorkBranchRow key={task.taskId} isLast={isLast}>
                <section className="space-y-1.5 px-1.5 py-1 text-xs">
                  <div className="flex items-baseline justify-between gap-3">
                    <h3
                      dir={commandHeading ? undefined : textDirection(title)}
                      className="min-w-0 wrap-anywhere font-medium text-foreground"
                    >
                      {commandHeading ? (
                        <code className="whitespace-pre-wrap">{label}</code>
                      ) : (
                        title
                      )}
                    </h3>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {item?.status === "waiting" || backgroundWorkHoldsCompletion([task])
                        ? gt({ context: "status of background work" })`Waiting`
                        : gt({ context: "status of background work" })`Running`}
                    </span>
                  </div>
                  {progress ? <p className="text-muted-foreground">{progress}</p> : null}
                  {showCommand || showOutput ? (
                    <ShellCommandBlock command={showCommand ? command : undefined}>
                      {showOutput && itemId ? (
                        <CommandOutputPanel
                          environmentId={props.environmentId}
                          threadId={task.sourceThreadId ?? item?.threadId ?? props.threadId}
                          itemId={itemId}
                        />
                      ) : null}
                    </ShellCommandBlock>
                  ) : null}
                  {childThreadId ? (
                    <Button
                      size="sm"
                      variant="outline"
                      {...trigger((intent) => props.onOpenThread(childThreadId, undefined, intent))}
                    >
                      <T>Open subagent</T>
                    </Button>
                  ) : remoteChild ? (
                    <RemoteSubagentOpenButton
                      parentRef={parentRef}
                      remoteChild={remoteChild}
                      title={title}
                    />
                  ) : null}
                </section>
              </BackgroundWorkBranchRow>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function BackgroundWorkDetails(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly rows: ReadonlyArray<BackgroundWorkRow>;
  readonly onOpenThread: (
    threadId: ThreadId,
    environmentId?: EnvironmentId,
    intent?: SideThreadOpenIntent,
  ) => void;
}) {
  const { open, panelId } = useThreadNowDisclosure();
  if (!open) return null;
  return <BackgroundWorkDetailsContent {...props} panelId={panelId} />;
}
