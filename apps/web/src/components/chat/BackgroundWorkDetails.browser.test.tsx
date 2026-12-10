/**
 * [INPUT]: A mounted background work shelf and scripted thread projections.
 * [OUTPUT]: Browser checks for command details, status, and stop controls.
 * [POS]: Covers the Web interactions that depend on task and turn-item identity.
 * [PROTOCOL]: Update this header when making changes.
 */
import "~/index.css";
import {
  EnvironmentId,
  NodeId,
  type OrchestrationV2PendingBackgroundTask,
  ProviderDriverKind,
  ProviderInstanceId,
  ThreadId,
  TurnItemId,
} from "@t3tools/contracts";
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

it("opens full command details for short labels and keeps pending tasks current", async () => {
  const command = 'MODE="full audit" WORKERS=6 python3 audit.py -j 6\n> scratch/audit.log 2>&1';
  const commandItem = (status: "running" | "completed") => ({
    id: TurnItemId.make("bash-1"),
    threadId: ThreadId.make("thread"),
    runId: null,
    nodeId: null,
    providerThreadId: null,
    providerTurnId: null,
    nativeItemRef: null,
    parentItemId: null,
    ordinal: 1,
    status,
    title: null,
    startedAt: null,
    completedAt: null,
    updatedAt: DateTime.makeUnsafe("2026-11-09T00:00:00Z"),
    type: "command_execution" as const,
    input: command,
    output: "Command running in background with ID: native-task",
  });
  const view = (
    description?: string,
    status: "running" | "completed" = "completed",
    explicitItem = true,
  ) => (
    <BackgroundWorkBar
      environmentId={EnvironmentId.make("test")}
      threadId={ThreadId.make("thread")}
      tasks={[
        {
          taskId: "provider-task",
          nativeItemId: "native-task",
          itemId: explicitItem ? TurnItemId.make("bash-1") : undefined,
          kind: "command",
          description,
          command,
          awaited: true,
        },
      ]}
      turnItems={[
        commandItem(status),
        {
          ...commandItem("running"),
          id: TurnItemId.make("native-match"),
          nativeItemRef: {
            driver: ProviderDriverKind.make("codex"),
            nativeId: "native-task",
            strength: "strong",
          },
          ordinal: 2,
        },
      ]}
      stopDisabled={false}
      stopping={false}
      onStop={async () => undefined}
      onOpenThread={() => undefined}
    />
  );
  await using screen = await render(view("Audit"));
  await screen.getByRole("button", { name: "Show details for Audit", exact: true }).click();
  await vi.waitFor(() => expect(page.getByRole("dialog").element().textContent).toContain(command));
  await expect.element(page.getByText("Command output stream")).not.toBeInTheDocument();

  await screen.rerender(view(command));
  await expect.element(page.getByRole("heading", { name: "Command", exact: true })).toBeVisible();
  await screen.rerender(view());
  await expect.element(page.getByRole("heading", { name: "Command", exact: true })).toBeVisible();

  await screen.rerender(view("Check remaining modules", "running"));
  await expect
    .element(page.getByRole("heading", { name: "Check remaining modules" }))
    .toBeVisible();
  await expect.element(page.getByText("Command output stream")).toBeVisible();
  await screen.rerender(view("Native fallback", "completed", false));
  await expect.element(page.getByText("Command output stream")).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
});

it("gives a subagent the same status as the background work line", async () => {
  const onOpenThread = vi.fn();
  await using screen = await render(
    <BackgroundWorkBar
      environmentId={EnvironmentId.make("test")}
      threadId={ThreadId.make("thread")}
      tasks={[
        {
          taskId: "subagent-task",
          kind: "subagent",
          description: "Review refactor diffs",
          childThreadId: ThreadId.make("child"),
        },
      ]}
      turnItems={[]}
      stopDisabled={false}
      stopping={false}
      onStop={async () => undefined}
      onOpenThread={onOpenThread}
    />,
  );
  await expect.element(page.getByRole("status")).toHaveTextContent("Waiting");
  await screen
    .getByRole("button", { name: "Show details for Review refactor diffs", exact: true })
    .click();
  await expect
    .element(page.getByRole("dialog").getByText("Waiting", { exact: true }))
    .toBeVisible();
  await page.getByRole("button", { name: "Open subagent" }).click();
  expect(onOpenThread).toHaveBeenCalledWith("child", undefined, "primary");
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
});

it("shows the scope of Stop and disables it while stopping or read-only", async () => {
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
  await expect.element(stop).toBeDisabled();
  await screen.getByRole("button", { name: "Show details for 2 commands" }).click();
  await expect.element(page.getByText("node server.js", { exact: true })).toBeVisible();
  await expect.element(page.getByText("pnpm dev", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await screen.rerender(view(tasks, false, false));
  await stop.click();
  expect(onStop).toHaveBeenCalledTimes(1);
  await screen.rerender(view(tasks, true, false));
  await expect.element(stop).toBeDisabled();
  await expect.element(screen.getByRole("status")).toHaveTextContent("Stopping");
  await screen.rerender(view([], false, false));
  await expect.element(stop).not.toBeInTheDocument();
});

it("offers to open a subagent running in a linked environment", async () => {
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
  await screen
    .getByRole("button", { name: "Show details for Implement Anzen", exact: true })
    .click();
  await expect
    .element(page.getByRole("dialog").getByRole("button", { name: "Open subagent" }))
    .toBeVisible();
});
