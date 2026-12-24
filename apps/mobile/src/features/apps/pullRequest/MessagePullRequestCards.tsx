/**
 * [INPUT]: Deduplicated turn PR mentions, streaming flag, and scoped thread ref.
 * [OUTPUT]: Native inline interactive PR cards resolved against active environment projects.
 * [POS]: Entry hook mounted beneath the anchor reply row of each assistant turn in ThreadFeed.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useAtomValue } from "@effect/atom-react";
import type { MessagePullRequestMention } from "@t3tools/client-runtime/bottega/message-pr-card";
import { resolveChangeRequestLinkTarget } from "@t3tools/client-runtime/change-request-links";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { PullRequestRef } from "@t3tools/contracts/pullRequest";
import { View } from "react-native";

import { useProjects, useQuietThreadShell } from "../../../state/entities";
import { environmentServerConfigsAtom } from "../../../state/server";

import { MessagePullRequestCard } from "./MessagePullRequestCard";

function MessagePullRequestCardList({
  mentions,
  threadRef,
}: {
  readonly mentions: ReadonlyArray<MessagePullRequestMention>;
  readonly threadRef: ScopedThreadRef;
}) {
  const projects = useProjects();
  const serverConfigs = useAtomValue(environmentServerConfigsAtom);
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
    <View className="mt-2.5 gap-2">
      {resolved.map((entry) => (
        <MessagePullRequestCard
          key={entry.mention.key}
          mention={entry.mention}
          reference={entry.reference}
          environmentId={entry.environmentId}
          threadRef={threadRef}
        />
      ))}
    </View>
  );
}

export function MessagePullRequestCards({
  mentions,
  threadRef,
  streaming,
}: {
  readonly mentions: ReadonlyArray<MessagePullRequestMention> | undefined;
  readonly threadRef: ScopedThreadRef;
  readonly streaming: boolean;
}) {
  if (streaming || !mentions || mentions.length === 0) return null;
  return <MessagePullRequestCardList mentions={mentions} threadRef={threadRef} />;
}
