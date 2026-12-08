/**
 * [INPUT]: Thread identity, workspace state, project name, and browser capability flag.
 * [OUTPUT]: Localized surface items ready for wide ThreadInspectorOverview and compact ThreadInspectorLauncherSheet.
 * [POS]: Shared data and i18n projection hook for the mobile thread inspector launcher.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { resolveSubagentPillSegment } from "@t3tools/client-runtime/state/thread-subagents";
import { part, plural, useGT, useMessages } from "gt-react-native";

import { deviceEnvironment } from "../../../../state/device";
import { useThreadServerBrowserTabs } from "../../../../state/preview";
import { useEnvironmentQuery } from "../../../../state/query";
import { threadDevicePreviews } from "../../../devices/threadDevicePreviews";
import { useThreadTurnSubagents } from "../../../threads/ThreadAgentsSheet";
import {
  buildThreadInspectorOverviewItems,
  type ThreadInspectorOverviewItem,
} from "./threadInspectorOverview.logic";

export interface ThreadInspectorOverviewSource {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly hasWorkspace: boolean;
  readonly projectName?: string | null | undefined;
  readonly browserEnabled: boolean;
}

export function useThreadInspectorOverviewItems(
  source: ThreadInspectorOverviewSource,
): ReadonlyArray<ThreadInspectorOverviewItem> {
  const gt = useGT();
  const messages = useMessages();
  const turn = useThreadTurnSubagents(source);
  const agentStatus = resolveSubagentPillSegment(turn, messages)?.label;
  const hasLiveAgents = (turn?.liveCount ?? 0) > 0;
  const browser = useThreadServerBrowserTabs({
    environmentId: source.environmentId,
    threadId: source.threadId,
    enabled: source.browserEnabled,
  });
  const browserTabCount = browser.tabs.length;
  const browserStatus =
    browserTabCount > 0
      ? gt`${plural(
          { count: browserTabCount },
          {
            one: part`${{ count: browserTabCount }} tab`,
            other: part`${{ count: browserTabCount }} tabs`,
          },
        )}`
      : undefined;
  const devices = useEnvironmentQuery(
    deviceEnvironment.state({ environmentId: source.environmentId, input: {} }),
  );
  const threadDevices = threadDevicePreviews(devices.data, source.threadId);
  const firstDevice = threadDevices[0];
  const deviceStatus =
    firstDevice === undefined
      ? undefined
      : threadDevices.length === 1
        ? gt`1 running · ${{ name: firstDevice.name }}`
        : gt`${plural(
            { count: threadDevices.length },
            {
              one: part`${{ count: threadDevices.length }} running`,
              other: part`${{ count: threadDevices.length }} running`,
            },
          )} · ${{ name: firstDevice.name }}`;

  return buildThreadInspectorOverviewItems({
    hasWorkspace: source.hasWorkspace,
    projectName: source.projectName,
    agentStatus,
    hasLiveAgents,
    browserTabCount,
    browserStatus,
    deviceCount: threadDevices.length,
    deviceStatus,
    labels: {
      files: gt({ context: "screen title, workspace files" })`Files`,
      agents: gt`Agents`,
      browser: gt({ context: "screen title" })`Browser`,
      devices: gt({ context: "screen title" })`Devices`,
    },
  });
}
