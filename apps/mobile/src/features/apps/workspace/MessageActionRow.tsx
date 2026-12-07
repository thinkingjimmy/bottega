/**
 * [INPUT]: Mobile platform, Android dynamic control metrics, and message footer action children.
 * [OUTPUT]: Platform-aware message action sizing, flush-edge wrappers, and footer row containers.
 * [POS]: Isolates Bottega's iOS/Android message-action presentation from inherited ThreadFeed.tsx.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ReactNode } from "react";
import { Platform, View, type ViewStyle } from "react-native";

import { cn } from "../../../lib/cn";

export interface MessageActionMetrics {
  readonly button: number;
  readonly icon: number;
  /** Horizontal inset inside each square button around its centered glyph, used to flush-align edge icons. */
  readonly edgeInset: number;
}

const IOS_MESSAGE_ACTION_METRICS: MessageActionMetrics = {
  button: 34,
  icon: 16,
  edgeInset: (34 - 16) / 2,
};

const ANDROID_USER_COPY_METRICS: MessageActionMetrics = {
  button: 28,
  icon: 13,
  edgeInset: 0,
};

export function resolveMessageActionMetrics(android: {
  readonly button: number;
  readonly icon: number;
}): MessageActionMetrics {
  if (Platform.OS === "android") {
    return { button: android.button, icon: android.icon, edgeInset: 0 };
  }
  return IOS_MESSAGE_ACTION_METRICS;
}

export function resolveUserMessageCopyMetrics(size?: MessageActionMetrics): MessageActionMetrics {
  if (size !== undefined && Platform.OS !== "android") return size;
  return Platform.OS === "android" ? ANDROID_USER_COPY_METRICS : IOS_MESSAGE_ACTION_METRICS;
}

export function resolvePendingEditMetrics(replyActionSize: MessageActionMetrics): {
  readonly button: number;
  readonly icon: number;
} {
  return Platform.OS === "android"
    ? { button: 28, icon: 14 }
    : { button: replyActionSize.button, icon: replyActionSize.icon };
}

export function messageActionButtonStyle(
  buttonSize: number,
  options?: { readonly androidPaddingEnd?: number },
): ViewStyle {
  return Platform.OS === "android" && options?.androidPaddingEnd !== undefined
    ? { width: buttonSize, height: buttonSize, paddingEnd: options.androidPaddingEnd }
    : { width: buttonSize, height: buttonSize };
}

export function MessageActionFlushWrap(props: {
  readonly edge: "start" | "end";
  readonly edgeInset: number;
  readonly className?: string;
  readonly children: ReactNode;
}) {
  const offsetStyle =
    props.edgeInset > 0
      ? props.edge === "start"
        ? { marginStart: -props.edgeInset }
        : { marginEnd: -props.edgeInset }
      : undefined;
  if (!props.className && !offsetStyle) return props.children;
  return (
    <View className={props.className} style={offsetStyle}>
      {props.children}
    </View>
  );
}

export function UserMessageFooterRow(props: {
  readonly flushTrailing: boolean;
  readonly automation?: boolean;
  readonly children: ReactNode;
}) {
  const flushIos = props.flushTrailing && Platform.OS !== "android";
  return (
    <View
      className={cn(
        "mt-1 flex-row items-center justify-end",
        props.automation
          ? flushIos
            ? "gap-1"
            : "gap-2 pr-0.5"
          : flushIos
            ? "gap-0.5"
            : "gap-1 pr-0.5",
      )}
    >
      {props.children}
    </View>
  );
}
