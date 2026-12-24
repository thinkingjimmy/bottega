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
  useEnvironmentQuery: (() => ({
    data: { tasks: [{ ...task, ...state.overrides }] },
    error: null,
  })) as never,
}));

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
  const pause = page.getByRole("menuitemcheckbox", { name: "Pause Daily review" });
  if (allowed) {
    await pause.click();
    expect(state.toggle).toHaveBeenCalledExactlyOnceWith({
      environmentId,
      input: { id: task.id, enabled: false },
    });
    await run.click();
    expect(state.run).toHaveBeenCalledExactlyOnceWith({ environmentId, input: { id: task.id } });
  } else {
    await expect.element(run).toHaveAttribute("aria-disabled", "true");
    await expect.element(pause).toHaveAttribute("aria-disabled", "true");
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

it("prevents another run while the accepted message is still queued", async () => {
  await using screen = await setup({ lastRunStatus: "succeeded", lastRunQueued: true });
  await screen.getByRole("button", { name: "Actions for Daily review" }).click();
  await expect
    .element(page.getByRole("menuitem", { name: "Queued" }))
    .toHaveAttribute("aria-disabled", "true");
  await page.getByRole("menuitem", { name: "Edit automation" }).click();
  expect(state.navigate).toHaveBeenCalledOnce();
});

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
  const resume = page.getByRole("menuitemcheckbox", { name: "Resume Daily review" });
  await expect.element(resume).toBeVisible();
  await expect.element(page.getByRole("menuitem", { name: /Run/ })).not.toBeInTheDocument();
  await resume.click();
  expect(state.toggle).toHaveBeenCalledExactlyOnceWith({
    environmentId,
    input: { id: task.id, enabled: true },
  });
});
