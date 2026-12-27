/**
 * [INPUT]: Device-local row preferences and live thread metadata from the home and sidebar lists.
 * [OUTPUT]: Route C zero-leading-icon native lines in template order, folding missing details and preserving thread actions.
 * [POS]: Shared presentation of mobile thread rows in folders and the inbox.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import {
  readSidebarRows,
  resolveTemplateLines,
} from "@t3tools/client-runtime/bottega/sidebar-templates";
import {
  type SidebarRowToken,
  type SidebarRowVisibleLine,
} from "@t3tools/client-runtime/thread-row-layout";
import type { EnvironmentMachineKind } from "@t3tools/contracts/environment";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { Fragment, type ReactNode } from "react";
import { View } from "react-native";

import { EnvironmentMachineSymbol } from "../../../components/EnvironmentMachineSymbol";
import { SymbolView, type AppSymbolName } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import { cn } from "../../../lib/cn";
import { useThreadDevicePreviewCount } from "../../../state/device";
import { mobilePreferencesAtom } from "../../../state/preferences";
import { environmentServerConfigsAtom } from "../../../state/server";
import { hasMobileSidebarTemplate, mobileSidebarInput } from "../settings/sidebarPreferences";
import {
  isMultiLineSidebarLayout,
  relocateRouteCSidebarLines,
  resolveRouteCUnfolderedLayout,
} from "./mobileThreadListLayout.logic";

export const mobileSidebarRowsAtom = Atom.make((get) => {
  const result = get(mobilePreferencesAtom);
  const preferences = AsyncResult.isSuccess(result) ? result.value : {};
  const input = mobileSidebarInput(preferences);
  const layout = readSidebarRows(input);
  const unfolderedLayout = resolveRouteCUnfolderedLayout(layout, input);
  return {
    layout,
    unfolderedLayout,
    folders: input.folders,
    hasExplicitTemplate: hasMobileSidebarTemplate(preferences),
    multiLine: isMultiLineSidebarLayout(layout),
  };
});

const lines: readonly SidebarRowVisibleLine[] = ["top", "middle", "bottom"];

export function SidebarThreadLines(props: {
  readonly thread: EnvironmentThreadShell;
  readonly inFolder: boolean;
  readonly pane?: "screen" | "sidebar" | undefined;
  readonly renderTitle: (wrap: boolean, stretch: boolean) => ReactNode;
  readonly projectIcon: ReactNode;
  readonly compactProjectIcon?: ReactNode;
  readonly projectName: string | undefined;
  readonly singleEnvironment?: boolean | undefined;
  readonly hasEnvironmentAlert?: boolean | undefined;
  readonly renderStatus: (showTime: boolean) => ReactNode;
  readonly provider: ReactNode;
  readonly pullRequest: ReactNode;
  readonly environment: string | null;
  readonly machine: EnvironmentMachineKind | undefined;
  readonly warning: ReactNode;
  readonly textClass: string;
  readonly tint: string;
}) {
  const {
    layout: activeLayout,
    unfolderedLayout,
    hasExplicitTemplate,
  } = useAtomValue(mobileSidebarRowsAtom);
  const { thread } = props;
  const sidebarPane = props.pane === "sidebar";
  const metaTextClass = sidebarPane ? "text-2xs" : "text-xs";
  const metaIconSize = sidebarPane ? 11.5 : 12.5;
  const rawLayout = props.inFolder ? activeLayout : unfolderedLayout;
  const plan = relocateRouteCSidebarLines(rawLayout, props.inFolder, hasExplicitTemplate);
  const layout = plan.layout;

  const deviceSupport = useAtomValue(
    environmentServerConfigsAtom,
    (configs) => configs.get(thread.environmentId)?.settings.enableDeviceSupport === true,
  );
  const devices = useThreadDevicePreviewCount({
    environmentId: thread.environmentId,
    threadId: thread.id,
    enabled: deviceSupport && !layout.hidden.some((t) => t.id === "devices"),
  });
  const hiddenTime = layout.hidden.some((t) => t.id === "time");
  const status = props.renderStatus(!hiddenTime);
  const titleLine = plan.titleLine;
  const branch = thread.branch ?? thread.worktreePath?.split("/").at(-1);
  const inlineProjectIcon = props.compactProjectIcon ?? props.projectIcon;

  const text = (value: string) => (
    <Text className={cn("min-w-0 shrink", metaTextClass, props.textClass)} numberOfLines={1}>
      {value}
    </Text>
  );
  const icon = (name: AppSymbolName) => (
    <SymbolView name={name} size={metaIconSize} tintColorClassName={props.tint} />
  );
  const badge = (name: AppSymbolName, count: number) =>
    count > 0 ? (
      <View className="flex-row items-center gap-0.5">
        {icon(name)}
        {text(String(count))}
      </View>
    ) : null;

  const skipDefaultSingleEnv =
    plan.preferProjectOverSingleEnvironment &&
    props.projectName != null &&
    props.singleEnvironment === true &&
    props.hasEnvironmentAlert !== true;

  const field = (token: SidebarRowToken): ReactNode => {
    switch (token.id) {
      case "title":
        return props.renderTitle(
          token.form === "wrap",
          !layout[titleLine].some((t) => t.id === "spacer"),
        );
      case "time":
        return status;
      case "projectIcon":
        return inlineProjectIcon;
      case "projectName":
        return props.projectName ? text(props.projectName) : null;
      case "environment":
        if (skipDefaultSingleEnv) return null;
        return props.environment ? (
          <View className="min-w-0 shrink flex-row items-center gap-1">
            {props.machine ? (
              <EnvironmentMachineSymbol
                kind={props.machine}
                size={metaIconSize}
                tintColorClassName={props.tint}
              />
            ) : (
              icon("laptopcomputer")
            )}
            {token.form === "wide" ? text(props.environment) : null}
          </View>
        ) : null;
      case "branch":
        return branch ? (
          <View className="min-w-0 shrink flex-row items-center gap-1">
            {icon("arrow.triangle.branch")}
            {token.form === "wide" ? text(branch) : null}
          </View>
        ) : null;
      case "agents":
        return props.provider;
      case "pullRequest":
        return props.pullRequest;
      case "issues":
        return badge("circle.dashed", thread.issues?.length ?? 0);
      case "devices":
        return badge("iphone", devices);
      case "subagents":
        return badge("person.2", thread.runningSubagentCount ?? 0);
      case "spacer":
        return <View className="flex-1" />;
      case "terminals":
        return null;
    }
  };

  const nodes = new Map(
    lines.flatMap((line) => layout[line].map((token) => [token.key, field(token)] as const)),
  );
  const inlineProjectChip =
    plan.inlineProjectLine !== null &&
    (inlineProjectIcon || (plan.injectProjectName && props.projectName)) ? (
      <View className="min-w-0 shrink flex-row items-center gap-1.5">
        {inlineProjectIcon}
        {plan.injectProjectName && props.projectName ? text(props.projectName) : null}
      </View>
    ) : null;

  const resolved = resolveTemplateLines({
    lines: layout,
    titleLine,
    keepLines: layout.keepLines,
    hasContent: (token) => nodes.get(token.key) != null,
  });
  const firstLine = lines.find(
    (line) =>
      resolved[line] !== null || (line === plan.inlineProjectLine && inlineProjectChip != null),
  );

  return (
    <View className={sidebarPane ? "gap-0.5" : "gap-1"}>
      {lines.map((line) => {
        const showRelocatedProject = line === plan.inlineProjectLine && inlineProjectChip !== null;
        const tokens = resolved[line] ?? (showRelocatedProject ? layout[line] : null);
        if (!tokens) return null;
        const hasTitle = titleLine === line;
        const showStatus = hiddenTime && status != null && line === firstLine;
        return (
          <View
            key={line}
            className={cn(
              sidebarPane ? "min-h-4" : "min-h-[18px]",
              "flex-row items-center gap-1.5",
            )}
          >
            {showRelocatedProject ? inlineProjectChip : null}
            {tokens.map((token) => {
              const node = nodes.get(token.key);
              if (!node) return null;
              if (token.id === "time" && !hasTitle && !tokens.some((t) => t.id === "spacer"))
                return (
                  <View key={token.key} className="ml-auto">
                    {node}
                  </View>
                );
              return <Fragment key={token.key}>{node}</Fragment>;
            })}
            {showStatus ? <View className="ml-auto">{status}</View> : null}
          </View>
        );
      })}
      {props.warning}
    </View>
  );
}
