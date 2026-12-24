import { EnvironmentId, ThreadId, ScheduledTaskId, type ScheduledTask } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";

// bottega: The row edits directly and the actions menu renders in a portal.
import { page, userEvent } from "vite-plus/test/browser";

const state = vi.hoisted(() => ({
  allowed: true,
  overrides: {} as Partial<ScheduledTask>,
  navigate: vi.fn(),
  toggle: vi.fn(),
  run: vi.fn(),
}));
vi.mock(import("../../state/session"), async (importOriginal) => ({
  ...(await importOriginal()),
  useEnvironmentScope: () => state.allowed,
  readEnvironmentScope: () => state.allowed,
}));
vi.mock(import("@effect/atom-react"), async (importOriginal) => ({
  ...(await importOriginal()),
  useAtomValue: (() => state.allowed) as never,
}));
vi.mock(import("@tanstack/react-router"), async (importOriginal) => ({
  ...(await importOriginal()),
  // bottega: Verify that the summary opens the right task on its own environment.
  useNavigate: () => state.navigate,
}));
vi.mock(import("../../state/use-atom-command"), async (importOriginal) => {
  const { serverEnvironment } = await import("../../state/server");
  return {
    ...(await importOriginal()),
    useAtomCommand: ((command: unknown) =>
      command === serverEnvironment.setScheduledTaskEnabled ? state.toggle : state.run) as never,
  };
});
vi.mock(import("../../state/query"), async (importOriginal) => ({
  ...(await importOriginal()),
  // bottega: Simulate updates from the task subscription without remounting the panel.
  useEnvironmentQuery: (() => ({
    data: { tasks: [{ ...task, ...state.overrides }] },
    error: null,
  })) as never,
}));

// bottega: Advance the brief confirmation in a controlled clock.
import { act, fakeTimers, render } from "../../../test/render";
import { ThreadAutomationsPanel } from "./ThreadAutomationsPanel";
const environmentId = EnvironmentId.make("remote");
const threadId = ThreadId.make("thread");
const task = {
  id: ScheduledTaskId.make("task"),
  threadId,
  title: "Daily review",
  enabled: true,
  schedule: { type: "interval", everyMs: 60000 },
  lastRunStatus: "never",
  // bottega: Start without a completed or upcoming run.
  lastRunAt: null,
  nextRunAt: null,
} as ScheduledTask;

// bottega: Exercise the same controls for local and read-only environments.
function setup(overrides: Partial<ScheduledTask> = {}, allowed = true) {
  state.allowed = allowed;
  state.overrides = overrides;
  state.navigate.mockReset();
  state.toggle.mockReset().mockResolvedValue({ _tag: "Success" });
  state.run.mockReset().mockResolvedValue({ _tag: "Success" });
  return render(<ThreadAutomationsPanel environmentId={environmentId} threadId={threadId} />);
}

it("opens the editor for this thread's task directly from the summary", async () => {
  await using screen = await setup();
  await screen.getByText("Daily review").click();
  expect(state.navigate).toHaveBeenCalledExactlyOnceWith({
    to: "/settings/scheduled-tasks",
    search: { environmentId, taskId: task.id },
  });
});

it.each([true, false])("gates both automation actions on permission (%s)", async (allowed) => {
  await using screen = await setup({}, allowed);
  const actions = screen.getByRole("button", { name: "Actions for Daily review" });
  await actions.click();
  const run = page.getByRole("menuitem", { name: "Run Daily review now" });
  const schedule = page.getByRole("menuitemcheckbox", { name: "Run on schedule" });
  await expect.element(schedule).toBeChecked();
  if (allowed) {
    await schedule.click();
    expect(state.toggle).toHaveBeenCalledExactlyOnceWith({
      environmentId,
      input: { id: task.id, enabled: false },
    });
    await run.click();
    expect(state.run).toHaveBeenCalledExactlyOnceWith({ environmentId, input: { id: task.id } });
  } else {
    await expect.element(run).toHaveAttribute("aria-disabled", "true");
    await expect.element(schedule).toHaveAttribute("aria-disabled", "true");
    await userEvent.keyboard("{Escape}");
    await expect.element(actions).toHaveFocus();
  }
});

it("rechecks permission if access changes while the menu is open", async () => {
  await using screen = await setup();
  await screen.getByRole("button", { name: "Actions for Daily review" }).click();
  state.allowed = false;
  await page.getByRole("menuitem", { name: "Run Daily review now" }).click();
  expect(state.run).not.toHaveBeenCalled();
});

it.each([
  ["succeeded", "Queued"],
  ["failed", "Retry"],
] as const)(
  "prevents another run while a %s occurrence is still queued",
  async (lastRunStatus, action) => {
    await using screen = await setup({ lastRunStatus, lastRunQueued: true });
    await screen.getByRole("button", { name: "Actions for Daily review" }).click();
    await expect
      .element(page.getByRole("menuitem", { name: action }))
      .toHaveAttribute("aria-disabled", "true");
  },
);

it("confirms only a new completed run, then restores the schedule", async () => {
  await using screen = await setup({
    schedule: { type: "webhook", signature: null },
    lastRunAt: "2026-01-01T09:00:00Z",
    lastRunStatus: "succeeded",
  });
  using _timers = fakeTimers();
  const refresh = () =>
    screen.rerender(<ThreadAutomationsPanel environmentId={environmentId} threadId={threadId} />);
  expect(screen.container.textContent).toContain("Listening");
  state.overrides = {
    ...state.overrides,
    lastRunAt: "2026-01-02T09:00:00Z",
    lastRunInProgress: true,
  };
  await refresh();
  expect(screen.container.textContent).toContain("Running");
  state.overrides = { ...state.overrides, lastRunInProgress: false };
  await refresh();
  expect(screen.container.textContent).toContain("Last run succeeded");
  await act(() => vi.advanceTimersByTime(2_000));
  expect(screen.container.textContent).toContain("Listening");
});

it("allows resuming a webhook without offering a manual run", async () => {
  await using screen = await setup({
    enabled: false,
    schedule: { type: "webhook", signature: null },
  });
  await screen.getByRole("button", { name: "Actions for Daily review" }).click();
  const enabled = page.getByRole("menuitemcheckbox", { name: "Enabled" });
  await expect.element(enabled).not.toBeChecked();
  await expect.element(page.getByRole("menuitem", { name: /Run/ })).not.toBeInTheDocument();
  await enabled.click();
  expect(state.toggle).toHaveBeenCalledExactlyOnceWith({
    environmentId,
    input: { id: task.id, enabled: true },
  });
});
