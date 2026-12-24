/**
 * [INPUT]: Real `ChatInlineActionCardView`, `ChatInlineActionGroup`, `ActionComposerDialogContent`, and `ChatMarkdown` rendered in Chromium.
 * [OUTPUT]: Browser tests verifying A2 split vs single button by `requiresPreview`, unregistered/cross-thread silent plain-text degradation, streaming partial URI masking & `70px` card reservation, `data-markdown-copy` & `data-bottega-non-citation="true"` citation exclusion, done receipt state, and H1 P0 footer boundaries.
 * [POS]: Chromium browser regression suite for Web/Desktop In-Place Action Cards.
 * [PROTOCOL]: Update this header when making changes.
 */

import "~/index.css";
import { EnvironmentId, IsoDateTime, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { BottegaActionView } from "@t3tools/contracts/bottega";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { SharedTooltipProvider } from "~/components/ui/shared-tooltip";
import ChatMarkdown from "~/components/ChatMarkdown";
import { findAssistantCitationText } from "~/lib/assistantTextSelection";
import { render } from "../../../test/render";
import { ActionComposerDialogContent } from "./ActionComposerDialog";
import { ChatInlineActionCardView } from "./ChatInlineActionCard";
import { syncThreadActionsScope } from "./actionsStore";

const ENV_ID = EnvironmentId.make("env-browser");
const PROJ_ID = ProjectId.make("proj-payments");
const THREAD_SRC = ThreadId.make("thread-src");
const THREAD_TGT = ThreadId.make("thread-tgt");
const NOW = IsoDateTime.make("2026-12-24T09:00:00.000Z");

function makeAction(overrides: Partial<BottegaActionView> = {}): BottegaActionView {
  return {
    actionId: "act_browser_01",
    sourceThreadId: THREAD_SRC,
    sourceRunId: "run-1",
    sourceProjectId: PROJ_ID,
    artifactId: null,
    declaredKey: "k1",
    kind: "send_to_thread",
    label: "Forward checkout latency alert",
    payload: {
      kind: "send_to_thread",
      threadId: THREAD_TGT,
      message: "Check p99 latency on checkout-api",
    },
    payloadDigest: "digest-1",
    declaredSideFx: "workspace",
    expiresAt: null,
    status: "idle",
    result: null,
    errorMessage: null,
    executedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    resolvedTarget: {
      projectId: PROJ_ID,
      projectName: "payments-api",
      threadId: THREAD_TGT,
      threadTitle: "Prod On-Call",
      artifactId: null,
      artifactTitle: null,
      tableName: null,
      workspaceBranch: "main",
      isGitRepo: true,
    },
    targetRuntimeMode: "auto-accept-edits",
    targetModelSelection: {
      instanceId: ProviderInstanceId.make("codex"),
      model: "gpt-5.4",
      options: [{ id: "reasoningEffort", value: "high" }],
    },
    targetContextUsage: { usedTokens: 38_000, maxTokens: 100_000, percent: 38 },
    staleness: { kind: "none" },
    requiresPreview: false,
    ...overrides,
  };
}

describe("ChatInlineActionCardView & ActionComposerDialogContent", () => {
  it("renders A2 split button for controlled target and single Preview & send button for full-access target", async () => {
    const onDirect = vi.fn();
    const onPreview = vi.fn();
    const controlledAction = makeAction({ requiresPreview: false });
    const fullAccessAction = makeAction({
      actionId: "act_browser_02",
      targetRuntimeMode: "full-access",
      requiresPreview: true,
    });

    await using screen = await render(
      <SharedTooltipProvider>
        <div data-assistant-citation-source="msg-1">
          <p>Briefing summary above the cards.</p>
          <ChatInlineActionCardView
            environmentId={ENV_ID}
            action={controlledAction}
            onDirectExecute={onDirect}
            onOpenPreview={onPreview}
            onOpenDoneLink={() => {}}
          />
          <ChatInlineActionCardView
            environmentId={ENV_ID}
            action={fullAccessAction}
            onDirectExecute={onDirect}
            onOpenPreview={onPreview}
            onOpenDoneLink={() => {}}
          />
        </div>
      </SharedTooltipProvider>,
    );

    // Controlled card has both direct "Send" button and "Preview and edit before sending" split half
    const controlledCard = screen.container.querySelector(
      '[data-bottega-action-card="act_browser_01"]',
    ) as HTMLElement;
    expect(controlledCard).not.toBeNull();
    expect(controlledCard.getAttribute("data-bottega-non-citation")).toBe("true");
    expect(controlledCard.getAttribute("data-markdown-copy")).toBe(
      "Forward checkout latency alert (payments-api · Prod On-Call)",
    );

    await userEvent.click(page.getByRole("button", { name: "Send", exact: true }));
    expect(onDirect).toHaveBeenCalledTimes(1);

    await userEvent.click(page.getByRole("button", { name: "Preview and edit before sending" }));
    expect(onPreview).toHaveBeenCalledTimes(1);

    // Full-access card has single "Preview & send" CTA and "Full access" monochrome status token
    const fullAccessCard = screen.container.querySelector(
      '[data-bottega-action-card="act_browser_02"]',
    ) as HTMLElement;
    expect(fullAccessCard.textContent).toContain("Full access");
    expect(fullAccessCard.textContent).toContain("Preview & send");

    await userEvent.click(page.getByRole("button", { name: "Preview & send" }));
    expect(onPreview).toHaveBeenCalledTimes(2);

    // Citation matcher stays clean on surrounding prose
    expect(
      findAssistantCitationText("Briefing summary above the cards.", {
        text: "Briefing summary",
        prefix: "",
        suffix: " above",
        start: 0,
        end: 16,
      }),
    ).not.toBeNull();
  });

  it("reserves 70px streaming height and renders quiet single-line done receipt", async () => {
    const onOpenDone = vi.fn();
    const streamingAction = makeAction({ actionId: "act_stream_1" });
    const doneAction = makeAction({
      actionId: "act_done_1",
      status: "done",
      result: { targetThreadId: THREAD_TGT },
    });

    await using screen = await render(
      <SharedTooltipProvider>
        <ChatInlineActionCardView
          environmentId={ENV_ID}
          action={streamingAction}
          isStreaming
          onDirectExecute={() => {}}
          onOpenPreview={() => {}}
          onOpenDoneLink={() => {}}
        />
        <ChatInlineActionCardView
          environmentId={ENV_ID}
          action={doneAction}
          onDirectExecute={() => {}}
          onOpenPreview={() => {}}
          onOpenDoneLink={onOpenDone}
        />
      </SharedTooltipProvider>,
    );

    const streamingEl = screen.container.querySelector(
      '[data-bottega-action-card="act_stream_1"]',
    ) as HTMLElement;
    expect(streamingEl.getAttribute("data-state")).toBe("streaming");
    expect(streamingEl.getBoundingClientRect().height).toBeGreaterThanOrEqual(70);

    const doneEl = screen.container.querySelector(
      '[data-bottega-action-card="act_done_1"]',
    ) as HTMLElement;
    expect(doneEl.getAttribute("data-state")).toBe("done");
    expect(doneEl.textContent).toContain("Sent · Forward checkout latency alert");

    await userEvent.click(page.getByRole("button", { name: "View thread ↗" }));
    expect(onOpenDone).toHaveBeenCalledTimes(1);
  });

  it("enforces H1 P0 footer boundaries: editable controls for launch_thread vs read-only metadata + context ring for send_to_thread", async () => {
    const onSubmit = vi.fn(async () => ({ ok: true }));
    const launchAction = makeAction({
      actionId: "act_launch_1",
      kind: "launch_thread",
      label: "Start checkout triage",
      payload: {
        kind: "launch_thread",
        projectId: PROJ_ID,
        title: "Checkout 502 triage",
        message: "Inspect recent 502 responses",
      },
      requiresPreview: true,
    });

    await using launchScreen = await render(
      <ActionComposerDialogContent
        environmentId={ENV_ID}
        threadId={THREAD_SRC}
        action={launchAction}
        draftMessage="Inspect recent 502 responses"
        draftTitle="Checkout 502 triage"
        onDraftChange={() => {}}
        onClose={() => {}}
        onSubmit={onSubmit}
      />,
    );

    // Launch action exposes editable title input, Worktree toggle, interactive permission & model controls
    expect(
      launchScreen.container.querySelector('input[aria-label="New thread title"]'),
    ).not.toBeNull();
    expect(
      launchScreen.container.querySelector('button[aria-label^="Permissions:"]'),
    ).not.toBeNull();
    expect(
      launchScreen.container.querySelector('button[aria-label="Model and reasoning effort"]'),
    ).not.toBeNull();

    // Send action exposes NO title input and NO interactive permission/model buttons (read-only only)
    const sendAction = makeAction({
      actionId: "act_send_1",
      kind: "send_to_thread",
      requiresPreview: true,
      targetRuntimeMode: "full-access",
      targetContextUsage: { usedTokens: 64_000, maxTokens: 100_000, percent: 64 },
    });

    await using sendScreen = await render(
      <ActionComposerDialogContent
        environmentId={ENV_ID}
        threadId={THREAD_SRC}
        action={sendAction}
        draftMessage="Check p99 latency"
        draftTitle=""
        onDraftChange={() => {}}
        onClose={() => {}}
        onSubmit={onSubmit}
      />,
    );

    expect(sendScreen.container.querySelector('input[aria-label="New thread title"]')).toBeNull();
    expect(sendScreen.container.querySelector('button[aria-label^="Permissions:"]')).toBeNull();
    expect(
      sendScreen.container.querySelector('button[aria-label="Model and reasoning effort"]'),
    ).toBeNull();
    expect(sendScreen.container.textContent).toContain("Full access");
    expect(sendScreen.container.textContent).toContain("gpt-5.4");
    expect(sendScreen.container.querySelector("svg circle")).not.toBeNull();
  });

  it("degrades unregistered action links silently to muted text and masks streaming partial URIs inside ChatMarkdown", async () => {
    const validAction = makeAction({
      actionId: "act_validmd00001",
      label: "Forward alert",
      requiresPreview: false,
    });
    syncThreadActionsScope(ENV_ID, THREAD_SRC, {
      loaded: true,
      actionsById: {
        [validAction.actionId]: validAction,
      },
    });

    await using screen = await render(
      <ChatMarkdown
        environmentId={ENV_ID}
        threadRef={{ environmentId: ENV_ID, threadId: THREAD_SRC }}
        cwd="/tmp/payments-api"
        text={[
          "Morning report is ready.",
          "",
          "[Forward alert](http://bottega.localhost/action/act_validmd00001)",
          "",
          "[Forged card](http://bottega.localhost/action/act_forged000999)",
        ].join("\n")}
      />,
    );

    // Neither registered nor unregistered Bottega action links ever leak as raw <a> links
    expect(screen.container.querySelector('a[href*="bottega.localhost"]')).toBeNull();
    expect(
      screen.container.querySelector('[data-bottega-action-card="act_forged000999"]'),
    ).toBeNull();
    const degradedNodes = Array.from(
      screen.container.querySelectorAll('[data-bottega-action-degraded="true"]'),
    );
    expect(degradedNodes.some((node) => node.textContent?.includes("Forged card"))).toBe(true);

    await using streamingScreen = await render(
      <ChatMarkdown
        environmentId={ENV_ID}
        threadRef={{ environmentId: ENV_ID, threadId: THREAD_SRC }}
        cwd="/tmp/payments-api"
        isStreaming
        text={"Preparing alert.\n\n[Forward alert](http://bottega.localhost/action/act_partial"}
      />,
    );
    expect(streamingScreen.container.textContent).toContain("Forward alert");
    expect(streamingScreen.container.textContent).not.toContain("bottega.localhost");
  });
});
