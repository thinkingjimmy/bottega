/**
 * [INPUT]: A thread's scheduled task, time preferences, permissions and task actions.
 * [OUTPUT]: An editable summary with the schedule and a menu for operating the task.
 * [POS]: One row of the Automations section in thread details.
 * [PROTOCOL]: Update this header when making changes.
 */
import { reportedScheduledRunStatus, type ScheduledTask } from "@t3tools/contracts/scheduledTask";
import type { TimestampFormat } from "@t3tools/contracts/settings";
import { msg, T, useGT, useMessages, type Msg } from "gt-react";
import { useEffect, useId, useRef, useState } from "react";

import {
  AlarmClockIcon,
  CheckIcon,
  ClockIcon,
  DismissWokeIcon,
  EllipsisIcon,
  PencilIcon,
  PlayIcon,
  RotateCcwIcon,
  SyncIcon,
} from "~/bottega/icons";
import { ThreadDetailsControl } from "~/components/chat/ThreadDetailsControl";
import {
  THREAD_DETAILS_PANEL_CHEVRON_CLASS,
  THREAD_DETAILS_PANEL_ICON_CLASS,
  THREAD_DETAILS_PANEL_SPLIT_GROUP_CLASS,
  THREAD_DETAILS_PANEL_SPLIT_SEPARATOR_CLASS,
} from "~/components/chat/threadDetailsPanelStyles";
import { ScheduledRelativeLabel } from "~/components/settings/ScheduledRelativeLabel";
import { scheduleLabel } from "~/components/settings/scheduledTasksSettings.logic";
import {
  Menu,
  MenuCheckboxItem,
  MenuItem,
  MenuPopup,
  MenuSeparator,
  MenuTrigger,
} from "~/components/ui/menu";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { cn } from "~/lib/utils";
import { textDirection } from "~/textDirection";

const RUN_LABELS = {
  never: msg("Never run"),
  running: msg({ context: "scheduled task run status" })`Running`,
  queued: msg({ context: "scheduled task run status" })`Queued`,
  succeeded: msg("Last run succeeded"),
  failed: msg("Last run failed"),
} satisfies Record<ReturnType<typeof reportedScheduledRunStatus>, string | Msg>;

// Opening the panel should not replay a confirmation for an old run.
function useNewRunSuccess(completedAt: string | null) {
  const [seen, setSeen] = useState(completedAt);
  const show = completedAt !== null && completedAt !== seen;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- cancel the confirmation timer if another run starts or the row closes
  useEffect(() => {
    if (!show) return;
    const timer = window.setTimeout(() => setSeen(completedAt), 1_900);
    return () => window.clearTimeout(timer);
  }, [completedAt, show]);
  return show;
}

export function ThreadDetailsAutomationRow({
  task,
  timestampFormat,
  timeZone,
  canOperate,
  onEdit,
  onRun,
  onEnabledChange,
}: {
  readonly task: ScheduledTask;
  readonly timestampFormat: TimestampFormat;
  readonly timeZone: string | undefined;
  readonly canOperate: boolean;
  readonly onEdit: () => void;
  readonly onRun: () => void;
  readonly onEnabledChange: (enabled: boolean) => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const anchor = useRef<HTMLLIElement>(null);
  const summaryId = useId();
  const schedule = scheduleLabel(
    task.schedule,
    timestampFormat,
    timeZone,
    task.nextRunAt,
    messages,
  );
  const webhook = task.schedule.type === "webhook";
  const status = reportedScheduledRunStatus(task);
  const active = status === "running" || status === "queued";
  // A held occurrence can report failure while its message is still in the queue.
  const runPending = active || task.lastRunQueued === true || task.lastRunInProgress === true;
  const failed = status === "failed";
  const succeeded = useNewRunSuccess(status === "succeeded" ? task.lastRunAt : null);
  const result = messages(RUN_LABELS[status]);
  const next =
    task.blockedByPolicy ??
    (!task.enabled ? (
      gt`Paused`
    ) : webhook ? (
      gt`Listening`
    ) : (
      <span className="whitespace-nowrap">
        <ScheduledRelativeLabel value={task.nextRunAt} />
      </span>
    ));
  const showResult =
    task.blockedByPolicy === undefined && (active || succeeded || (task.enabled && failed));
  const ResultIcon = failed ? RotateCcwIcon : succeeded ? CheckIcon : SyncIcon;
  const Icon = showResult ? ResultIcon : task.enabled ? AlarmClockIcon : DismissWokeIcon;
  const tone =
    showResult &&
    (failed ? "text-destructive" : succeeded ? "text-success-foreground" : "text-foreground");
  const RunIcon = active || failed ? ResultIcon : PlayIcon;
  const details = (
    <div className="text-pretty whitespace-normal wrap-anywhere">
      <p className="font-medium" dir={textDirection(task.title)}>
        {task.title}
      </p>
      <p className="text-balance text-muted-foreground">
        {schedule} · {next}
      </p>
      <p className={failed ? "text-destructive" : "text-muted-foreground"}>{result}</p>
    </div>
  );

  return (
    <li ref={anchor} className={THREAD_DETAILS_PANEL_SPLIT_GROUP_CLASS}>
      <SharedTooltipTrigger
        side="left"
        label={details}
        render={
          <ThreadDetailsControl
            part="primary"
            multiline
            aria-label={gt`Edit ${{ title: task.title }}`}
            aria-describedby={summaryId}
            onClick={onEdit}
          />
        }
      >
        <Icon
          aria-hidden
          className={cn(
            THREAD_DETAILS_PANEL_ICON_CLASS,
            "mt-0.5 self-start",
            tone,
            status === "running" && "motion-safe:animate-spin",
          )}
        />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span
            className={cn("block truncate leading-4.5", !task.enabled && "text-muted-foreground")}
            dir={textDirection(task.title)}
          >
            {task.title}
          </span>
          <span
            id={summaryId}
            className="flex items-center gap-1.5 text-2xs font-normal text-muted-foreground tabular-nums"
          >
            <span className="min-w-0 truncate">{schedule}</span>
            <span aria-hidden className="opacity-70">
              ·
            </span>
            <span className={cn("max-w-1/2 shrink-0 truncate", tone)}>
              {showResult ? result : next}
            </span>
          </span>
        </span>
      </SharedTooltipTrigger>
      <span aria-hidden className={THREAD_DETAILS_PANEL_SPLIT_SEPARATOR_CLASS} />
      <Menu>
        <MenuTrigger
          render={
            <ThreadDetailsControl
              part="secondary"
              aria-label={gt`Actions for ${{ title: task.title }}`}
            />
          }
        >
          <EllipsisIcon className={THREAD_DETAILS_PANEL_CHEVRON_CLASS} />
        </MenuTrigger>
        <MenuPopup align="end" anchor={anchor} className="w-(--anchor-width)">
          <div className="px-2 py-1.5 text-xs">{details}</div>
          <MenuSeparator />
          {!webhook && (
            <MenuItem
              aria-label={active || failed ? undefined : gt`Run ${{ title: task.title }} now`}
              disabled={!canOperate || runPending}
              onClick={onRun}
            >
              <RunIcon />
              {active ? result : failed ? <T>Retry</T> : <T>Run now</T>}
            </MenuItem>
          )}
          <MenuItem onClick={onEdit}>
            <PencilIcon />
            <T>Edit automation</T>
          </MenuItem>
          <MenuCheckboxItem
            variant="switch"
            checked={task.enabled}
            disabled={!canOperate}
            closeOnClick={false}
            onCheckedChange={onEnabledChange}
          >
            <span className="flex items-center gap-2">
              <ClockIcon className="-mx-0.5 text-muted-foreground opacity-80" />
              {webhook ? gt`Enabled` : gt`Run on schedule`}
            </span>
          </MenuCheckboxItem>
        </MenuPopup>
      </Menu>
    </li>
  );
}
