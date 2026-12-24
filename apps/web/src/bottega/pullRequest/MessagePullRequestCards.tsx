/**
 * [INPUT]: Deduplicated turn PR mentions, thread ref, workspace cwd, streaming state, and operate flag.
 * [OUTPUT]: Zero or more inline interactive PR cards matched to projects in the active environment.
 * [POS]: Entry hook mounted below the anchor reply row of each assistant turn in TimelineAssistantRows.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { MessagePullRequestMention } from "@t3tools/client-runtime/bottega/message-pr-card";
import { resolveChangeRequestLinkTarget } from "@t3tools/client-runtime/change-request-links";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { PullRequestRef } from "@t3tools/contracts/pullRequest";

import { useProjects, useQuietThreadShell, useServerConfigs } from "~/state/entities";
import { usePrimaryEnvironmentId } from "~/state/environments";

import { MessagePullRequestCard } from "./MessagePullRequestCard";

function MessagePullRequestCardList({
  mentions,
  threadRef,
  cwd,
  canOperateThread,
}: {
  readonly mentions: ReadonlyArray<MessagePullRequestMention>;
  readonly threadRef: ScopedThreadRef;
  readonly cwd: string | undefined;
  readonly canOperateThread: boolean;
}) {
  const projects = useProjects();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const serverConfigs = useServerConfigs();
  const threadShell = useQuietThreadShell(threadRef);

  const resolved: Array<{
    readonly mention: MessagePullRequestMention;
    readonly environmentId: EnvironmentId;
    readonly reference: PullRequestRef;
  }> = [];

  for (const mention of mentions) {
    const target = resolveChangeRequestLinkTarget({
      url: mention.url,
      projects,
      configLoaded: (environmentId) => serverConfigs.has(environmentId),
      environmentId: threadRef.environmentId,
      projectId: threadShell?.projectId,
      primaryEnvironmentId,
      lendHostProject: true,
    });
    if (target === null) continue;
    resolved.push({
      mention,
      environmentId: target.project.environmentId,
      reference: {
        projectId: target.project.id,
        ...(target.host === undefined ? {} : { host: target.host }),
        repository: target.repository,
        number: target.number,
      },
    });
  }

  if (resolved.length === 0) return null;

  return (
    <div className="mt-2.5 flex min-w-0 flex-col gap-2">
      {resolved.map((entry) => (
        <MessagePullRequestCard
          key={entry.mention.key}
          mention={entry.mention}
          reference={entry.reference}
          environmentId={entry.environmentId}
          threadRef={threadRef}
          cwd={cwd}
          canOperateThread={canOperateThread}
        />
      ))}
    </div>
  );
}

export function MessagePullRequestCards({
  mentions,
  threadRef,
  cwd,
  streaming,
  canOperateThread,
}: {
  readonly mentions: ReadonlyArray<MessagePullRequestMention> | undefined;
  readonly threadRef: ScopedThreadRef | null;
  readonly cwd: string | undefined;
  readonly streaming: boolean;
  readonly canOperateThread: boolean;
}) {
  if (streaming || threadRef === null || !mentions || mentions.length === 0) return null;
  return (
    <MessagePullRequestCardList
      mentions={mentions}
      threadRef={threadRef}
      cwd={cwd}
      canOperateThread={canOperateThread}
    />
  );
}
