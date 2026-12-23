import {
  type OrchestrationV2AppThread,
  type OrchestrationV2ConversationMessage,
  type OrchestrationV2RunAttempt,
  withMessageSenderNote,
} from "@t3tools/contracts/orchestrationV2";
import type { ProviderAdapterSessionRuntime } from "@t3tools/provider-core/server/ProviderAdapter";
import * as Effect from "effect/Effect";

// bottega: Project carried steers through ComposerSkills so built-in skill bodies and Design presets survive steering restarts.
import * as ComposerSkills from "../skills/ComposerSkills.ts";
import { isSlashCommandMessage } from "./ContextHandoffDelivery.ts";
import { withMessageReferences } from "./NotificationMailbox.ts";
import * as ProjectionStore from "./ProjectionStore.ts";
import { isProviderCommand } from "./runOutput.ts";

export const restartSteerPrompt = Effect.fn("ProviderTurnStartService.restartSteerPrompt")(
  function* (input: {
    readonly attempt: OrchestrationV2RunAttempt;
    readonly attempts: ReadonlyArray<OrchestrationV2RunAttempt>;
    readonly providerMessage: OrchestrationV2ConversationMessage;
    readonly manualResume: boolean;
    readonly session: ProviderAdapterSessionRuntime;
    // bottega: Keep Bottega's projected primary message text (including restored skills) and thread workspace scope for carried steers.
    readonly primaryMessageText?: string;
    readonly thread?:
      | (Pick<OrchestrationV2AppThread, "projectId" | "worktreePath"> & {
          readonly id?: OrchestrationV2AppThread["id"] | undefined;
        })
      | undefined;
  }) {
    const { attempt, providerMessage } = input;
    const store = yield* ProjectionStore.ProjectionStoreV2;
    // Read after the interrupt settles so late receipts from the previous turn are visible.
    const carriedSteers =
      attempt.reason === "steering_restart" &&
      input.session.supportsRestartSteerReceipts?.() === true &&
      !input.manualResume &&
      !isSlashCommandMessage(providerMessage) &&
      !isProviderCommand(providerMessage) &&
      input.attempts.some(
        (previous) =>
          previous.runId === attempt.runId &&
          previous.attemptOrdinal === attempt.attemptOrdinal - 1 &&
          previous.providerInstanceId === attempt.providerInstanceId &&
          previous.providerThreadId === attempt.providerThreadId,
      )
        ? (yield* store.getThreadRecords(providerMessage.threadId, ["turnItems"], {
            turnItemTypes: ["user_message"],
            turnItemStatuses: ["pending"],
            turnItemRunIds: [attempt.runId],
          })).turnItems
            .flatMap((item) =>
              item.type === "user_message" &&
              item.providerThreadId === attempt.providerThreadId &&
              item.messageId !== providerMessage.id &&
              !item.textOmitted &&
              !isSlashCommandMessage({ role: "user", text: item.text }) &&
              (item.inputIntent === "steer" || item.inputIntent === "promoted_queued_to_steer")
                ? [withMessageReferences(item, input.session, false)]
                : [],
            )
            .toSorted((a, b) => a.ordinal - b.ordinal)
        : [];
    const promptMessages = [...carriedSteers, providerMessage];
    // bottega: Project carried steers through ComposerSkills so Design steers receive workspace context on restart.
    const promptParts: string[] = [];
    for (let index = 0; index < promptMessages.length; index += 1) {
      const part = promptMessages[index]!;
      const text =
        part === providerMessage && input.primaryMessageText !== undefined
          ? input.primaryMessageText
          : withMessageSenderNote(part, yield* ComposerSkills.projectMessage(part, input.thread));
      promptParts.push(
        part.createdBy === "user" && promptMessages[index - 1]?.createdBy === "agent"
          ? `User message:\n${text}`
          : text,
      );
    }
    const promptText = promptParts.join("\n\n");
    const promptAttachments = promptMessages.flatMap((part) => part.attachments);
    return {
      promptText,
      promptAttachments,
      carriedSteerMessageIds: carriedSteers.map((steer) => steer.messageId),
    };
  },
);
