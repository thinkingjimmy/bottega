/**
 * [INPUT]: An artifact ID and an optional held request on the host.
 * [OUTPUT]: Approval for one replay against the live owner of the artifact.
 * [POS]: Shared by device previews and server browser tabs. Never reads the feedback body.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  OpenArtifactId,
  type OpenArtifactResolveChatInput,
  type OpenArtifactResolveChatResult,
} from "@t3tools/contracts/bottega";
import type { MobileAiSharing } from "../privacy/aiSharing";

export function matchesFeedbackTab(
  event: { id?: string; tabId?: string },
  activeTab: string | null,
  visibleArtifact: string | null,
) {
  return event.tabId
    ? event.tabId === activeTab
    : !!visibleArtifact && event.id === visibleArtifact;
}

export function createFeedbackConfirmation(
  aiSharing: Pick<MobileAiSharing, "authorize" | "receipt">,
  checkFeedbackOwner: (request: {
    readonly environmentId: EnvironmentId;
    readonly input: OpenArtifactResolveChatInput;
  }) => Promise<
    Pick<
      OpenArtifactResolveChatResult,
      "threadId" | "projectId" | "feedbackModel" | "pendingFeedbackDelivered" | "feedbackRecipient"
    >
  >,
) {
  return async function confirmFeedback(input: {
    environmentId: EnvironmentId;
    artifactId: string;
    threadId?: ThreadId | null | undefined;
    serverId?: string | undefined;
    onRecipient?: (value: string) => void;
    current: () => boolean;
  }) {
    const active = input.current;
    if (!active()) return false;
    const { environmentId } = input;
    const target = {
      id: OpenArtifactId.make(input.artifactId),
      mode: "feedback" as const,
      ...(input.threadId ? { feedbackThreadId: input.threadId } : {}),
    };
    const owner = await checkFeedbackOwner({
      environmentId,
      input: target,
    });
    if (!owner.feedbackModel || !active()) return false;
    const request = {
      environmentId,
      projectId: owner.projectId,
      modelSelection: owner.feedbackModel,
      purpose: "feedback" as const,
    };
    const permission = await aiSharing.authorize(request);
    const receipt = aiSharing.receipt(request);
    if (!permission?.approvedAi || !receipt || !active()) return false;
    const checked = await checkFeedbackOwner({
      environmentId,
      input: {
        ...target,
        ...permission,
        feedbackThreadId: owner.threadId,
        ...(input.serverId ? { pendingRequestId: input.serverId } : {}),
      },
    });
    if (input.serverId && !checked.pendingFeedbackDelivered) throw new Error("Feedback expired.");
    if (!active() || receipt !== aiSharing.receipt(request)) return false;
    if (!input.serverId) {
      if (!checked.feedbackRecipient) return false;
      input.onRecipient?.(checked.feedbackRecipient);
    }
    return true;
  };
}
