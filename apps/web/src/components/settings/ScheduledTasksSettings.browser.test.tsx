import { RegistryContext, useAtomValue } from "@effect/atom-react";
import * as Effect from "effect/Effect";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import {
  EnvironmentId,
  ProjectId,
  ScheduledTaskId,
  ThreadId,
} from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId, ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import type { ScheduledTask } from "@t3tools/contracts/scheduledTask";
import type { ServerProvider } from "@t3tools/contracts/server";
import { DEFAULT_UNIFIED_SETTINGS, type UnifiedSettings } from "@t3tools/contracts/settings";
import { useSyncExternalStore } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { createModelCapabilities } from "@t3tools/shared/model";
import { useComposerDraftStore } from "~/composerDraftStore";
import { act, render } from "../../../test/render";
import { ScheduledTasksSettings } from "./ScheduledTasksSettings";
import { ConfirmDialogHost } from "../ConfirmDialogHost";

const environmentId = EnvironmentId.make("laptop");
const projectId = ProjectId.make("project");
const task: ScheduledTask = {
  id: ScheduledTaskId.make("nightly"),
  title: "Review issues",
  prompt: "Review open issues",
  enabled: true,
  schedule: { type: "interval", everyMs: 60_000 },
  projectId,
  threadId: ThreadId.make("older-thread"),
  sendMode: "queue",
  workspaceStrategy: { type: "root" },
  modelSelection: { instanceId: ProviderInstanceId.make("codex"), model: "gpt-5.4" },
  runtimeMode: "full-access",
  interactionMode: "default",
  createdBy: "user",
  creationSource: "web",
  createdAt: "2026-09-17T00:00:00.000Z",
  updatedAt: "2026-09-17T00:00:00.000Z",
  nextRunAt: null,
  lastRunAt: null,
  lastRunStatus: "never",
  lastRunError: null,
  runCount: 0,
};

// Stands in for the thread family read the editor makes when the shell lacks the bound thread.
const defaultBoundThread = {
  id: task.threadId!,
  title: "Fix login bug",
  modelSelection: {
    instanceId: ProviderInstanceId.make("codex"),
    model: "gpt-5.5",
  } as ScheduledTask["modelSelection"],
  archivedAt: null as string | null,
};
const threadFamilyRead = {
  snapshotSequence: 1,
  threads: [defaultBoundThread],
};

const taskReaders = vi.hoisted(() => new Set<() => void>());
const state = vi.hoisted(() => ({
  connected: true,
  pendingPhase: null as "connecting" | "connected" | null,
  tasksLoaded: true,
  remove: vi.fn(),
  taskRows: [] as ScheduledTask[],
  get tasks() {
    return this.taskRows;
  },
  set tasks(rows: ScheduledTask[]) {
    this.taskRows = rows;
    for (const notify of taskReaders) notify();
  },
  secondary: false,
  providers: null as unknown as Atom.Writable<ReadonlyArray<ServerProvider>>,
  settings: null as unknown as UnifiedSettings,
  upsert: vi.fn(),
  // bottega: Test bound-thread model sync capability and thread state.
  boundModelSyncCapability: true,
  boundThreadAtom: null as unknown as Atom.Writable<typeof defaultBoundThread | null>,
}));
const secondaryId = EnvironmentId.make("secondary");
const permissions = new Map<string, Atom.Writable<boolean>>();
type TaskList = { readonly tasks: ReadonlyArray<ScheduledTask>; readonly timeZone: string };
// The list each machine streams when several are in scope; unset machines are still loading.
const taskLists = new Map<string, Atom.Writable<AsyncResult.AsyncResult<TaskList>>>();
function taskList(id: string) {
  const existing = taskLists.get(id);
  if (existing) return existing;
  const created = Atom.make<AsyncResult.AsyncResult<TaskList>>(AsyncResult.initial());
  taskLists.set(id, created);
  return created;
}

function setup() {
  state.connected = true;
  state.pendingPhase = null;
  state.tasksLoaded = true;
  state.remove.mockReset().mockReturnValue(Effect.succeed({ id: task.id }));
  state.tasks = [task];
  state.secondary = false;
  state.providers = Atom.make<ReadonlyArray<ServerProvider>>([]);
  state.settings = DEFAULT_UNIFIED_SETTINGS;
  state.upsert.mockReset().mockReturnValue(Effect.succeed({ id: task.id }));
  state.boundModelSyncCapability = true;
  state.boundThreadAtom = Atom.make<typeof defaultBoundThread | null>({ ...defaultBoundThread });
  useComposerDraftStore.setState({ draftsByThreadKey: {}, draftThreadsByThreadKey: {} });
  permissions.clear();
  taskLists.clear();
  permissions.set(environmentId, Atom.make(true));
  permissions.set(secondaryId, Atom.make(true));
  permissions.set("", Atom.make(false));
}

function secondaryEnvironment() {
  return { ...environment(), environmentId: secondaryId, label: "Secondary" };
}

vi.mock(import("../../state/session"), async (original) => ({
  ...(await original()),
  readEnvironmentScope: () => true,
}));

function environment() {
  return {
    environmentId,
    label: "Laptop",
    entry: { target: { _tag: "PrimaryConnectionTarget" } },
    connection: { phase: state.pendingPhase ?? (state.connected ? "connected" : "disconnected") },
    serverConfig: state.connected
      ? {
          environment: {
            platform: "linux",
            capabilities: {
              oneTimeSchedules: true,
              scheduledTaskBoundModelSync: state.boundModelSyncCapability,
            },
          },
        }
      : null,
  };
}

vi.mock(import("./SettingsScopeContext"), async (original) => {
  const scope = () => {
    const entry = environment();
    return {
      scope: { kind: "all", label: "All", members: [], environmentIds: [environmentId] },
      environments: state.secondary ? [entry, secondaryEnvironment()] : [entry],
      connectedEnvironments: state.connected
        ? state.secondary
          ? [entry, secondaryEnvironment()]
          : [entry]
        : [],
      environment: entry,
      target: null,
      targets: [],
    };
  };
  return {
    ...(await original()),
    useSettingsScope: scope as never,
  };
});
vi.mock(import("../../state/server"), async (original) => {
  const actual = await original();

  return {
    ...actual,
    providersIgnoringCheckedAtAtom: (() => state.providers) as never,
    serverEnvironment: {
      ...actual.serverEnvironment,
      deleteScheduledTask: {
        ...actual.serverEnvironment.deleteScheduledTask,
        run: state.remove,
      },
      scheduledTasksLive: (({ environmentId }: { environmentId: string }) =>
        taskList(environmentId)) as never,
      upsertScheduledTask: {
        ...actual.serverEnvironment.upsertScheduledTask,
        run: state.upsert,
        permissionAtom: (id: string | null) => permissions.get(id ?? "")!,
      },
    },
  };
});
vi.mock(import("../../state/threads"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    threadFamilies: { ...actual.threadFamilies, familyAtom: (() => threadFamilyRead) as never },
  };
});
function subscribeToTasks(notify: () => void) {
  taskReaders.add(notify);
  return () => void taskReaders.delete(notify);
}
// Mirrors the real query: a null request (disconnected environment) has no data, and a changed
// list re-renders its readers.
vi.mock(import("../../state/query"), async (original) => ({
  ...(await original()),
  useEnvironmentQuery: ((request: unknown) => {
    const boundThread = useAtomValue(state.boundThreadAtom);
    const tasks = useSyncExternalStore(subscribeToTasks, () => state.tasks);
    return {
      data:
        request === null
          ? null
          : request === threadFamilyRead
            ? {
                snapshotSequence: 1,
                threads: boundThread ? [boundThread] : [],
              }
            : { tasks: state.tasksLoaded ? tasks : [] },
      error: null,
      isPending: false,
      refresh: vi.fn(),
    };
  }) as never,
}));
vi.mock(import("../../state/environments"), async (original) => ({
  ...(await original()),
  useEnvironment: ((id: EnvironmentId) =>
    id === secondaryId ? secondaryEnvironment() : environment()) as never,
}));
vi.mock(import("../../state/entities"), async (original) => ({
  ...(await original()),
  useProjects: (() => [{ id: projectId, environmentId, title: "Project" }]) as never,
  useQuietThreadProjection: (() => null) as never,
}));
vi.mock(import("../../hooks/useSettings"), async (original) => ({
  ...(await original()),
  useEnvironmentSettings: (() => state.settings) as never,
}));

function setupEffortTask() {
  setup();
  const selection = {
    ...task.modelSelection,
    options: [{ id: "reasoningEffort", value: "high" }],
  };
  state.tasks = [{ ...task, threadId: null, modelSelection: selection }];
  state.settings = { ...DEFAULT_UNIFIED_SETTINGS, defaultModelSelection: selection };
  state.providers = Atom.make<ReadonlyArray<ServerProvider>>([
    {
      instanceId: selection.instanceId,
      driver: ProviderDriverKind.make("codex"),
      enabled: true,
      installed: true,
      version: null,
      status: "ready",
      auth: { status: "authenticated" },
      checkedAt: "2026-11-03T00:00:00.000Z",
      models: [
        {
          slug: selection.model,
          name: "GPT-5.4",
          isCustom: false,
          capabilities: createModelCapabilities({
            optionDescriptors: [
              {
                id: "reasoningEffort",
                label: "Reasoning effort",
                type: "select",
                options: [
                  { id: "low", label: "Low", isDefault: true },
                  { id: "high", label: "High" },
                ],
                currentValue: "low",
              },
            ],
          }),
        },
        { slug: "plain", name: "Plain model", isCustom: false, capabilities: null },
        { slug: "gpt-5.5", name: "Bound model", isCustom: false, capabilities: null },
      ],
      skills: [],
      slashCommands: [],
    },
  ]);
  return selection;
}

async function fillTitleAndPrompt() {
  await userEvent.fill(page.getByRole("textbox", { name: "Name" }), "Effort task");
  await userEvent.fill(page.getByRole("textbox", { name: "Prompt", exact: true }), "Review issues");
}

describe("ScheduledTasksSettings", () => {
  it("only deletes a scheduled task after confirmation, including after cancelling", async () => {
    setup();
    await using screen = await render(
      <>
        <ScheduledTasksSettings />
        <ConfirmDialogHost />
      </>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Actions for Review issues" }));
    await userEvent.click(page.getByRole("menuitem", { name: "Delete", exact: true }));
    await expect.element(page.getByRole("alertdialog")).toBeVisible();
    expect(state.remove).not.toHaveBeenCalled();
    await userEvent.click(page.getByRole("button", { name: "Cancel", exact: true }));
    expect(state.remove).not.toHaveBeenCalled();
    await expect
      .element(screen.getByRole("button", { name: "Actions for Review issues" }))
      .toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Actions for Review issues" }));
    await userEvent.click(page.getByRole("menuitem", { name: "Delete", exact: true }));
    await userEvent.click(page.getByRole("button", { name: "Confirm", exact: true }));
    await vi.waitFor(() =>
      expect(state.remove).toHaveBeenCalledExactlyOnceWith(expect.anything(), {
        environmentId,
        input: { id: task.id },
      }),
    );
  });

  it("keeps model options when the same model is reselected on a new task", async () => {
    const selection = setupEffortTask();
    await using screen = await render(<ScheduledTasksSettings />);
    await screen.getByRole("button", { name: "New task" }).click();
    await page.getByRole("combobox", { name: "Workspace" }).click();
    await page.getByRole("option", { name: "Use the project checkout" }).click();
    await fillTitleAndPrompt();
    // bottega: Scheduled tasks share the unified composer model+effort picker trigger.
    await page.getByRole("button", { name: "GPT-5.4, High", exact: true }).click();
    await page.getByRole("option", { name: /GPT-5.4/ }).click();
    await expect
      .element(page.getByRole("slider", { name: "Reasoning effort" }))
      .toHaveAttribute("aria-valuetext", "High");
    await userEvent.keyboard("{Escape}");
    await expect
      .element(page.getByRole("button", { name: "GPT-5.4, High", exact: true }))
      .toBeVisible();
    await page.getByRole("button", { name: "Create task" }).click();
    await vi.waitFor(() =>
      expect(state.upsert).toHaveBeenLastCalledWith(expect.anything(), {
        environmentId,
        input: expect.objectContaining({ modelSelection: selection }),
      }),
    );
  });

  it("saves a changed effort and drops options when switching models", async () => {
    const selection = setupEffortTask();
    await using screen = await render(<ScheduledTasksSettings taskId={task.id} />);
    await fillTitleAndPrompt();
    // bottega: Effort is edited inside the docked composer picker rather than a second trigger button.
    await page.getByRole("button", { name: "GPT-5.4, High", exact: true }).click();
    const effortSlider = page.getByRole("slider", { name: "Reasoning effort" });
    await expect.element(effortSlider).toHaveAttribute("aria-valuetext", "High");
    await userEvent.click(effortSlider);
    await userEvent.keyboard("{ArrowLeft}");
    await expect.element(effortSlider).toHaveAttribute("aria-valuetext", "Low");
    await userEvent.keyboard("{Escape}");
    await expect
      .element(page.getByRole("button", { name: "GPT-5.4, Low", exact: true }))
      .toBeVisible();
    await page.getByRole("button", { name: "Save task" }).click();
    await vi.waitFor(() =>
      expect(state.upsert).toHaveBeenLastCalledWith(expect.anything(), {
        environmentId,
        input: expect.objectContaining({
          modelSelection: {
            ...selection,
            options: expect.arrayContaining([{ id: "reasoningEffort", value: "low" }]),
          },
        }),
      }),
    );

    await screen.rerender(<ScheduledTasksSettings />);
    await screen.rerender(<ScheduledTasksSettings taskId={task.id} />);
    await page.getByRole("button", { name: "GPT-5.4, High", exact: true }).click();
    await page.getByRole("option", { name: /Plain model/ }).click();
    await expect.element(page.getByText("No effort levels")).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect
      .element(page.getByRole("button", { name: "Plain model", exact: true }))
      .toBeVisible();
    await page.getByRole("button", { name: "Save task" }).click();
    await vi.waitFor(() =>
      expect(state.upsert).toHaveBeenLastCalledWith(expect.anything(), {
        environmentId,
        input: expect.objectContaining({
          modelSelection: { instanceId: selection.instanceId, model: "plain" },
        }),
      }),
    );
  });

  it("keeps changes another client saved while the form was open", async () => {
    setupEffortTask();
    await using screen = await render(<ScheduledTasksSettings taskId={task.id} />);
    await userEvent.fill(page.getByRole("textbox", { name: "Name" }), "New title");
    const live = { ...state.tasks[0]!, prompt: "Prompt from another client", enabled: false };
    state.tasks = [live];
    await screen.rerender(
      <ScheduledTasksSettings environmentId={environmentId} taskId={task.id} />,
    );
    // Any task's run sends the whole list again.
    state.tasks = [{ ...live }];
    await screen.rerender(<ScheduledTasksSettings taskId={task.id} />);
    await page.getByRole("button", { name: "Save task" }).click();
    await vi.waitFor(() => expect(state.upsert).toHaveBeenCalledOnce());
    // Fields left out of the request keep their stored value.
    expect({ ...live, ...state.upsert.mock.lastCall?.[1].input }).toMatchObject({
      title: "New title",
      prompt: live.prompt,
      enabled: false,
    });
  });
  it("follows a schedule type another client saved after a look at Once", async () => {
    setupEffortTask();
    const daily = {
      ...state.tasks[0]!,
      schedule: { type: "fixed_time", timeOfDay: "09:00" },
    } as const;
    state.tasks = [daily];
    await using _screen = await render(<ScheduledTasksSettings taskId={task.id} />);
    await page.getByRole("button", { name: "Once", exact: true }).click();
    await page.getByRole("button", { name: "At a time", exact: true }).click();
    const schedule = { type: "interval", everyMs: 7_200_000 } as const;
    await act(() => {
      state.tasks = [{ ...daily, schedule }];
    });
    await userEvent.fill(page.getByRole("textbox", { name: "Name" }), "New title");
    await page.getByRole("button", { name: "Save task" }).click();
    await vi.waitFor(() => expect(state.upsert).toHaveBeenCalledOnce());
    expect(state.upsert.mock.lastCall?.[1].input).toMatchObject({ title: "New title", schedule });
  });
  it("shows loading instead of disconnected while a machine's config is pending", async () => {
    setup();
    state.connected = false;
    await using screen = await render(<ScheduledTasksSettings />);
    for (const phase of ["connecting", "connected"] as const) {
      state.pendingPhase = phase;
      await screen.rerender(<ScheduledTasksSettings key={phase} />);
      await expect
        .element(screen.getByRole("status", { name: "Loading scheduled tasks…" }))
        .toBeVisible();
      await expect.element(screen.getByText("Environment disconnected")).not.toBeInTheDocument();
    }
    state.secondary = true;
    await screen.rerender(<ScheduledTasksSettings key="multi" />);
    await expect.element(screen.getByText(/Not connected/)).not.toBeInTheDocument();
    state.pendingPhase = null;
    await screen.rerender(<ScheduledTasksSettings key="disconnected" />);
    await expect.element(screen.getByText(/Not connected: Laptop/)).toBeVisible();
  });

  it("creates on a permitted secondary and reacts to permission changes", async () => {
    setup();
    state.secondary = true;
    const registry = AtomRegistry.make();
    using _registry = { [Symbol.dispose]: () => registry.dispose() };
    registry.set(permissions.get(environmentId)!, false);
    await using screen = await render(
      <RegistryContext.Provider value={registry}>
        <ScheduledTasksSettings />
      </RegistryContext.Provider>,
    );
    const create = screen.getByRole("button", { name: "New task" });
    await expect.element(create).toBeEnabled();
    await act(() => registry.set(permissions.get(secondaryId)!, false));
    await expect.element(create).toBeDisabled();
    await act(() => registry.set(permissions.get(secondaryId)!, true));
    await expect.element(create).toBeEnabled();
    await create.click();
    await expect.element(page.getByLabelText("Runs on")).toHaveTextContent("Secondary");
  });

  // bottega: Verify bound-thread bidirectional model sync UI, Info popover, and explicit-edit-only saves.
  it("edits a bound thread's model and effort with a clickable sync info popover", async () => {
    const selection = setupEffortTask();
    state.tasks = [{ ...task, threadId: defaultBoundThread.id, modelSelection: selection }];
    state.boundThreadAtom = Atom.make<typeof defaultBoundThread | null>({
      ...defaultBoundThread,
      modelSelection: {
        instanceId: selection.instanceId,
        model: "gpt-5.4",
        options: [{ id: "reasoningEffort", value: "high" }],
      },
    });
    await using _screen = await render(<ScheduledTasksSettings taskId={task.id} />);

    // A single unified composer-style trigger reflects the bound thread's model and effort.
    const modelButton = page.getByRole("button", { name: "GPT-5.4, High", exact: true });
    await expect.element(modelButton).toBeEnabled();
    expect(page.getByRole("button", { name: "High", exact: true }).query()).toBeNull();

    // Clicking the Info icon opens the bidirectional sync popover mentioning the bound thread name.
    const infoButton = page.getByRole("button", { name: "About bound thread model sync" });
    await expect.element(infoButton).toBeVisible();
    await userEvent.click(infoButton);
    await expect.element(page.getByText("Synced with bound thread")).toBeVisible();
    await expect.element(page.getByText(/This task is bound to “Fix login bug”/)).toBeVisible();
    // Dismiss popover before interacting with the model picker.
    await userEvent.keyboard("{Escape}");

    // Change effort in the docked picker and save: upsert opts in to syncing the bound thread model.
    await userEvent.click(modelButton);
    const effortSlider = page.getByRole("slider", { name: "Reasoning effort" });
    await expect.element(effortSlider).toHaveAttribute("aria-valuetext", "High");
    await userEvent.click(effortSlider);
    await userEvent.keyboard("{ArrowLeft}");
    await expect.element(effortSlider).toHaveAttribute("aria-valuetext", "Low");
    await userEvent.keyboard("{Escape}");
    await expect
      .element(page.getByRole("button", { name: "GPT-5.4, Low", exact: true }))
      .toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "Save task" }));
    await vi.waitFor(() =>
      expect(state.upsert).toHaveBeenLastCalledWith(expect.anything(), {
        environmentId,
        input: expect.objectContaining({
          threadId: defaultBoundThread.id,
          syncBoundThreadModel: true,
          modelSelection: {
            instanceId: selection.instanceId,
            model: "gpt-5.4",
            options: expect.arrayContaining([{ id: "reasoningEffort", value: "low" }]),
          },
        }),
      }),
    );
  });

  it("does not sync the bound thread model when saving unrelated task edits", async () => {
    const selection = setupEffortTask();
    state.tasks = [{ ...task, threadId: defaultBoundThread.id, modelSelection: selection }];
    state.boundThreadAtom = Atom.make<typeof defaultBoundThread | null>({
      ...defaultBoundThread,
      modelSelection: { instanceId: selection.instanceId, model: "gpt-5.5" },
    });
    await using _screen = await render(<ScheduledTasksSettings taskId={task.id} />);

    await expect
      .element(page.getByRole("button", { name: "Bound model", exact: true }))
      .toBeVisible();
    await userEvent.fill(page.getByRole("textbox", { name: "Name" }), "Updated title only");
    await userEvent.click(page.getByRole("button", { name: "Save task" }));
    await vi.waitFor(() => expect(state.upsert).toHaveBeenCalledTimes(1));
    const savedInput = state.upsert.mock.calls[0]?.[1]?.input as Record<string, unknown>;
    expect(savedInput.syncBoundThreadModel).toBeUndefined();
  });

  it("blocks saving when a bound thread becomes archived after a model edit until the edit is discarded", async () => {
    const selection = setupEffortTask();
    state.tasks = [{ ...task, threadId: defaultBoundThread.id, modelSelection: selection }];
    const initialBoundThread = {
      ...defaultBoundThread,
      modelSelection: {
        instanceId: selection.instanceId,
        model: "gpt-5.4",
        options: [{ id: "reasoningEffort", value: "high" }],
      },
    };
    state.boundThreadAtom = Atom.make<typeof defaultBoundThread | null>(initialBoundThread);
    const registry = AtomRegistry.make();
    using _registry = { [Symbol.dispose]: () => registry.dispose() };
    await using _screen = await render(
      <RegistryContext.Provider value={registry}>
        <ScheduledTasksSettings taskId={task.id} />
      </RegistryContext.Provider>,
    );

    await userEvent.click(page.getByRole("button", { name: "GPT-5.4, High", exact: true }));
    await userEvent.click(page.getByRole("option", { name: /Bound model/ }));
    await userEvent.keyboard("{Escape}");

    // Thread archives before Save: pending edit blocks Save instead of being silently dropped.
    await act(() =>
      registry.set(state.boundThreadAtom, {
        ...initialBoundThread,
        archivedAt: "2026-09-18T00:00:00.000Z",
      }),
    );

    await expect.element(page.getByRole("button", { name: "Save task" })).toBeDisabled();
    await expect
      .element(page.getByText("This thread is archived. Unarchive it to change its model."))
      .toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "Discard model change" }));
    await expect.element(page.getByRole("button", { name: "Save task" })).toBeEnabled();
    await userEvent.click(page.getByRole("button", { name: "Save task" }));
    await vi.waitFor(() => expect(state.upsert).toHaveBeenCalledTimes(1));
    const savedInput = state.upsert.mock.calls[0]?.[1]?.input as Record<string, unknown>;
    expect(savedInput.syncBoundThreadModel).toBeUndefined();
  });

  it("keeps bound model editing read-only on older servers without scheduledTaskBoundModelSync", async () => {
    const selection = setupEffortTask();
    state.boundModelSyncCapability = false;
    state.tasks = [{ ...task, threadId: defaultBoundThread.id, modelSelection: selection }];
    state.boundThreadAtom = Atom.make<typeof defaultBoundThread | null>({
      ...defaultBoundThread,
      modelSelection: { instanceId: selection.instanceId, model: "gpt-5.4" },
    });
    await using _screen = await render(<ScheduledTasksSettings taskId={task.id} />);

    await expect
      .element(page.getByRole("button", { name: "GPT-5.4, Low", exact: true }))
      .toBeDisabled();
    await expect
      .element(page.getByText("Update this environment to change a bound thread's model here."))
      .toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "Save task" }));
    await vi.waitFor(() => expect(state.upsert).toHaveBeenCalledTimes(1));
    const savedInput = state.upsert.mock.calls[0]?.[1]?.input as Record<string, unknown>;
    expect(savedInput.syncBoundThreadModel).toBeUndefined();
  });

  it("applies the composer implicit Fast-off default and preserves unrelated explicit composer drafts", async () => {
    const selection = setupEffortTask();
    const fastProvider = state.providers;
    state.providers = Atom.make<ReadonlyArray<ServerProvider>>([
      {
        ...AtomRegistry.make().get(fastProvider)[0]!,
        models: [
          {
            slug: selection.model,
            name: "GPT-5.4",
            isCustom: false,
            capabilities: createModelCapabilities({
              optionDescriptors: [
                {
                  id: "reasoningEffort",
                  label: "Reasoning effort",
                  type: "select",
                  options: [
                    { id: "low", label: "Low", isDefault: true },
                    { id: "high", label: "High" },
                  ],
                  currentValue: "low",
                },
                {
                  id: "fastMode",
                  label: "Fast",
                  type: "boolean",
                  currentValue: true,
                },
              ],
            }),
          },
        ],
      },
    ]);
    state.tasks = [{ ...task, threadId: defaultBoundThread.id, modelSelection: selection }];
    state.boundThreadAtom = Atom.make<typeof defaultBoundThread | null>({
      ...defaultBoundThread,
      modelSelection: {
        instanceId: selection.instanceId,
        model: "gpt-5.4",
        options: [{ id: "reasoningEffort", value: "high" }],
      },
    });
    const threadRef = scopeThreadRef(environmentId, defaultBoundThread.id);
    const unrelatedPick = {
      instanceId: ProviderInstanceId.make("claudeAgent"),
      model: "claude-sonnet-4-6",
    };
    useComposerDraftStore.getState().setModelSelection(threadRef, unrelatedPick, {
      explicit: true,
      replaceOptions: true,
    });

    await using _screen = await render(<ScheduledTasksSettings taskId={task.id} />);
    await userEvent.click(page.getByRole("button", { name: "GPT-5.4, High", exact: true }));
    const effortSlider = page.getByRole("slider", { name: "Reasoning effort" });
    await userEvent.click(effortSlider);
    await userEvent.keyboard("{ArrowLeft}");
    await userEvent.keyboard("{Escape}");
    await userEvent.click(page.getByRole("button", { name: "Save task" }));

    await vi.waitFor(() =>
      expect(state.upsert).toHaveBeenLastCalledWith(expect.anything(), {
        environmentId,
        input: expect.objectContaining({
          syncBoundThreadModel: true,
          modelSelection: {
            instanceId: selection.instanceId,
            model: "gpt-5.4",
            options: [
              { id: "reasoningEffort", value: "low" },
              { id: "fastMode", value: false },
            ],
          },
        }),
      }),
    );
    const remainingDraft =
      useComposerDraftStore.getState().draftsByThreadKey[scopedThreadKey(threadRef)];
    expect(remainingDraft?.activeProvider).toBe("claudeAgent");
    expect(remainingDraft?.modelSelectionByProvider[unrelatedPick.instanceId]).toEqual(
      unrelatedPick,
    );
  });

  it("disables bound model editing when the client lacks operate permission", async () => {
    const selection = setupEffortTask();
    state.tasks = [{ ...task, threadId: defaultBoundThread.id, modelSelection: selection }];
    state.boundThreadAtom = Atom.make<typeof defaultBoundThread | null>({
      ...defaultBoundThread,
      modelSelection: {
        instanceId: selection.instanceId,
        model: "gpt-5.4",
        options: [{ id: "reasoningEffort", value: "high" }],
      },
    });
    const registry = AtomRegistry.make();
    using _registry = { [Symbol.dispose]: () => registry.dispose() };
    registry.set(permissions.get(environmentId)!, false);
    await using _screen = await render(
      <RegistryContext.Provider value={registry}>
        <ScheduledTasksSettings taskId={task.id} />
      </RegistryContext.Provider>,
    );

    await expect
      .element(page.getByRole("button", { name: "GPT-5.4, High", exact: true }))
      .toBeDisabled();
    await expect
      .element(page.getByText("You don't have permission to change this thread's model."))
      .toBeVisible();
    await expect
      .element(page.getByRole("button", { name: "About bound thread model sync" }))
      .toBeEnabled();
  });
});
