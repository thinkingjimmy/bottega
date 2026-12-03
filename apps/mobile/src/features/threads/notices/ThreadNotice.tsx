/**
 * [INPUT]: A localized notice and the feed's disclosure, copy, and action callbacks.
 * [OUTPUT]: ThreadNotice with a status label, one-line expandable summary, and full-width details.
 * [POS]: The native layout shared by timeline notices and MCP sign-in.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { WorkLogNotice } from "@t3tools/client-runtime/work-log/notice";
import * as Haptics from "expo-haptics";
import { T, useGT } from "gt-react-native";
import type { ReactNode } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import { cn } from "../../../lib/cn";

const STATUS_TONE = {
  neutral: "bg-subtle-strong text-foreground-muted",
  warning: "bg-warning-foreground/10 text-warning-foreground",
  error: "bg-danger-foreground/10 text-danger-foreground",
  success: "bg-adaptive-emerald-600-400/10 text-adaptive-emerald-600-400",
} as const satisfies Record<WorkLogNotice["tone"], string>;

export function ThreadNotice({
  notice,
  expanded,
  copied,
  onToggle,
  onCopy,
  action,
  timestamp,
  showCopyButton = false,
}: {
  notice: WorkLogNotice;
  expanded: boolean;
  copied: boolean;
  onToggle: () => void;
  onCopy: () => void;
  action?: ReactNode;
  timestamp?: ReactNode;
  showCopyButton?: boolean;
}) {
  const gt = useGT();
  const canExpand = notice.detail !== null;
  return (
    <View className="min-w-0">
      <View className="min-w-0 flex-row items-center justify-between gap-2">
        <Pressable
          accessibilityRole={canExpand ? "button" : undefined}
          accessibilityLabel={notice.accessibleLabel ?? `${notice.status} ${notice.summary}`}
          accessibilityHint={gt("Long press to copy.")}
          accessibilityState={canExpand ? { expanded } : undefined}
          onPress={
            canExpand
              ? () => {
                  void Haptics.selectionAsync();
                  onToggle();
                }
              : undefined
          }
          onLongPress={onCopy}
          className="min-h-11 min-w-0 flex-1 justify-center"
        >
          {({ pressed }) => (
            <View
              className={cn(
                "min-h-7 min-w-0 flex-row items-center gap-2 rounded-md px-1.5",
                pressed && "bg-subtle-strong",
              )}
            >
              <Text
                className={cn(
                  "shrink-0 rounded-md px-1.5 py-0.5 font-t3-medium text-xs",
                  STATUS_TONE[notice.tone],
                )}
              >
                {notice.status}
              </Text>
              <Text
                className="min-w-0 shrink text-sm text-foreground"
                numberOfLines={canExpand ? 1 : undefined}
              >
                {notice.summary}
              </Text>
              {canExpand ? (
                <SymbolView
                  name={expanded ? "chevron.down" : "chevron.right"}
                  size={11}
                  tintColorClassName="accent-foreground-muted"
                  type="monochrome"
                />
              ) : null}
              {copied && !(expanded && showCopyButton) ? (
                <Text className="shrink-0 font-t3-medium text-xs text-adaptive-emerald-600-400">
                  <T>Copied</T>
                </Text>
              ) : null}
            </View>
          )}
        </Pressable>
        {action}
        {timestamp}
      </View>
      {expanded && notice.detail !== null ? (
        <View className="mb-2 mt-0.5 gap-1.5 rounded-lg border border-border bg-subtle px-3 py-2.5">
          {notice.help ? (
            <Text className="text-xs leading-relaxed text-foreground">{notice.help}</Text>
          ) : null}
          <View className="flex-row items-center justify-between gap-2">
            <Text className="shrink text-xs text-foreground-muted">{notice.detailLabel}</Text>
            {showCopyButton ? (
              <Pressable
                accessibilityRole="button"
                onPress={onCopy}
                className="min-h-11 min-w-11 shrink-0 items-center justify-center"
              >
                {({ pressed }) => (
                  <View
                    className={cn(
                      "min-h-[26px] flex-row items-center gap-1.5 rounded-md px-1.5",
                      pressed && "bg-subtle-strong",
                    )}
                  >
                    <SymbolView
                      name={copied ? "checkmark" : { ios: "doc.on.doc", android: "content_copy" }}
                      size={13}
                      tintColorClassName="accent-foreground-muted"
                      type="monochrome"
                    />
                    <Text
                      accessibilityLiveRegion="polite"
                      className="text-xs text-foreground-muted"
                    >
                      {copied ? <T>Copied</T> : <T>Copy</T>}
                    </Text>
                  </View>
                )}
              </Pressable>
            ) : null}
          </View>
          <ScrollView nestedScrollEnabled directionalLockEnabled className="max-h-40">
            <Text selectable className="font-mono text-xs leading-relaxed text-foreground">
              {notice.detail}
            </Text>
          </ScrollView>
        </View>
      ) : null}
    </View>
  );
}
