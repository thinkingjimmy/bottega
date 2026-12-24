/**
 * [INPUT]: Real `ChatInlineActionCardView`, `ActionComposerDialogContent`, `ChatMarkdown`, and real DOM assistant citation selection utilities rendered in Chromium.
 * [OUTPUT]: Browser tests verifying 70px streaming height reservation, real DOM citation selection exclusion across rendered action cards, unregistered/streaming degradation, hard-stale open_target disablement, fallback launch control reset, and provider-native `optionDescriptors` reasoning controls.
 * [POS]: Chromium browser regression suite for Web/Desktop In-Place Action Cards.
 * [PROTOCOL]: Update this header when making changes.
 */

import "~/index.css";
import { EnvironmentId, IsoDateTime, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { BottegaActionView } from "@t3tools/contracts/bottega";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProvider } from "@t3tools/contracts/server";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import ChatMarkdown from "~/components/ChatMarkdown";
import { SharedTooltipProvider } from "~/components/ui/shared-tooltip";
import { captureAssistantTextSelection } from "~/lib/assistantTextSelection";
import { AppAtomRegistryProvider } from "~/rpc/atomRegistry";
import { render } from "../../../test/render";
import {
  ActionComposerDialogContent,
  type ActionComposerDialogContentProps,
} from "./ActionComposerDialog";
import { ChatInlineActionCardView } from "./ChatInlineActionCard";
import { bottegaActionComposerResetKey } from "./actions.logic";
import { syncThreadActionsScope } from "./actionsStore";

const ENV_ID = EnvironmentId.make("env-browser");
const PROJ_ID = ProjectId.make("proj-payments");
const THREAD_SRC = ThreadId.make("thread-src");
const THREAD_TGT = ThreadId.make("thread-tgt");
const NOW = IsoDateTime.make("2026-12-24T09:00:00.000Z");

function makeAction(overrides: Partial<BottegaActionView> = {}): BottegaActionView {
  return {
    actionId: "act_browser00001",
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
      instanceId: ProviderInstanceId.make("claudeAgent"),
      model: "claude-opus-5-5",
      options: [{ id: "effort", value: "high" }],
    },
    targetContextUsage: { usedTokens: 38_000, maxTokens: 100_000, percent: 38 },
    staleness: { kind: "none" },
    requiresPreview: false,
    ...overrides,
  };
}

const TEST_PROVIDERS: ReadonlyArray<ServerProvider> = [
  {
    instanceId: ProviderInstanceId.make("claudeAgent"),
    driver: ProviderDriverKind.make("claudeAgent"),
    displayName: "Claude",
    enabled: true,
    installed: true,
    version: null,
    status: "ready",
    auth: { status: "authenticated" },
    checkedAt: NOW,
    slashCommands: [],
    skills: [],
    models: [
      {
        slug: "claude-opus-5-5",
        name: "Claude Opus 5.5",
        isCustom: false,
        capabilities: {
          optionDescriptors: [
            {
              id: "effort",
              label: "Effort",
              type: "select",
              role: "reasoning",
              currentValue: "medium",
              options: [
                { id: "low", label: "Low" },
                { id: "medium", label: "Medium" },
                { id: "high", label: "High" },
              ],
            },
          ],
        },
      },
      {
        slug: "claude-haiku-plain",
        name: "Claude Haiku Plain",
        isCustom: false,
        capabilities: {
          optionDescriptors: [],
        },
      },
    ],
  },
];

describe("ChatInlineActionCardView & ActionComposerDialogContent", () => {
  it("reserves 70px streaming height and disables all hit targets on hard-stale open_target", async () => {
    const onDirect = vi.fn();
    const streamingAction = makeAction({ actionId: "act_stream000001" });
    const staleOpen = makeAction({
      actionId: "act_staleopen001",
      kind: "open_target",
      label: "Open deleted runbook",
      payload: {
        kind: "open_target",
        target: { type: "thread", threadId: THREAD_TGT },
      },
      staleness: { kind: "hard", reason: "thread_not_found" },
      requiresPreview: false,
    });

    await using screen = await render(
      <SharedTooltipProvider>
        <ChatInlineActionCardView
          environmentId={ENV_ID}
          action={streamingAction}
          isStreaming
          onDirectExecute={onDirect}
          onOpenPreview={() => {}}
          onOpenDoneLink={() => {}}
        />
        <ChatInlineActionCardView
          environmentId={ENV_ID}
          action={staleOpen}
          onDirectExecute={onDirect}
          onOpenPreview={() => {}}
          onOpenDoneLink={() => {}}
        />
      </SharedTooltipProvider>,
    );

    const streamingEl = screen.container.querySelector(
      '[data-bottega-action-card="act_stream000001"]',
    ) as HTMLElement;
    expect(streamingEl.getAttribute("data-state")).toBe("streaming");
    expect(streamingEl.getBoundingClientRect().height).toBeGreaterThanOrEqual(70);

    const staleEl = screen.container.querySelector(
      '[data-bottega-action-card="act_staleopen001"]',
    ) as HTMLElement;
    const staleButtons = Array.from(staleEl.querySelectorAll("button"));
    expect(staleButtons.length).toBeGreaterThan(0);
    for (const button of staleButtons) {
      expect(button.disabled).toBe(true);
    }
    expect(onDirect).not.toHaveBeenCalled();
  });

  it("excludes rendered action cards from real DOM citation selection while keeping unregistered and non-operator mutating links degraded and partial streaming URIs masked", async () => {
    const validOpenAction = makeAction({
      actionId: "act_validmd00001",
      kind: "open_target",
      label: "Open runbook",
      payload: {
        kind: "open_target",
        target: { type: "thread", threadId: THREAD_TGT },
      },
      requiresPreview: false,
    });
    const mutatingAction = makeAction({
      actionId: "act_mutate000002",
      kind: "send_to_thread",
      label: "Forward alert",
      requiresPreview: false,
    });
    syncThreadActionsScope(ENV_ID, THREAD_SRC, {
      loaded: true,
      actionsById: {
        [validOpenAction.actionId]: validOpenAction,
        [mutatingAction.actionId]: mutatingAction,
      },
    });

    await using screen = await render(
      <AppAtomRegistryProvider>
        <div data-assistant-citation-viewport="true">
          <div
            data-assistant-citation-source="msg-browser-1"
            data-assistant-citation-environment={ENV_ID}
            data-assistant-citation-thread={THREAD_SRC}
          >
            <ChatMarkdown
              environmentId={ENV_ID}
              threadRef={{ environmentId: ENV_ID, threadId: THREAD_SRC }}
              cwd="/tmp/payments-api"
              text={[
                "Morning report is ready.",
                "",
                "[Open runbook](http://bottega.localhost/action/act_validmd00001)",
                "",
                "[Forward alert](http://bottega.localhost/action/act_mutate000002)",
                "",
                "[Forged card](http://bottega.localhost/action/act_forged000999)",
                "",
                "Closing summary paragraph.",
              ].join("\n")}
            />
          </div>
        </div>
      </AppAtomRegistryProvider>,
    );

    // Neither registered nor unregistered Bottega action links ever leak as raw <a> links
    expect(screen.container.querySelector('a[href*="bottega.localhost"]')).toBeNull();
    // Read-only open_target renders a real card even without operate scope; mutating & forged degrade.
    expect(
      screen.container.querySelector('[data-bottega-action-card="act_validmd00001"]'),
    ).not.toBeNull();
    expect(
      screen.container.querySelector('[data-bottega-action-card="act_mutate000002"]'),
    ).toBeNull();
    expect(
      screen.container.querySelector('[data-bottega-action-card="act_forged000999"]'),
    ).toBeNull();
    const degradedNodes = Array.from(
      screen.container.querySelectorAll('[data-bottega-action-degraded="true"]'),
    );
    expect(degradedNodes.some((node) => node.textContent?.includes("Forward alert"))).toBe(true);
    expect(degradedNodes.some((node) => node.textContent?.includes("Forged card"))).toBe(true);

    // Real DOM citation selection spanning prose across the rendered action card excludes card text.
    const viewport = screen.container.querySelector<HTMLElement>(
      "[data-assistant-citation-viewport]",
    )!;
    const paragraphs = Array.from(viewport.querySelectorAll("p"));
    const firstParagraph = paragraphs.find((p) =>
      p.textContent?.includes("Morning report is ready."),
    )!;
    const lastParagraph = paragraphs.find((p) =>
      p.textContent?.includes("Closing summary paragraph."),
    )!;
    const range = document.createRange();
    range.setStart(firstParagraph.firstChild!, 0);
    range.setEnd(lastParagraph.firstChild!, lastParagraph.firstChild!.textContent!.length);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);

    const captured = captureAssistantTextSelection(viewport, selection);
    expect(captured).not.toBeNull();
    expect(captured!.selector.text).toContain("Morning report is ready.");
    expect(captured!.selector.text).toContain("Closing summary paragraph.");
    expect(captured!.selector.text).not.toContain("Open runbook");
    expect(captured!.selector.text).not.toContain("payments-api");
    expect(captured!.selector.text).not.toContain("Prod On-Call");
    selection.removeAllRanges();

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

  it("resets launch controls with capped defaults on fallback transition and submits provider-native optionDescriptors", async () => {
    const onSubmit = vi.fn<ActionComposerDialogContentProps["onSubmit"]>(async () => ({
      ok: true,
    }));
    const liveFullAccessSend = makeAction({
      actionId: "act_fallback0001",
      kind: "send_to_thread",
      requiresPreview: true,
      targetRuntimeMode: "full-access",
      targetContextUsage: { usedTokens: 64_000, maxTokens: 100_000, percent: 64 },
    });

    // Render live send first, then transition the same action (unchanged digest) into archived fallback.
    await using screen = await render(
      <ActionComposerDialogContent
        key={bottegaActionComposerResetKey(liveFullAccessSend)}
        environmentId={ENV_ID}
        threadId={THREAD_SRC}
        action={liveFullAccessSend}
        draftMessage="Check p99 latency"
        draftTitle=""
        providersOverride={TEST_PROVIDERS}
        onDraftChange={() => {}}
        onClose={() => {}}
        onSubmit={onSubmit}
      />,
    );

    expect(screen.container.querySelector('input[aria-label="New thread title"]')).toBeNull();
    expect(screen.container.querySelector('button[aria-label^="Permissions:"]')).toBeNull();
    expect(screen.container.textContent).toContain("Full access");

    const fallbackAction = makeAction({
      actionId: "act_fallback0001",
      kind: "send_to_thread",
      staleness: {
        kind: "hard",
        reason: "thread_archived",
        fallbackProjectId: PROJ_ID,
      },
      requiresPreview: true,
      targetRuntimeMode: "full-access",
      targetModelSelection: {
        instanceId: ProviderInstanceId.make("claudeAgent"),
        model: "claude-opus-5-5",
        options: [{ id: "effort", value: "medium" }],
      },
    });

    await screen.rerender(
      <ActionComposerDialogContent
        key={bottegaActionComposerResetKey(fallbackAction)}
        environmentId={ENV_ID}
        threadId={THREAD_SRC}
        action={fallbackAction}
        draftMessage="Check p99 latency"
        draftTitle="Fallback latency check"
        providersOverride={TEST_PROVIDERS}
        onDraftChange={() => {}}
        onClose={() => {}}
        onSubmit={onSubmit}
      />,
    );

    // Fallback launch caps initial runtimeMode (never full-access) and renders provider-native option descriptors.
    const permButton = screen.container.querySelector('button[aria-label^="Permissions:"]')!;
    expect(permButton.getAttribute("aria-label")).not.toContain("Full access");

    await userEvent.click(page.getByRole("button", { name: "Model and reasoning effort" }));
    await userEvent.click(page.getByRole("radio", { name: "High" }));
    await userEvent.click(page.getByRole("button", { name: "Create thread and send" }));

    expect(onSubmit).toHaveBeenCalledTimes(1);
    const submission = onSubmit.mock.calls[0]?.[0];
    expect(submission?.fallbackLaunch).toBe(true);
    expect(submission?.launchOptions?.runtimeMode).toBe("auto-accept-edits");
    expect(submission?.launchOptions?.modelSelection).toEqual({
      instanceId: ProviderInstanceId.make("claudeAgent"),
      model: "claude-opus-5-5",
      options: [{ id: "effort", value: "high" }],
    });
  });

  it("binds preview confirmation to displayed permissions and requires renewed confirmation when target permissions change while open", async () => {
    const onSubmit = vi.fn<ActionComposerDialogContentProps["onSubmit"]>(async () => ({
      ok: true,
    }));
    const onAcknowledge = vi.fn();

    const fullAccessSend = makeAction({
      actionId: "act_permchg00001",
      kind: "send_to_thread",
      requiresPreview: true,
      targetRuntimeMode: "full-access",
    });

    // Opened at full-access, then live subscription updates target to approval-required.
    await using screen = await render(
      <ActionComposerDialogContent
        environmentId={ENV_ID}
        threadId={THREAD_SRC}
        action={fullAccessSend}
        draftMessage="Send update"
        draftTitle=""
        reviewedTargetRuntimeMode="full-access"
        providersOverride={TEST_PROVIDERS}
        onAcknowledgePermissions={onAcknowledge}
        onDraftChange={() => {}}
        onClose={() => {}}
        onSubmit={onSubmit}
      />,
    );

    const downgradedSend = makeAction({
      actionId: "act_permchg00001",
      kind: "send_to_thread",
      requiresPreview: false,
      targetRuntimeMode: "approval-required",
      errorMessage: "Previous send timed out",
    });

    await screen.rerender(
      <ActionComposerDialogContent
        environmentId={ENV_ID}
        threadId={THREAD_SRC}
        action={downgradedSend}
        draftMessage="Send update"
        draftTitle=""
        reviewedTargetRuntimeMode="full-access"
        providersOverride={TEST_PROVIDERS}
        onAcknowledgePermissions={onAcknowledge}
        onDraftChange={() => {}}
        onClose={() => {}}
        onSubmit={onSubmit}
      />,
    );

    // An existing error must never hide the permission-change notice; first click acknowledges.
    expect(screen.container.textContent).toContain("Previous send timed out");
    expect(screen.container.textContent).toContain("Target thread permissions changed");
    await userEvent.click(page.getByRole("button", { name: "Confirm and send" }));
    expect(onAcknowledge).toHaveBeenCalledWith("approval-required");
    expect(onSubmit).not.toHaveBeenCalled();

    // After renewing confirmation against the displayed mode, submit sends `approval-required`.
    await screen.rerender(
      <ActionComposerDialogContent
        environmentId={ENV_ID}
        threadId={THREAD_SRC}
        action={downgradedSend}
        draftMessage="Send update"
        draftTitle=""
        reviewedTargetRuntimeMode="approval-required"
        providersOverride={TEST_PROVIDERS}
        onAcknowledgePermissions={onAcknowledge}
        onDraftChange={() => {}}
        onClose={() => {}}
        onSubmit={onSubmit}
      />,
    );

    await userEvent.click(page.getByRole("button", { name: "Confirm and send" }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0]?.[0]?.expectedTargetRuntimeMode).toBe("approval-required");
  });
});
