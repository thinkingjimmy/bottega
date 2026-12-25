/**
 * [INPUT]: Pending work, matching turn items, localized status, and thread-scoped actions.
 * [OUTPUT]: The attached background work row with inline expandable details and a separate Stop control.
 * [POS]: Sits in the composer's top bar alongside the checkout context.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { SideThreadOpenIntent } from "@t3tools/client-runtime/side-thread";
import type { ThreadStructure } from "@t3tools/client-runtime/state/shell";
import { presentPendingBackgroundWork } from "@t3tools/client-runtime/state/thread-execution";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2PendingBackgroundTask } from "@t3tools/contracts/orchestrationV2";
import { formatDuration } from "@t3tools/shared/orchestrationTimingCopy";
import * as DateTime from "effect/DateTime";
import { useGT, useMessages } from "gt-react";
import { ChevronRightIcon, SquareIcon } from "lucide-react";
import { useId } from "react";
import { BackgroundWorkDetails } from "~/components/chat/BackgroundWorkDetails";
import { ThreadNowDisclosure, useThreadNowDisclosure } from "~/components/chat/ThreadNow";
import { Button } from "~/components/ui/button";
import { tickTextContent } from "~/lib/tickTextContent";
import { cn } from "~/lib/utils";
import { textDirection } from "~/textDirection";
import { backgroundWorkRow, type BackgroundWorkRow } from "./rows";

interface BackgroundWorkBarProps {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly tasks: ReadonlyArray<OrchestrationV2PendingBackgroundTask>;
  readonly turnItems: ThreadStructure["turnItems"];
  readonly stopDisabled: boolean;
  readonly stopping: boolean;
  readonly onStop: () => Promise<void>;
  readonly onOpenThread: (
    threadId: ThreadId,
    environmentId?: EnvironmentId,
    intent?: SideThreadOpenIntent,
  ) => void;
}

function BackgroundWorkBarContent(
  props: BackgroundWorkBarProps & {
    readonly rows: ReadonlyArray<BackgroundWorkRow>;
    readonly only: BackgroundWorkRow | undefined;
    readonly title: string;
    readonly status: string;
    readonly waiting: boolean;
    readonly startedAtMs: number | null;
    readonly latestProgress: BackgroundWorkRow | undefined;
  },
) {
  const gt = useGT();
  const messages = useMessages();
  const statusId = useId();
  const { open, setOpen, panelId } = useThreadNowDisclosure();
  return (
    <div data-background-work-bar="" className="@container/work flex min-w-0 flex-col">
      <div className="flex min-h-10 min-w-0 items-center gap-2 px-2 text-xs pointer-coarse:min-h-11">
        <Button
          variant="ghost-muted"
          size="compact"
          aria-expanded={open}
          aria-controls={panelId}
          aria-label={gt`Show details for ${{ name: props.title }}`}
          aria-describedby={statusId}
          onClick={() => setOpen(!open)}
          className="group/work min-w-0 shrink pointer-coarse:min-h-11"
        >
          <span
            aria-hidden="true"
            className={cn(
              "me-0.5 size-1.5 shrink-0 rounded-full",
              props.stopping || props.waiting ? "bg-warning" : "bg-success",
            )}
          />
          <span
            dir={props.only?.isCommandLabel ? undefined : textDirection(props.title)}
            className={cn(
              "truncate text-left font-medium text-foreground",
              props.only?.isCommandLabel && "font-mono",
            )}
          >
            {props.title}
          </span>
          <span aria-hidden="true" className="text-muted-foreground">
            ·
          </span>
          <span id={statusId} role="status" className="shrink-0 font-normal text-muted-foreground">
            {props.status}
          </span>
          <ChevronRightIcon
            aria-hidden="true"
            className={cn(
              "size-3 shrink-0 text-muted-foreground transition-transform duration-150 group-hover/work:text-foreground motion-reduce:transition-none rtl:rotate-180",
              open && "rotate-90 rtl:rotate-90",
            )}
          />
        </Button>
        {props.latestProgress ? (
          <span className="min-w-0 truncate text-muted-foreground @max-[420px]/work:hidden">
            {props.only
              ? props.latestProgress.progress
              : `${props.latestProgress.label} · ${props.latestProgress.progress}`}
          </span>
        ) : null}
        <div className="ms-auto flex shrink-0 items-center gap-2">
          {props.startedAtMs === null ? null : (
            <span
              className="text-muted-foreground tabular-nums @max-[360px]/work:hidden"
              ref={tickTextContent(
                (now) => formatDuration(Math.max(1_000, now - props.startedAtMs!), messages),
                true,
              )}
            />
          )}
          <Button
            variant="ghost-muted"
            size="compact"
            disabled={props.stopDisabled || props.stopping}
            onClick={() => void props.onStop()}
          >
            <SquareIcon aria-hidden="true" className="size-3" />
            {props.only ? gt({ context: "verb, stops background work" })`Stop` : gt`Stop all`}
          </Button>
        </div>
      </div>
      <BackgroundWorkDetails
        environmentId={props.environmentId}
        threadId={props.threadId}
        rows={props.rows}
        onOpenThread={props.onOpenThread}
      />
    </div>
  );
}

export function BackgroundWorkBar(props: BackgroundWorkBarProps) {
  const gt = useGT();
  const messages = useMessages();
  const presentation = presentPendingBackgroundWork(props.tasks, messages);
  if (!presentation) return null;
  const labels = new Map(presentation.items.map((item) => [item.taskId, item.label]));
  const rows = props.tasks.map((task) =>
    backgroundWorkRow(task, props.turnItems, labels.get(task.taskId)!),
  );
  const only = rows.length === 1 ? rows[0] : undefined;
  const title = only?.label ?? presentation.label;
  const startedAt = only?.item?.startedAt;
  const startedAtMs = startedAt ? DateTime.toEpochMillis(startedAt) : null;
  const latestProgress = rows
    .filter((row) => row.progress)
    .sort((a, b) => b.updatedAtMs - a.updatedAtMs)[0];
  const status = props.stopping
    ? gt({ context: "status of background work" })`Stopping`
    : presentation.waiting
      ? gt({ context: "status of background work" })`Waiting`
      : gt({ context: "status of background work" })`Running`;
  return (
    <ThreadNowDisclosure>
      <BackgroundWorkBarContent
        {...props}
        rows={rows}
        only={only}
        title={title}
        status={status}
        waiting={presentation.waiting}
        startedAtMs={startedAtMs}
        latestProgress={latestProgress}
      />
    </ThreadNowDisclosure>
  );
}
