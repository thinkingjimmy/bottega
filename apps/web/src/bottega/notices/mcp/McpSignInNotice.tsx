/**
 * [INPUT]: A provider's MCP sign-in notice, environment commands, and the shared timeline notice.
 * [OUTPUT]: A compact warning row with an independent sign-in action and copyable diagnostics.
 * [POS]: Renders actionable MCP sign-in notices in the Web and desktop chat timeline.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type {
  OrchestrationV2ProjectedTurnItem,
  OrchestrationV2TurnItem,
} from "@t3tools/contracts/orchestrationV2";
import { useAtomValue } from "@effect/atom-react";
import * as DateTime from "effect/DateTime";
import { presentWorkLogNotice } from "@t3tools/client-runtime/work-log/notice";
import { useMessages } from "gt-react";

import { McpSignInAction } from "../../../components/chat/McpSignInAction";
import { threadEnvironment } from "../../../state/threads";
import { TimelineNotice } from "../timeline/TimelineNotice";

export function McpSignInNotice({
  item,
  server,
  visibility,
  environmentId,
  expanded,
  onToggle,
}: {
  item: Extract<OrchestrationV2TurnItem, { type: "system_notice" }>;
  server: string;
  visibility: OrchestrationV2ProjectedTurnItem["visibility"];
  environmentId: EnvironmentId;
  expanded: boolean;
  onToggle: () => void;
}) {
  const m = useMessages();
  const signedIn = useAtomValue(
    threadEnvironment.mcpSignedInAtom(environmentId, {
      threadId: item.threadId,
      server,
      noticeAt: DateTime.toEpochMillis(item.updatedAt),
    }),
  );
  return (
    <TimelineNotice
      item={item}
      visibility={visibility}
      notice={presentWorkLogNotice(item, m, { signedIn })}
      expanded={expanded}
      onToggle={onToggle}
      canCopy
      action={
        !signedIn && item.providerThreadId !== null ? (
          <McpSignInAction
            environmentId={environmentId}
            threadId={item.threadId}
            providerThreadId={item.providerThreadId}
            server={server}
          />
        ) : null
      }
    />
  );
}
