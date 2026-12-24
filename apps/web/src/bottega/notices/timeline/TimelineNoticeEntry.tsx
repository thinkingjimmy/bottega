/**
 * [INPUT]: A projected work log notice and the timeline's actions and timestamp settings.
 * [OUTPUT]: TimelineNoticeEntry, which connects notice UI to the current thread.
 * [POS]: Routes timeline notices and their available actions in the web client.
 * [PROTOCOL]: Update this header when making changes.
 */
import { notificationChildThreadId } from "@t3tools/client-runtime/state/thread-execution";
import {
  presentWorkLogNotice,
  type WorkLogNoticeItem,
} from "@t3tools/client-runtime/work-log/notice";
import {
  ORCHESTRATION_V2_WORKSPACE_PREPARATION_FAILURE_CODE,
  type OrchestrationV2ProjectedTurnItem,
} from "@t3tools/contracts/orchestrationV2";
import { T, useGT, useMessages } from "gt-react";
import { ExternalLinkIcon, RotateCcwIcon } from "lucide-react";
import { use } from "react";

import { TimelineRowTimestamp } from "../../../components/chat/TimelineRowParts";
import { TimelineRowCtx } from "../../../components/chat/timelineRowContext";
import { Button, InlineButton } from "../../../components/ui/button";
import { formatUpcomingTimestamp } from "../../../timestampFormat";
import { McpSignInNotice } from "../mcp/McpSignInNotice";
import { TimelineNotice } from "./TimelineNotice";

export function TimelineNoticeEntry({
  item,
  visibility,
  createdAt,
  expanded,
  onToggle,
}: {
  item: WorkLogNoticeItem;
  visibility: OrchestrationV2ProjectedTurnItem["visibility"];
  createdAt: string;
  expanded: boolean;
  onToggle: () => void;
}) {
  const ctx = use(TimelineRowCtx);
  const m = useMessages();
  const gt = useGT();
  const failed = item.type === "error" && item.status === "failed";
  if (item.type === "system_notice" && item.mcpSignIn) {
    return (
      <McpSignInNotice
        item={item}
        server={item.mcpSignIn.server}
        visibility={visibility}
        environmentId={ctx.activeThreadEnvironmentId}
        expanded={expanded}
        onToggle={onToggle}
      />
    );
  }

  const resetAt = failed && item.failure.class === "usage_limit" ? item.failure.resetAt : null;
  const timeZone = resetAt ? new Intl.DateTimeFormat().resolvedOptions().timeZone : "";
  const resetTime = resetAt
    ? `${formatUpcomingTimestamp(resetAt, ctx.timestampFormat, undefined, timeZone, m)} (${timeZone})`
    : null;
  const verificationUrl = item.type === "error" ? item.failure.verificationUrl : undefined;
  const retryRunId =
    failed &&
    item.runId !== null &&
    item.failure.code === ORCHESTRATION_V2_WORKSPACE_PREPARATION_FAILURE_CODE &&
    ctx.retryableWorkspacePreparationRunIds.has(item.runId)
      ? item.runId
      : null;
  const childThreadId =
    item.type === "notification" ? notificationChildThreadId(item.source) : undefined;
  const action =
    verificationUrl !== undefined ? (
      <Button
        size="xs"
        variant="outline"
        render={<a href={verificationUrl} target="_blank" rel="noopener noreferrer" />}
      >
        <T>Verify Google account</T>
        <ExternalLinkIcon aria-hidden />
      </Button>
    ) : retryRunId !== null && ctx.onRetryWorkspacePreparation ? (
      <Button
        type="button"
        size="xs"
        variant="outline"
        onClick={() => ctx.onRetryWorkspacePreparation?.(retryRunId)}
      >
        <RotateCcwIcon aria-hidden />
        <T>Retry</T>
      </Button>
    ) : childThreadId ? (
      <InlineButton
        aria-label={gt`Open subagent thread`}
        onClick={() => ctx.onOpenThread(childThreadId)}
      >
        <T>Open subagent</T>
      </InlineButton>
    ) : null;

  return (
    <TimelineNotice
      item={item}
      visibility={visibility}
      notice={presentWorkLogNotice(item, m, { resetTime })}
      expanded={expanded}
      onToggle={onToggle}
      timestamp={
        <TimelineRowTimestamp
          createdAt={createdAt}
          timestampFormat={ctx.timestampFormat}
          alwaysVisible={failed}
        />
      }
      action={action}
    />
  );
}
