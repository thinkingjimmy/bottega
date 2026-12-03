/**
 * [INPUT]: A subagent's avatar, display state, and elapsed time.
 * [OUTPUT]: The compact Android subagent row shown in a message disclosure.
 * [POS]: Matches the desktop work log's avatar, title, and single-line result layout.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ReactNode } from "react";
import { View } from "react-native";
import { subagentCardDetail } from "@t3tools/client-runtime/state/subagent-display";

import { SymbolView } from "../../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../../components/ui/AppText";
import { SubagentStatusDot } from "../../../threads/SubagentStatusDot";
import type { SubagentRowPresentation } from "../../../threads/threadAgentsPresentation";

export function AndroidSubagentMessageRow(props: {
  readonly avatar: ReactNode;
  readonly elapsed: ReactNode;
  readonly presentation: SubagentRowPresentation;
}) {
  const { presentation } = props;
  const detail = subagentCardDetail(presentation.detail);
  return (
    <View className="min-h-10 flex-row items-center gap-2.5">
      <View className="relative shrink-0">
        {props.avatar}
        <View className="absolute -bottom-0.5 -end-0.5 rounded-full bg-screen p-0.5">
          <SubagentStatusDot tone={presentation.tone} placement="sheet" />
        </View>
      </View>
      <View className="min-w-0 flex-1">
        <Text numberOfLines={1} className="text-sm font-t3-medium text-foreground">
          {presentation.title}
        </Text>
        {detail ? (
          <Text numberOfLines={1} className="text-xs text-foreground-muted">
            {detail}
          </Text>
        ) : null}
      </View>
      {props.elapsed}
      {presentation.canOpenThread ? (
        <SymbolView name="chevron.right" size={12} tintColorClassName="accent-icon-subtle" />
      ) : null}
    </View>
  );
}
