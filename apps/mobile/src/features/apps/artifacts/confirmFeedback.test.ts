/**
 * [INPUT]: Simulated live owner resolution, a device permission decision and held requests.
 * [OUTPUT]: Regression checks for cancel, revocation and single replay.
 * [POS]: Checks the shared device preview and server browser authorization path.
 * [PROTOCOL]: Update this header when making changes.
 */
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { OpenArtifactResolveChatInput } from "@t3tools/contracts/bottega";
import { expect, it } from "vite-plus/test";
import { createFeedbackConfirmation, matchesFeedbackTab } from "./confirmFeedback";

const request = {
  environmentId: EnvironmentId.make("host"),
  artifactId: "art_abcde12345",
  current: () => true,
};
const owner = {
  threadId: ThreadId.make("owner"),
  projectId: ProjectId.make("project"),
  feedbackModel: { instanceId: ProviderInstanceId.make("service"), model: "model" },
};
const approvedAi = { service: "service", helpers: [] };
function scenario(choice: "allow" | "deny" | "revoke" | "expire") {
  const checks: OpenArtifactResolveChatInput[] = [];
  const confirm = createFeedbackConfirmation(
    {
      async authorize(input) {
        expect(input).toMatchObject({ purpose: "feedback", modelSelection: owner.feedbackModel });
        return choice === "deny" ? null : { approvedAi };
      },
      receipt: () => (choice === "revoke" && checks.length > 1 ? undefined : "receipt"),
    },
    async ({ input }) => {
      checks.push(input);
      return {
        ...owner,
        ...(input.approvedAi && { feedbackRecipient: "a".repeat(64) }),
        pendingFeedbackDelivered: !!input.pendingRequestId && choice !== "expire",
      };
    },
  );
  return { confirm, checks };
}

it("never replays a declined comment or passes its ID in the preflight", async () => {
  const { confirm, checks } = scenario("deny");
  expect(await confirm({ ...request, serverId: "pending" })).toBe(false);
  expect(checks).toEqual([{ id: request.artifactId, mode: "feedback" }]);
});

it("releases one request to the verified owner after reopening", async () => {
  const { confirm, checks } = scenario("allow");
  expect(await confirm({ ...request, serverId: "pending", threadId: owner.threadId })).toBe(true);
  expect(checks).toHaveLength(2);
  expect(checks[1]).toMatchObject({
    feedbackThreadId: owner.threadId,
    approvedAi,
    pendingRequestId: "pending",
  });
});

it("discards local feedback if permission changes during the second check", async () => {
  const ids: string[] = [];
  const local = { ...request, onRecipient: (id: string) => ids.push(id) };
  expect(await scenario("revoke").confirm(local)).toBe(false);
  expect(await scenario("allow").confirm(local)).toBe(true);
  expect(ids).toEqual(["a".repeat(64)]);
});

it("never asks while a preview is inactive", async () => {
  const { confirm, checks } = scenario("allow");
  expect(await confirm({ ...request, current: () => false })).toBe(false);
  expect(checks).toEqual([]);
});

it("does not retry an expired request against a different thread", async () => {
  const { confirm, checks } = scenario("expire");
  await expect(confirm({ ...request, serverId: "expired" })).rejects.toThrow("Feedback expired.");
  expect(checks).toHaveLength(2);
});

it("drops pending feedback after leaving the active browser tab", () => {
  const event = { id: "art_a", tabId: "docs" };
  expect(matchesFeedbackTab(event, "docs", null)).toBe(true);
  expect(matchesFeedbackTab(event, "chat", "art_a")).toBe(false);
  expect(matchesFeedbackTab({ id: "art_a" }, "docs", "art_b")).toBe(false);
  expect(matchesFeedbackTab({ id: "art_a" }, "docs", "art_a")).toBe(true);
});
