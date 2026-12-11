/**
 * [INPUT]: The current thread, workspace access, project name, and available previews.
 * [OUTPUT]: The PC-aligned centered launcher shown when the wide third-column inspector has no open surface.
 * [POS]: Renders the wide tablet/foldable empty state inside the workspace inspector column.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useGT } from "gt-react-native";
import { useState } from "react";
import { Pressable, View, type LayoutChangeEvent } from "react-native";

import { AppBar } from "../../../../components/ui/AppBar";
import { SymbolView } from "../../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../../components/ui/AppText";
import { ScreenScrollView } from "../../../../components/ui/ScreenScrollView";
import { cn } from "../../../../lib/cn";
import { useWorkspacePaneState } from "../../../layout/adaptive-workspace-context";
import {
  filterLauncherMoreItems,
  type ThreadInspectorSurface,
} from "./threadInspectorOverview.logic";
import { WideOverviewResourceSections } from "./ThreadInspectorResourceSections";
import {
  useThreadInspectorOverviewItems,
  type ThreadInspectorOverviewSource,
} from "./useThreadInspectorOverviewItems";
import { useThreadInspectorResources } from "./useThreadInspectorResources";

export type { ThreadInspectorSurface };

interface OverviewProps extends ThreadInspectorOverviewSource {
  readonly onOpen: (surface: ThreadInspectorSurface) => void;
}

export function ThreadInspectorOverview(props: OverviewProps) {
  const { inspectorVisible } = useWorkspacePaneState();
  return inspectorVisible ? <Overview {...props} /> : null;
}

const WIDE_TWO_COLUMN_MIN_WIDTH = 340;

function Overview(props: OverviewProps) {
  const gt = useGT();
  const [contentWidth, setContentWidth] = useState<number | null>(null);
  const items = useThreadInspectorOverviewItems(props);
  const resources = useThreadInspectorResources(props, {
    supportsInspectorColumn: true,
    onOpenSurface: props.onOpen,
  });
  const remainingItems = resources.hasAny
    ? filterLauncherMoreItems(items, {
        hasExpandedAgents: resources.subagentRows.length > 0,
        hasExpandedDevices: resources.devices.length > 0,
      })
    : items;
  const twoColumn = contentWidth !== null && contentWidth >= WIDE_TWO_COLUMN_MIN_WIDTH;

  const handleLayout = (event: LayoutChangeEvent) => {
    const nextWidth = Math.round(event.nativeEvent.layout.width);
    if (nextWidth !== contentWidth) setContentWidth(nextWidth);
  };

  return (
    <View className="flex-1 bg-screen" testID="thread-inspector-overview">
      <AppBar title="" hideBottomBorder />
      <ScreenScrollView
        contentInsetAdjustmentBehavior="automatic"
        nestedScrollEnabled
        className="flex-1"
        contentContainerClassName={cn(
          "grow px-6 pb-8 pt-3",
          resources.hasAny ? "justify-start" : "justify-center",
        )}
      >
        <View
          onLayout={handleLayout}
          className={cn(
            "w-full self-center",
            resources.hasAny ? "max-w-[396px] gap-5" : "max-w-[260px]",
          )}
        >
          {resources.hasAny ? (
            <>
              <WideOverviewResourceSections
                environmentId={props.environmentId}
                resources={resources}
                twoColumn={twoColumn}
                onOpenAllSubagents={() => props.onOpen("agents")}
              />
              {remainingItems.length > 0 ? <View className="h-px bg-border-subtle" /> : null}
            </>
          ) : null}
          {remainingItems.length > 0 ? (
            <View>
              <Text
                className={cn(
                  resources.hasAny
                    ? "mb-1.5 px-0.5 text-xs font-t3-medium text-foreground-muted"
                    : "mb-3 text-center text-sm font-t3-medium text-foreground",
                )}
              >
                {gt`Open a surface`}
              </Text>
              <View className="gap-0.5">
                {remainingItems.map((item) => (
                  <Pressable
                    key={item.key}
                    testID={`thread-inspector-overview-${item.key}`}
                    accessibilityRole="button"
                    accessibilityLabel={[item.label, item.detail].filter(Boolean).join(", ")}
                    onPress={() => props.onOpen(item.key)}
                    className="min-h-10 flex-row items-center gap-2.5 rounded-lg px-2.5 py-2 active:bg-subtle"
                  >
                    <SymbolView
                      name={item.icon}
                      size={16}
                      type="monochrome"
                      tintColorClassName="accent-icon-muted"
                    />
                    <Text className="min-w-0 flex-1 text-sm text-foreground" numberOfLines={1}>
                      {item.label}
                    </Text>
                    {item.detail ? (
                      <Text
                        className={cn(
                          "max-w-[132px] shrink-0 text-xs",
                          item.detailTone === "live"
                            ? "font-t3-medium text-adaptive-emerald-700-300"
                            : "text-foreground-muted",
                        )}
                        numberOfLines={1}
                      >
                        {item.detail}
                      </Text>
                    ) : null}
                  </Pressable>
                ))}
              </View>
            </View>
          ) : null}
        </View>
      </ScreenScrollView>
    </View>
  );
}
