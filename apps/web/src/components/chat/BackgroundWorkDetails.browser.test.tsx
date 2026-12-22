/**
 * [INPUT]: A mounted background work shelf and scripted thread projections.
 * [OUTPUT]: Browser checks for inline command details, status, and stop controls.
 * [POS]: Covers the Web interactions that depend on task and turn-item identity.
 * [PROTOCOL]: Update this header when making changes.
 */
import "~/index.css";
import { EnvironmentId, NodeId, ThreadId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2PendingBackgroundTask } from "@t3tools/contracts/orchestrationV2";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as DateTime from "effect/DateTime";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
vi.mock(import("./CommandOutputPanel"), () => ({
  useCommandOutputStreaming: () => true,
  CommandOutputPanel: () => <div>Command output stream</div>,
}));

import { render } from "../../../test/render";
// bottega: Drive the same background work control that ChatView mounts.
import { BackgroundWorkBar } from "~/bottega/composer/backgroundWork/BackgroundWorkBar";
import { ThreadNow } from "./ThreadNow";

it("shows the scope of Stop and expands details inline", async () => {
  const onStop = vi.fn(async () => undefined);
  const tasks: OrchestrationV2PendingBackgroundTask[] = [
    { taskId: "api", kind: "command", command: "node server.js" },
    { taskId: "web", kind: "command", command: "pnpm dev" },
  ];
  const view = (pending: typeof tasks, stopping: boolean, stopDisabled: boolean) => (
    <BackgroundWorkBar
      environmentId={EnvironmentId.make("test")}
      threadId={ThreadId.make("thread")}
      tasks={pending}
      turnItems={[]}
      stopping={stopping}
      stopDisabled={stopDisabled}
      onStop={onStop}
      onOpenThread={() => undefined}
    />
  );
  await using screen = await render(view(tasks, false, true));
  const stop = screen.getByRole("button", { name: "Stop all" });
  const trigger = screen.getByRole("button", { name: "Show details for 2 commands" });
  await expect.element(stop).toBeDisabled();
  await expect.element(trigger).toHaveAttribute("aria-expanded", "false");
  await trigger.click();
  await expect.element(trigger).toHaveAttribute("aria-expanded", "true");
  const details = page.getByRole("region", { name: "Background work" });
  await expect.element(details).toBeVisible();
  await expect.element(details.getByText("node server.js", { exact: true })).toBeVisible();
  await expect.element(details.getByText("pnpm dev", { exact: true })).toBeVisible();
  await trigger.click();
  await expect.element(trigger).toHaveAttribute("aria-expanded", "false");
  await expect.element(details).not.toBeInTheDocument();
  await screen.rerender(view(tasks, false, false));
  await stop.click();
  expect(onStop).toHaveBeenCalledTimes(1);
  await screen.rerender(view(tasks, true, false));
  await expect.element(stop).toBeDisabled();
  await expect.element(screen.getByRole("status")).toHaveTextContent("Stopping");
  await screen.rerender(view([], false, false));
  await expect.element(stop).not.toBeInTheDocument();
});

it("offers to open a subagent running in a linked environment inline", async () => {
  const remoteItemId = TurnItemId.make("subagent-item-1");
  await using screen = await render(
    <BackgroundWorkBar
      environmentId={EnvironmentId.make("mac")}
      threadId={ThreadId.make("parent")}
      tasks={[
        {
          taskId: "remote-task",
          itemId: remoteItemId,
          kind: "subagent",
          description: "Implement Anzen",
        },
      ]}
      turnItems={[
        {
          id: remoteItemId,
          threadId: ThreadId.make("parent"),
          runId: null,
          nodeId: null,
          providerThreadId: null,
          providerTurnId: null,
          nativeItemRef: null,
          parentItemId: null,
          ordinal: 1,
          status: "running",
          title: "Implement Anzen",
          startedAt: null,
          completedAt: null,
          updatedAt: DateTime.makeUnsafe("2026-11-09T00:00:00Z"),
          type: "subagent",
          subagentId: NodeId.make("subagent-1"),
          origin: "app_owned",
          driver: ProviderDriverKind.make("remote"),
          providerInstanceId: ProviderInstanceId.make("remote"),
          childThreadId: null,
          remoteChild: {
            environmentId: EnvironmentId.make("boat"),
            threadId: ThreadId.make("remote-child"),
            label: "Boat",
          },
          prompt: "",
          result: null,
        },
      ]}
      stopDisabled={false}
      stopping={false}
      onStop={async () => undefined}
      onOpenThread={() => undefined}
    />,
  );
  const trigger = screen.getByRole("button", {
    name: "Show details for Implement Anzen",
    exact: true,
  });
  await trigger.click();
  const details = page.getByRole("region", { name: "Background work" });
  await expect.element(details.getByRole("button", { name: "Open subagent" })).toBeVisible();
  await trigger.click();
  await expect.element(details).not.toBeInTheDocument();
});

it("shows Waiting for an awaited command in background work details while its turn item runs", async () => {
  const commandItemId = TurnItemId.make("awaited-cmd-1");
  await using screen = await render(
    <BackgroundWorkBar
      environmentId={EnvironmentId.make("test")}
      threadId={ThreadId.make("thread")}
      tasks={[
        {
          taskId: "awaited-cmd",
          itemId: commandItemId,
          kind: "command",
          command: "sleep 600 && echo done",
          awaited: true,
        },
      ]}
      turnItems={[
        {
          id: commandItemId,
          threadId: ThreadId.make("thread"),
          runId: null,
          nodeId: null,
          providerThreadId: null,
          providerTurnId: null,
          nativeItemRef: null,
          parentItemId: null,
          ordinal: 1,
          status: "running",
          title: null,
          startedAt: DateTime.makeUnsafe("2026-11-09T00:00:00Z"),
          completedAt: null,
          updatedAt: DateTime.makeUnsafe("2026-11-09T00:00:00Z"),
          type: "command_execution",
          input: "sleep 600 && echo done",
        },
      ]}
      stopDisabled={false}
      stopping={false}
      onStop={async () => undefined}
      onOpenThread={() => undefined}
    />,
  );
  await screen.getByRole("button", { name: /Show details for/ }).click();
  const details = page.getByRole("region", { name: "Background work" });
  await expect.element(details.getByText("Waiting", { exact: true })).toBeVisible();
  await expect.element(details.getByText("Command output stream")).toBeVisible();
});

it("keeps the ticking timer out of the alert that says a task waits on you", async () => {
  await using _screen = await render(
    <ThreadNow
      work={null}
      goal={null}
      attention={{
        id: "waiting-on-you",
        icon: <span aria-hidden="true" />,
        title: "Waiting on you · Wait for sign-in",
        actions: <span>5s</span>,
      }}
    />,
  );
  await expect
    .element(page.getByRole("alert").getByText("Waiting on you", { exact: false }))
    .toBeVisible();
  const timer = page.getByText(/^\d.*[dhms]$/);
  await expect.element(timer).toBeVisible();
  // Every tick inside an alert is announced again.
  expect(timer.element().closest("[aria-live], [role]")?.getAttribute("role")).not.toBe("alert");
});
