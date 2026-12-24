/**
 * [INPUT]: A provider's MCP sign-in state, environment server settings, work-log callbacks, and the shared native notice.
 * [OUTPUT]: The sign-in notice with sign-in, turned-off recovery, disclosure, and copy controls.
 * [POS]: Renders MCP sign-in notices in the native thread feed.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { writeAgentMcpServerOff } from "@t3tools/client-runtime/state/server";
import { presentWorkLogNotice } from "@t3tools/client-runtime/work-log/notice";
import { AuthSettingsWriteScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";
import { isAgentMcpServerOff } from "@t3tools/shared/agentTools";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import * as DateTime from "effect/DateTime";
import * as Haptics from "expo-haptics";
import { T, useGT, useMessages } from "gt-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { AppText as Text } from "../../../components/ui/AppText";
import { serverEnvironment } from "../../../state/server";
import { useEnvironmentScope } from "../../../state/session";
import { threadEnvironment } from "../../../state/threads";
import { useAtomCommand } from "../../../state/use-atom-command";
import { McpSignInSheet } from "../McpSignInSheet";
import { ThreadNotice } from "../notices/ThreadNotice";

export function McpSignInNotice({
  item,
  server,
  environmentId,
  expanded,
  copied,
  onToggle,
  onCopy,
}: {
  item: Extract<OrchestrationV2TurnItem, { type: "system_notice" }>;
  server: string;
  environmentId: EnvironmentId;
  expanded: boolean;
  copied: boolean;
  onToggle: () => void;
  onCopy: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const [signInOpen, setSignInOpen] = useState(false);
  const [turningOn, setTurningOn] = useState(false);
  const allowed = useAtomValue(threadEnvironment.mcpSignInStart.permissionAtom(environmentId));
  const canWriteSettings = useEnvironmentScope(environmentId, AuthSettingsWriteScope);
  const settings = useAtomValue(serverEnvironment.settingsValueAtom(environmentId));
  const updateSettings = useAtomCommand(serverEnvironment.updateSettings, {
    label: "re-enable agent MCP server",
  });
  const signedIn = useAtomValue(
    threadEnvironment.mcpSignedInAtom(environmentId, {
      threadId: item.threadId,
      server,
      noticeAt: DateTime.toEpochMillis(item.updatedAt),
    }),
  );
  const turnedOff =
    !isHidden("mcp-sign-in-disable-server") &&
    settings !== null &&
    isAgentMcpServerOff(settings, server);
  if (signInOpen && (signedIn || turnedOff)) {
    setSignInOpen(false);
  }
  const target =
    allowed && item.providerThreadId !== null
      ? { threadId: item.threadId, providerThreadId: item.providerThreadId, server }
      : null;
  return (
    <>
      <ThreadNotice
        notice={presentWorkLogNotice(item, m, { signedIn })}
        expanded={expanded}
        copied={copied}
        onToggle={onToggle}
        onCopy={onCopy}
        showCopyButton
        action={
          signedIn ? null : turnedOff ? (
            <View className="shrink-0 flex-row items-center gap-2">
              <Text className="shrink-0 font-t3-medium text-xs text-foreground-muted">
                {gt`Turned off`}
              </Text>
              {canWriteSettings && settings !== null ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={gt`Turn ${{ server }} back on for agents in Bottega`}
                  accessibilityState={{ disabled: turningOn }}
                  disabled={turningOn}
                  onPress={() => {
                    if (turningOn) return;
                    void Haptics.selectionAsync();
                    setTurningOn(true);
                    void writeAgentMcpServerOff(
                      environmentId,
                      settings.disabledAgentMcpServers,
                      { server, off: false },
                      (disabledAgentMcpServers) =>
                        updateSettings({
                          environmentId,
                          input: { patch: { disabledAgentMcpServers } },
                        }),
                    ).finally(() => {
                      setTurningOn(false);
                    });
                  }}
                  className="min-h-11 min-w-11 shrink-0 items-center justify-center px-0.5 active:opacity-70"
                >
                  <Text className="rounded-md border border-border bg-background px-2.5 py-1 font-t3-medium text-xs text-foreground">
                    <T context="lets agents load an MCP server again">Turn on</T>
                  </Text>
                </Pressable>
              ) : null}
            </View>
          ) : target !== null ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={gt`Sign in to ${{ server }}`}
              onPress={() => {
                void Haptics.selectionAsync();
                setSignInOpen(true);
              }}
              className="min-h-11 min-w-11 shrink-0 items-center justify-center px-0.5 active:opacity-70"
            >
              <Text className="rounded-md border border-border bg-background px-2.5 py-1 font-t3-medium text-xs text-foreground">
                <T>Sign in</T>
              </Text>
            </Pressable>
          ) : null
        }
      />
      {signInOpen && target !== null && !signedIn && !turnedOff ? (
        <McpSignInSheet
          environmentId={environmentId}
          target={target}
          onClose={() => setSignInOpen(false)}
        />
      ) : null}
    </>
  );
}
