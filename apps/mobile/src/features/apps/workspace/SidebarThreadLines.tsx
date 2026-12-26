/**
 * [INPUT]: Device-local row preferences and live thread metadata from the home and sidebar lists.
 * [OUTPUT]: Native lines in template order, folding missing details and preserving thread actions.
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
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { Fragment, type ReactNode } from "react";
import { View } from "react-native";
import { EnvironmentMachineSymbol } from "../../../components/EnvironmentMachineSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import { SymbolView, type AppSymbolName } from "../../../components/ui/AppSymbol";
import { cn } from "../../../lib/cn";
import { useThreadDevicePreviewCount } from "../../../state/device";
import { mobilePreferencesAtom } from "../../../state/preferences";
import { environmentServerConfigsAtom } from "../../../state/server";
import { mobileSidebarInput } from "../settings/sidebarPreferences";
import type { EnvironmentMachineKind } from "@t3tools/contracts/environment";

const rowsAtom = Atom.make((get) => {
  const result = get(mobilePreferencesAtom);
  const input = mobileSidebarInput(AsyncResult.isSuccess(result) ? result.value : {});
  return { layout: readSidebarRows(input), folders: input.folders };
});
const lines: readonly SidebarRowVisibleLine[] = ["top", "middle", "bottom"];

export function SidebarThreadLines(props: {
  readonly thread: EnvironmentThreadShell;
  readonly inFolder: boolean;
  readonly renderTitle: (wrap: boolean, stretch: boolean) => ReactNode;
  readonly projectIcon: ReactNode;
  readonly projectName: string | undefined;
  readonly renderStatus: (showTime: boolean) => ReactNode;
  readonly provider: ReactNode;
  readonly pullRequest: ReactNode;
  readonly environment: string | null;
  readonly machine: EnvironmentMachineKind | undefined;
  readonly warning: ReactNode;
  readonly textClass: string;
  readonly tint: string;
}) {
  const { layout, folders } = useAtomValue(rowsAtom);
  const { thread } = props;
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
  const titleLine = lines.find((line) => layout[line].some((t) => t.id === "title")) ?? "top";
  const branch = thread.branch ?? thread.worktreePath?.split("/").at(-1);
  const text = (value: string) => (
    <Text className={cn("min-w-0 shrink text-xs", props.textClass)} numberOfLines={1}>
      {value}
    </Text>
  );
  const icon = (name: AppSymbolName) => (
    <SymbolView name={name} size={13} tintColorClassName={props.tint} />
  );
  const badge = (name: AppSymbolName, count: number) =>
    count > 0 ? (
      <View className="flex-row items-center gap-0.5">
        {icon(name)}
        {text(String(count))}
      </View>
    ) : null;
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
        return props.projectIcon;
      case "projectName":
        return props.projectName ? text(props.projectName) : null;
      case "environment":
        return props.environment ? (
          <View className="min-w-0 shrink flex-row items-center gap-1">
            {props.machine ? (
              <EnvironmentMachineSymbol
                kind={props.machine}
                size={13}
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
  const resolved = resolveTemplateLines({
    lines: layout,
    titleLine,
    keepLines: layout.keepLines,
    hasContent: (token) => nodes.get(token.key) != null,
  });
  const firstLine = lines.find((line) => resolved[line] !== null);
  return (
    <View className="gap-1">
      {lines.map((line) => {
        const tokens = resolved[line];
        if (!tokens) return null;
        const hasTitle = titleLine === line;
        const showProject = folders && !props.inFolder && hasTitle;
        const showStatus = hiddenTime && status != null && line === firstLine;
        if (!tokens.length && !showProject && !showStatus) return null;
        return (
          <View key={line} className="min-h-4 flex-row items-center gap-1.5">
            {showProject ? props.projectIcon : null}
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
