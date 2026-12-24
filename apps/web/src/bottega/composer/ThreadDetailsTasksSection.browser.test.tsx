/**
 * [INPUT]: ThreadDetailsTasks, task list fixtures, and the browser render helper.
 * [OUTPUT]: Browser tests verifying the single-row all-done layout and expand/collapse behavior.
 * [POS]: Browser verification suite for Bottega's ThreadDetailsTasksSection via ThreadDetailsTasks.
 * [PROTOCOL]: Update this header when making changes.
 */

import "~/index.css";

import { NodeId, PlanId, RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { expect, it } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { ThreadDetailsTasks } from "~/components/chat/ThreadDetailsTasks";
import type { TaskListPlan } from "~/session-logic";
import { render } from "../../../test/render";

function clearCollapseStorage() {
  for (const key of Object.keys(window.localStorage)) {
    if (key.startsWith("bottega:thread-details-section-collapsed:v1:")) {
      window.localStorage.removeItem(key);
    }
  }
}

function cleanCollapseState() {
  clearCollapseStorage();
  return { [Symbol.dispose]: clearCollapseStorage };
}

function createTaskList(steps: TaskListPlan["steps"]): TaskListPlan {
  return {
    id: PlanId.make("plan-1"),
    threadId: ThreadId.make("thread-1"),
    runId: RunId.make("run-1"),
    nodeId: NodeId.make("node-1"),
    status: steps.every((step) => step.status === "completed") ? "completed" : "active",
    kind: "todo_list",
    steps,
  };
}

const completedPlan = createTaskList([
  { id: "step-1", text: "Inspect current thread details layout", status: "completed" },
  { id: "step-2", text: "Collapse all-done tasks into a single row", status: "completed" },
  { id: "step-3", text: "Verify collapsed and expanded states", status: "completed" },
]);

const activePlan = createTaskList([
  { id: "step-1", text: "Inspect current thread details layout", status: "completed" },
  { id: "step-2", text: "Collapse all-done tasks into a single row", status: "running" },
  { id: "step-3", text: "Verify collapsed and expanded states", status: "pending" },
]);

it("renders the collapsed all-done state on a single row and expands without losing focus", async () => {
  using _collapse = cleanCollapseState();
  await using screen = await render(
    <div style={{ width: 280 }}>
      <ThreadDetailsTasks plan={completedPlan} compact={false} />
    </div>,
  );

  const heading = screen.getByRole("heading", { name: "Tasks" }).element();
  const status = screen.getByText("All done").element();
  const toggle = screen.getByRole("button", { name: "Expand tasks, 3 of 3 completed" }).element();

  expect(screen.container.querySelector("[data-thread-details-task-list]")).toBeNull();

  // Keep title, status, and toggle vertically aligned on one horizontal row,
  // with the toggle spanning the full row width (matching Previous agents and other sections).
  const headingRect = heading.getBoundingClientRect();
  const statusRect = status.getBoundingClientRect();
  const toggleRect = toggle.getBoundingClientRect();
  expect(
    Math.abs(headingRect.top + headingRect.height / 2 - (statusRect.top + statusRect.height / 2)),
  ).toBeLessThan(2);
  expect(
    Math.abs(headingRect.top + headingRect.height / 2 - (toggleRect.top + toggleRect.height / 2)),
  ).toBeLessThan(2);
  expect(toggleRect.width).toBeGreaterThanOrEqual(headingRect.width - 1);

  toggle.focus();
  await userEvent.keyboard("{Enter}");

  await expect.element(screen.getByText(/Inspect current thread details layout/)).toBeVisible();
  await expect.element(screen.getByText("All done")).not.toBeInTheDocument();
  expect(document.activeElement).toBe(toggle);
  expect(toggle.getAttribute("aria-expanded")).toBe("true");

  // Shrinking to compact density preserves the persisted expanded state, and collapsing shows the compact summary.
  await screen.rerender(
    <div style={{ width: 280 }}>
      <ThreadDetailsTasks plan={completedPlan} compact={true} />
    </div>,
  );
  await expect.element(screen.getByText(/Inspect current thread details layout/)).toBeVisible();
  await screen.getByRole("button", { name: "Collapse tasks, 3 of 3 completed" }).click();
  await expect.element(screen.getByText("All done")).toBeVisible();
  await screen.getByRole("button", { name: "Expand tasks, 3 of 3 completed" }).click();
  await expect.element(screen.getByText(/Inspect current thread details layout/)).toBeVisible();

  await screen.rerender(
    <div style={{ width: 280 }}>
      <ThreadDetailsTasks plan={completedPlan} compact={false} />
    </div>,
  );
  await expect.element(screen.getByText(/Inspect current thread details layout/)).toBeVisible();
  await expect
    .element(screen.getByRole("button", { name: "Collapse tasks, 3 of 3 completed" }))
    .toHaveAttribute("aria-expanded", "true");
});

it("persists expanded tasks across remounts in both full and compact densities", async () => {
  using _collapse = cleanCollapseState();
  {
    await using screen = await render(
      <div style={{ width: 280 }}>
        <ThreadDetailsTasks plan={completedPlan} compact={true} />
      </div>,
    );
    await expect.element(screen.getByText("All done")).toBeVisible();
    await screen.getByRole("button", { name: "Expand tasks, 3 of 3 completed" }).click();
    await expect.element(screen.getByText(/Inspect current thread details layout/)).toBeVisible();
  }
  await using remountedCompact = await render(
    <div style={{ width: 280 }}>
      <ThreadDetailsTasks plan={completedPlan} compact={true} />
    </div>,
  );
  await expect
    .element(remountedCompact.getByText(/Inspect current thread details layout/))
    .toBeVisible();
  await remountedCompact.rerender(
    <div style={{ width: 280 }}>
      <ThreadDetailsTasks plan={completedPlan} compact={false} />
    </div>,
  );
  await expect
    .element(remountedCompact.getByText(/Inspect current thread details layout/))
    .toBeVisible();
});

it("keeps showing the current step below the heading while tasks are still running", async () => {
  using _collapse = cleanCollapseState();
  await using screen = await render(
    <div style={{ width: 280 }}>
      <ThreadDetailsTasks plan={activePlan} compact={false} />
    </div>,
  );

  await expect.element(screen.getByText(/Collapse all-done tasks into a single row/)).toBeVisible();
  expect(screen.container.querySelector("[data-thread-details-task-list]")).not.toBeNull();
});
