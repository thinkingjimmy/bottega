/**
 * [INPUT]: The current thread, workspace access, and available previews.
 * [OUTPUT]: The launcher shown when the thread inspector has no open content.
 * [POS]: Shares the launcher between the wide inspector column and the compact sheet.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { resolveSubagentPillSegment } from "@t3tools/client-runtime/state/thread-subagents";
import { useGT, useMessages, plural, part } from "gt-react-native";
import { use } from "react";
import { Pressable, View } from "react-native";

import { AppBar } from "../../../../components/ui/AppBar";
import { SymbolView, type AppSymbolName } from "../../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../../components/ui/AppText";
import { ScreenScrollView } from "../../../../components/ui/ScreenScrollView";
import { deviceEnvironment } from "../../../../state/device";
import { useThreadServerBrowserTabs } from "../../../../state/preview";
import { useEnvironmentQuery } from "../../../../state/query";
import { threadDevicePreviews } from "../../../devices/threadDevicePreviews";
import { useWorkspacePaneState } from "../../../layout/adaptive-workspace-context";
import { InspectorSheetContext } from "../../../layout/workspace-inspector-sheet";
import { useThreadTurnSubagents } from "../../../threads/ThreadAgentsSheet";

export type ThreadInspectorSurface = "agents" | "files" | "git" | "browser" | "device";

interface OverviewProps {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly hasWorkspace: boolean;
  readonly browserEnabled: boolean;
  readonly onOpen: (surface: ThreadInspectorSurface) => void;
}

export function ThreadInspectorOverview(props: OverviewProps) {
  const { inspectorVisible } = useWorkspacePaneState();
  const inSheet = use(InspectorSheetContext) !== null;
  return inspectorVisible || inSheet ? <Overview {...props} /> : null;
}

function Overview(props: OverviewProps) {
  const gt = useGT();
  const messages = useMessages();
  const turn = useThreadTurnSubagents(props);
  const agentStatus = resolveSubagentPillSegment(turn, messages)?.label;
  const browser = useThreadServerBrowserTabs({
    environmentId: props.environmentId,
    threadId: props.threadId,
    enabled: props.browserEnabled,
  });
  const devices = useEnvironmentQuery(
    deviceEnvironment.state({ environmentId: props.environmentId, input: {} }),
  );
  const threadDevices = threadDevicePreviews(devices.data, props.threadId);
  const hasDevices = threadDevices.length > 0;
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
  const actions: ReadonlyArray<{
    readonly key: ThreadInspectorSurface;
    readonly label: string;
    readonly icon: AppSymbolName;
    readonly visible: boolean;
    readonly detail?: string | undefined;
  }> = [
    { key: "agents", label: gt`Agents`, icon: "person.2", visible: true, detail: agentStatus },
    {
      key: "files",
      label: gt({ context: "screen title, workspace files" })`Files`,
      icon: "folder",
      visible: props.hasWorkspace,
    },
    {
      key: "git",
      label: gt`Changes`,
      icon: "arrow.triangle.branch",
      visible: props.hasWorkspace,
    },
    {
      key: "browser",
      label: gt({ context: "screen title" })`Browser`,
      icon: "globe",
      visible: browser.tabs.length > 0,
    },
    {
      key: "device",
      label: gt({ context: "screen title" })`Devices`,
      icon: "iphone",
      visible: hasDevices,
      detail: deviceStatus,
    },
  ];
  return (
    <View className="flex-1 bg-screen" testID="thread-inspector-overview">
      <AppBar title={gt`Open a surface`} hideBottomBorder />
      <ScreenScrollView
        contentInsetAdjustmentBehavior="automatic"
        nestedScrollEnabled
        className="flex-1"
        contentContainerClassName="grow justify-center px-4 py-5"
      >
        <View className="w-full max-w-xs self-center">
          {actions
            .filter(({ visible }) => visible)
            .map(({ key, label, icon, detail }) => (
              <Pressable
                key={key}
                accessibilityRole="button"
                onPress={() => props.onOpen(key)}
                className="min-h-12 flex-row items-center gap-2 rounded-md px-2 py-1.5 active:bg-subtle"
              >
                <SymbolView name={icon} size={18} tintColorClassName="accent-icon-muted" />
                <View className="min-w-0 flex-1">
                  <Text className="text-sm font-t3-medium text-foreground">{label}</Text>
                  {detail ? <Text className="text-xs text-foreground-muted">{detail}</Text> : null}
                </View>
                <SymbolView name="chevron.right" size={12} tintColorClassName="accent-icon-muted" />
              </Pressable>
            ))}
        </View>
      </ScreenScrollView>
    </View>
  );
}
