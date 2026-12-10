/**
 * [INPUT]: Resolved background work rows, the dialog trigger, and live command output.
 * [OUTPUT]: BackgroundWorkDetails with named command groups, full invocations, output, and child-thread links.
 * [POS]: The details dialog opened from the composer's background work shelf.
 * [PROTOCOL]: Update this header when making changes.
 */
import type {
  EnvironmentId,
  OrchestrationV2RemoteTaskChild,
  ScopedThreadRef,
  ThreadId,
} from "@t3tools/contracts";
import type { SideThreadOpenIntent } from "@t3tools/client-runtime/side-thread";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { backgroundWorkHoldsCompletion } from "@t3tools/shared/orchestrationV2PendingBackgroundWork";
import { T, useGT } from "gt-react";
import { useState, type ReactNode } from "react";

// bottega: The shelf and the dialog share each task's command and output identity.
import type { BackgroundWorkRow } from "~/bottega/composer/backgroundWork/rows";
import { useSideThreadTrigger } from "../../hooks/useSideThreadTrigger";
import { useLinkedThreadOpener } from "../../state/linkedThreadView";
import { Button } from "../ui/button";
import { Dialog, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from "../ui/dialog";
import { CommandOutputPanel, useCommandOutputStreaming } from "./CommandOutputPanel";
import { ShellCommandBlock } from "./ShellCommandBlock";

function RemoteSubagentOpenButton(props: {
  readonly parentRef: ScopedThreadRef;
  readonly remoteChild: OrchestrationV2RemoteTaskChild;
  readonly title: string;
  readonly onOpened: () => void;
}) {
  const opener = useLinkedThreadOpener(props.parentRef, props.remoteChild, props.title);
  const trigger = useSideThreadTrigger();
  if (!opener) return null;
  return (
    <Button
      size="sm"
      variant="outline"
      {...trigger(
        (intent) => {
          props.onOpened();
          opener.open(intent);
        },
        { panel: opener.mode === "linked" },
      )}
    >
      <T>Open subagent</T>
    </Button>
  );
}

export function BackgroundWorkDetails(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly rows: ReadonlyArray<BackgroundWorkRow>;
  readonly children: ReactNode;
  readonly onOpenThread: (
    threadId: ThreadId,
    environmentId?: EnvironmentId,
    intent?: SideThreadOpenIntent,
  ) => void;
}) {
  const gt = useGT();
  const trigger = useSideThreadTrigger();
  const [open, setOpen] = useState(false);
  const streamsOutput = useCommandOutputStreaming(props.environmentId);
  const parentRef = scopeThreadRef(props.environmentId, props.threadId);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {props.children}
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>
            <T>Background work</T>
          </DialogTitle>
        </DialogHeader>
        <DialogPanel>
          <div className="space-y-5">
            {props.rows.map(({ task, item, command, label, isCommandLabel, progress }) => {
              // bottega: Headings distinguish grouped terminals while a longer invocation stays available below.
              const commandHeading = isCommandLabel && props.rows.length > 1;
              const title =
                isCommandLabel && !commandHeading
                  ? gt({ context: "title of a background shell command" })`Command`
                  : label;
              const itemId =
                task.itemId ?? (item?.type === "command_execution" ? item.id : undefined);
              const childThreadId = task.kind === "subagent" ? task.childThreadId : undefined;
              const remoteChild =
                task.kind === "subagent" && item?.type === "subagent"
                  ? item.remoteChild
                  : undefined;
              return (
                <section key={task.taskId} className="space-y-2 text-sm">
                  <div className="flex items-baseline justify-between gap-3">
                    <h3 className="min-w-0 wrap-anywhere font-medium">
                      {commandHeading ? (
                        <code className="whitespace-pre-wrap">{label}</code>
                      ) : (
                        title
                      )}
                    </h3>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {backgroundWorkHoldsCompletion([task])
                        ? gt({ context: "status of background work" })`Waiting`
                        : gt({ context: "status of background work" })`Running`}
                    </span>
                  </div>
                  {progress ? <p className="text-muted-foreground">{progress}</p> : null}
                  {command && !(commandHeading && command === label) ? (
                    <div className="rounded-md border border-border bg-muted/20 p-3 font-mono text-xs whitespace-pre-wrap break-words">
                      <ShellCommandBlock command={command} />
                    </div>
                  ) : null}
                  {itemId && streamsOutput && item?.status === "running" ? (
                    <div className="font-mono text-xs whitespace-pre-wrap break-words">
                      <CommandOutputPanel
                        environmentId={props.environmentId}
                        threadId={task.sourceThreadId ?? item?.threadId ?? props.threadId}
                        itemId={itemId}
                      />
                    </div>
                  ) : null}
                  {childThreadId ? (
                    <Button
                      size="sm"
                      variant="outline"
                      {...trigger((intent) => {
                        setOpen(false);
                        props.onOpenThread(childThreadId, undefined, intent);
                      })}
                    >
                      <T>Open subagent</T>
                    </Button>
                  ) : remoteChild ? (
                    <RemoteSubagentOpenButton
                      parentRef={parentRef}
                      remoteChild={remoteChild}
                      title={title}
                      onOpened={() => setOpen(false)}
                    />
                  ) : null}
                </section>
              );
            })}
          </div>
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  );
}
