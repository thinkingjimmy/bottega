import { useAtomValue } from "@effect/atom-react";
import {
  resolveOverviewSubagentStopTarget,
  type OverviewSubagentStopTarget,
} from "@t3tools/client-runtime/state/thread-subagents";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type {
  OrchestrationV2Subagent,
  OrchestrationV2ThreadShell,
} from "@t3tools/contracts/orchestrationV2";
import { useGT, useMessages } from "gt-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";

import * as Dialog from "../../components/ui/Dialog";
import { SymbolView } from "../../components/ui/AppSymbol";
import { IconButton } from "../../components/ui/IconButton";
import { cn } from "../../lib/cn";
import { orchestrationEnvironment } from "../../state/orchestration";
import { useEnvironmentScope } from "../../state/session";
import { threadEnvironment } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import { resolveSubagentRowPresentation } from "./threadAgentsPresentation";

export function SubagentStopButton(props: {
  readonly environmentId: EnvironmentId;
  readonly subagent: OrchestrationV2Subagent | null;
  readonly childThreadId?: ThreadId | null;
  readonly childShell?: OrchestrationV2ThreadShell | null;
  readonly active?: boolean;
  readonly stopTarget?: OverviewSubagentStopTarget | null;
  readonly label?: string;
  readonly className?: string;
  // bottega: Compact outlined circle matches Bottega's PC-aligned borderless agent rows.
  readonly compact?: boolean;
}) {
  const gt = useGT();
  const messages = useMessages();
  const target =
    props.stopTarget !== undefined
      ? props.stopTarget
      : resolveOverviewSubagentStopTarget({
          subagent: props.subagent,
          childThreadId: props.childThreadId ?? props.subagent?.childThreadId ?? null,
          childShell: props.childShell ?? null,
          active: props.active ?? false,
        });
  const canStopWorkflow = useAtomValue(
    orchestrationEnvironment.stopWorkflow.permissionAtom(props.environmentId),
  );
  const canInterrupt = useEnvironmentScope(props.environmentId, AuthOrchestrationOperateScope);
  const stopWorkflow = useAtomCommand(orchestrationEnvironment.stopWorkflow);
  const interruptTurn = useAtomCommand(threadEnvironment.interruptTurn);
  const [phase, setPhase] = useState<"idle" | "confirming" | "stopping">("idle");

  const workflow = target?.kind === "workflow";
  if (target === null || !(workflow ? canStopWorkflow : canInterrupt)) return null;

  const busy = phase !== "idle";
  const stopping = phase === "stopping";
  const label =
    props.label ??
    props.subagent?.workflow?.name ??
    (props.subagent !== null
      ? resolveSubagentRowPresentation(props.subagent, false, messages).title
      : props.childShell?.title?.trim() || gt`Subagent`);
  const stop = async () => {
    setPhase("stopping");
    const result = await (
      target.kind === "workflow"
        ? stopWorkflow({ environmentId: props.environmentId, input: target.input })
        : interruptTurn({ environmentId: props.environmentId, input: target.input })
    ).finally(() => setPhase("idle"));
    if (result._tag === "Failure") {
      Dialog.alert(workflow ? gt`Could not stop workflow` : gt`Could not stop agent`);
    }
  };

  const accessibilityLabel = workflow
    ? stopping
      ? gt`Stopping workflow ${{ label }}`
      : gt`Stop workflow ${{ label }}`
    : stopping
      ? gt`Stopping agent ${{ label }}`
      : gt`Stop agent ${{ label }}`;
  const confirmStop = () => {
    if (busy) return;
    setPhase("confirming");
    Dialog.confirm({
      title: workflow ? gt`Stop workflow?` : gt`Stop agent?`,
      message: workflow ? gt`Every running agent in ${{ label }} stops.` : gt`Stop ${{ label }}?`,
      confirmText: gt({ context: "verb, confirm button" })`Stop`,
      destructive: true,
      onCancel: () => setPhase("idle"),
      onConfirm: () => void stop(),
    });
  };

  if (props.compact) {
    return (
      <View className={props.className}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={accessibilityLabel}
          accessibilityState={{ disabled: busy }}
          disabled={busy}
          hitSlop={8}
          onPress={confirmStop}
          className={cn(
            "h-7 w-7 items-center justify-center rounded-full border border-border active:bg-subtle",
            busy && "opacity-45",
          )}
        >
          <SymbolView
            name="stop.fill"
            size={9}
            tintColorClassName={busy ? "accent-icon-subtle" : "accent-icon-muted"}
          />
        </Pressable>
      </View>
    );
  }

  return (
    <View className={props.className}>
      <IconButton
        icon="stop.fill"
        variant="danger"
        accessibilityLabel={accessibilityLabel}
        disabled={busy}
        onPress={confirmStop}
      />
    </View>
  );
}
