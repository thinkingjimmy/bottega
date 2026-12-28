import { RegistryContext } from "@effect/atom-react";
import {
  EnvironmentId,
  ProjectId,
  ScheduledTaskId,
  ThreadId,
} from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ScheduledTask } from "@t3tools/contracts/scheduledTask";
import * as Atom from "effect/reactivity/Atom";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

const { Children, mocks } = vi.hoisted(() => ({
  Children: ({ children }: { children?: ReactNode }) => children,
  mocks: {
    upsert: vi.fn(),
    navigate: vi.fn(),
    composerDraftSelection: undefined as ScheduledTask["modelSelection"] | undefined,
    releaseComposerDraftModelSelection: vi.fn(),
    alert: vi.fn(),
    tasks: [] as ScheduledTask[],
    serverConfig: null as {
      readonly providers: ReadonlyArray<unknown>;
      readonly environment: {
        readonly platform: { readonly machine: "laptop" };
        readonly capabilities: Record<string, boolean>;
      };
    } | null,
    boundThread: null as {
      readonly id: ThreadId;
      readonly title: string;
      readonly modelSelection: ScheduledTask["modelSelection"];
      readonly archivedAt?: string | null;
    } | null,
    timePicker: null as {
      value: Date;
      onValueChange: (event: unknown, selected: Date) => void;
    } | null,
  },
}));
vi.mock("react-native", () => ({
  Platform: { OS: "ios" },
  StyleSheet: { hairlineWidth: 0.5 },
  View: Children,
  TextInput: () => null,
  Pressable: ({
    children,
    onPress,
    disabled,
    accessibilityLabel,
  }: {
    children?: ReactNode;
    onPress: () => void;
    disabled?: boolean;
    accessibilityLabel?: string;
  }) => (
    <button
      aria-label={accessibilityLabel}
      disabled={disabled}
      onClick={() => {
        if (!disabled) onPress();
      }}
    >
      {children}
    </button>
  ),
}));
vi.mock("@react-navigation/native", () => ({
  useNavigation: () => ({ isFocused: () => false, navigate: mocks.navigate }),
  usePreventRemove: () => {},
}));
vi.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
vi.mock("@expo/ui/community/datetime-picker", () => ({
  DateTimePicker: (props: NonNullable<typeof mocks.timePicker>) => {
    mocks.timePicker = props;
    return null;
  },
}));
vi.mock("../../components/ui/Dialog", () => ({ alert: mocks.alert }));
vi.mock("../../components/ui/AppText", () => ({ AppText: Children }));
vi.mock("../../components/ui/AppSymbol", () => ({ SymbolView: () => null }));
vi.mock("../../components/EnvironmentMachineSymbol", () => ({
  EnvironmentMachineSymbol: () => null,
  ENVIRONMENT_MACHINE_SYMBOLS: {},
}));
vi.mock("../../components/ui/Menu", () => ({
  Menu: ({
    actions,
    onPressAction,
  }: {
    actions: readonly { id: string; title: string }[];
    onPressAction: (event: { nativeEvent: { event: string } }) => void;
  }) =>
    actions.map(({ id, title }) => (
      <button key={id} onClick={() => onPressAction({ nativeEvent: { event: id } })}>
        Select {title}
      </button>
    )),
}));
vi.mock("../../components/ui/ScreenScrollView", () => ({ ScreenScrollView: Children }));
vi.mock("./components/SettingsScreen", () => ({ SettingsScreen: Children }));
vi.mock("./components/SettingsSection", () => ({ SettingsSection: Children }));
vi.mock("./components/SettingsEnvironmentFilterHeader", () => ({
  useSettingsEnvironmentMenu: () => null,
}));
vi.mock("./components/ScheduledTaskPromptField", () => ({ ScheduledTaskPromptField: () => null }));
vi.mock("../layout/workspace/useSelectWorkspaceDetail", () => ({
  useSelectWorkspaceDetail: () => vi.fn(),
}));
vi.mock("../../state/threads", () => ({
  threadFamilies: { familyAtom: () => "thread-family" },
  environmentThreadDetails: { quietThreadAtom: () => Atom.make(null) },
}));
vi.mock("../../state/use-composer-drafts", () => ({
  getComposerDraftSnapshot: () => ({
    text: "",
    attachments: [],
    modelSelection: mocks.composerDraftSelection,
  }),
  releaseComposerDraftModelSelection: mocks.releaseComposerDraftModelSelection,
}));
vi.mock("../../lib/copyTextWithHaptic", () => ({ tryCopyTextWithHaptic: vi.fn() }));
vi.mock("../voice-input/useVoiceInputController", () => ({
  useVoiceInputController: () => ({ blocksSubmission: false }),
}));
vi.mock("../../components/ui/Button", () => ({
  Button: ({
    label,
    disabled,
    onPress,
  }: {
    label: string;
    disabled?: boolean;
    onPress: () => void;
  }) => (
    <button
      disabled={disabled}
      onClick={() => {
        if (!disabled) onPress();
      }}
    >
      {label}
    </button>
  ),
}));
vi.mock("../../components/ui/SegmentedControl", () => ({
  SegmentedControl: ({
    options,
    onSelect,
  }: {
    options: readonly { value: string; label: string }[];
    onSelect: (value: string) => void;
  }) =>
    options.map(({ value, label }) => (
      <button key={value} onClick={() => onSelect(value)}>
        {label}
      </button>
    )),
}));
vi.mock("../../components/ui/ThemedSwitch", () => ({
  ThemedSwitch: ({
    value,
    onValueChange,
  }: {
    value: boolean;
    onValueChange: (value: boolean) => void;
  }) => <button onClick={() => onValueChange(!value)}>Toggle enabled</button>,
}));
vi.mock("../../state/entities", () => ({
  useProjects: () => [
    { environmentId: "environment", id: "project", title: "Project" },
    { environmentId: "target", id: "target-project", title: "Target project" },
  ],
  useServerConfigs: () => new Map(),
  useEnvironmentServerConfig: () => mocks.serverConfig,
  useQuietThreadShell: () => mocks.boundThread,
  useThreadShell: () => mocks.boundThread,
}));
vi.mock("./settings-environment-filter", () => ({
  useSettingsEnvironmentFilter: () => ({
    selectedTargets: [{ environmentId: "environment", label: "Environment" }],
    availableTargets: [
      { environmentId: "environment", label: "Environment" },
      { environmentId: "target", label: "Target" },
    ],
    selectedProjectKey: null,
    projectGroups: [],
  }),
}));
vi.mock("../../lib/modelOptions", () => ({
  buildModelOptions: () => [],
  groupByProvider: () => [],
  serverConfigForCwd: (config: unknown) => config,
  withStoredThreadModelOptions: (option: { selection: unknown }) => option.selection,
  resolveDefaultableModelSelection: () => null,
  resolveNewTaskModelSelection: () => null,
}));
vi.mock("../../state/session", () => ({
  readEnvironmentScope: () => true,
  usePreparedConnection: () => ({ _tag: "None" }),
}));
vi.mock("../../state/server", () => ({
  serverEnvironment: {
    scheduledTasksLive: () => ({}),
    upsertScheduledTask: { permissionAtom: () => Atom.make(true) },
  },
}));
vi.mock("../../state/query", () => ({
  useEnvironmentQuery: () => ({ data: { tasks: mocks.tasks, threads: [] } }),
}));
vi.mock("../../state/use-atom-command", () => ({
  useAtomCommand: () => mocks.upsert,
}));
vi.mock("../../state/queries", () => ({
  usePaginatedBranches: () => ({ refs: [], data: null, error: null }),
}));

import { appAtomRegistry } from "../../state/atom-registry";
import { editDraft } from "./scheduledTaskDraft";
import {
  scheduledTaskEditorSessionAtom,
  startScheduledTaskEditor,
} from "./scheduled-task-editor-state";
import { SettingsScheduledTaskEditRouteScreen } from "./SettingsScheduledTasksRouteScreen";

let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  root = createRoot(container);
  mocks.alert.mockReset();
  mocks.upsert.mockReset();
  mocks.navigate.mockReset();
  mocks.composerDraftSelection = undefined;
  mocks.releaseComposerDraftModelSelection.mockReset();
  mocks.serverConfig = {
    providers: [],
    environment: {
      platform: { machine: "laptop" },
      capabilities: { scheduledTaskBoundModelSync: true },
    },
  };
  mocks.boundThread = null;
  mocks.timePicker = null;
  mocks.upsert.mockResolvedValue({ _tag: "Success" });
  const task: ScheduledTask = {
    id: ScheduledTaskId.make("task"),
    title: "Task",
    prompt: "Prompt",
    enabled: true,
    schedule: { type: "fixed_time", timeOfDay: "05:00" },
    projectId: ProjectId.make("project"),
    threadId: null,
    sendMode: "queue",
    workspaceStrategy: { type: "root" },
    modelSelection: {
      instanceId: ProviderInstanceId.make("codex"),
      model: "model",
    },
    runtimeMode: "full-access",
    interactionMode: "default",
    createdBy: "user",
    creationSource: "mobile",
    createdAt: "2026-10-22T00:00:00.000Z",
    updatedAt: "2026-10-22T00:00:00.000Z",
    nextRunAt: null,
    lastRunAt: null,
    lastRunStatus: "never",
    lastRunError: null,
    runCount: 0,
  };
  mocks.tasks = [task];
  const draft = editDraft(task);
  startScheduledTaskEditor({
    environmentId: EnvironmentId.make("environment"),
    environmentLabel: "Environment",
    draft: { ...draft, schedule: { ...draft.schedule, intervalMinutes: "60" } },
  });
  act(() =>
    root.render(
      <RegistryContext.Provider value={appAtomRegistry}>
        <SettingsScheduledTaskEditRouteScreen />
      </RegistryContext.Provider>,
    ),
  );
});
afterEach(() => {
  act(() => root.unmount());
  appAtomRegistry.set(scheduledTaskEditorSessionAtom, null);
});
function button(label: string) {
  const element = Array.from(container.querySelectorAll("button")).find(
    (button) => button.textContent === label,
  );
  if (!element) throw new Error(`Missing button: ${label}`);
  return element;
}
describe("scheduled task batched edits", () => {
  it("submits the selected interval when saved before React commits", async () => {
    await act(async () => {
      button("Interval").click();
      button("Save changes").click();
    });
    expect(mocks.alert).not.toHaveBeenCalled();
    expect(mocks.upsert).toHaveBeenCalledExactlyOnceWith({
      environmentId: "environment",
      input: expect.objectContaining({
        id: "task",
        requireExisting: true,
        schedule: { type: "interval", everyMs: 3_600_000 },
      }),
    });
  });
  it("keeps changes another client saved while the form was open", async () => {
    const live = { ...mocks.tasks[0]!, prompt: "Prompt from another client", enabled: false };
    mocks.tasks = [live];
    await act(async () => button("Interval").click());
    await act(async () => button("Save changes").click());
    expect(mocks.upsert).toHaveBeenCalledOnce();
    // Fields left out of the request keep their stored value.
    expect({ ...live, ...mocks.upsert.mock.lastCall?.[0].input }).toMatchObject({
      schedule: { type: "interval", everyMs: 3_600_000 },
      prompt: live.prompt,
      enabled: false,
    });
  });
  it("keeps a fixed time on a DST spring-forward day in the phone's zone", () => {
    const editor = appAtomRegistry.get(scheduledTaskEditorSessionAtom)?.current;
    if (!editor) throw new Error("Missing editor");
    const previousZone = process.env.TZ;
    process.env.TZ = "America/New_York";
    vi.useFakeTimers({ toFake: ["Date"] });
    // 02:00 to 02:59 does not exist in New York on this day.
    vi.setSystemTime(new Date("2026-03-08T12:00:00-04:00"));
    try {
      act(() =>
        startScheduledTaskEditor({
          ...editor,
          draft: { ...editor.draft, schedule: { ...editor.draft.schedule, timeOfDay: "02:30" } },
        }),
      );
      const timeRow = Array.from(container.querySelectorAll("button")).find((element) =>
        element.textContent?.startsWith("Time"),
      );
      if (!timeRow) throw new Error("Missing time row");
      const label = timeRow.textContent;
      act(() => timeRow.click());
      const picker = mocks.timePicker;
      if (!picker) throw new Error("Missing time picker");
      // Native pickers keep the value's date and set the chosen local hour and minute.
      const picked = new Date(picker.value);
      picked.setHours(2, 30);
      act(() => picker.onValueChange({}, picked));
      expect({
        label,
        pickerTime: [picker.value.getHours(), picker.value.getMinutes()],
        saved: appAtomRegistry.get(scheduledTaskEditorSessionAtom)?.current?.draft.schedule
          .timeOfDay,
      }).toEqual({
        label: `Time${new Date(Date.UTC(2000, 0, 1, 2, 30)).toLocaleTimeString([], {
          hour: "numeric",
          minute: "2-digit",
          timeZone: "UTC",
        })}`,
        pickerTime: [2, 30],
        saved: "02:30",
      });
    } finally {
      vi.useRealTimers();
      if (previousZone === undefined) delete process.env.TZ;
      else process.env.TZ = previousZone;
    }
  });

  // bottega: Verify mobile bound-thread model sync row, dirty-state persistence, pending-edit guard, and older-server lock.
  it("enables the bound model row and skips sync on untouched saves", async () => {
    const threadId = ThreadId.make("bound-thread");
    const boundTask: ScheduledTask = {
      ...mocks.tasks[0]!,
      threadId,
      threadMode: "continue",
      modelSelection: { instanceId: ProviderInstanceId.make("codex"), model: "gpt-5.4" },
    };
    mocks.tasks = [boundTask];
    mocks.boundThread = {
      id: threadId,
      title: "Fix login bug",
      modelSelection: { instanceId: ProviderInstanceId.make("codex"), model: "gpt-5.4" },
    };
    act(() =>
      startScheduledTaskEditor({
        environmentId: EnvironmentId.make("environment"),
        environmentLabel: "Environment",
        draft: editDraft(boundTask),
      }),
    );

    const modelRow = container.querySelector('button[aria-label^="Model,"]') as HTMLButtonElement;
    expect(modelRow.disabled).toBe(false);
    const infoButton = container.querySelector(
      'button[aria-label="About bound thread model sync"]',
    ) as HTMLButtonElement;
    expect(infoButton).toBeTruthy();

    await act(async () => {
      button("Save changes").click();
    });
    const untouchedInput = mocks.upsert.mock.calls[0]?.[0]?.input as Record<string, unknown>;
    expect(untouchedInput.syncBoundThreadModel).toBeUndefined();
  });

  it("syncs explicit bound-thread model edits on save", async () => {
    const threadId = ThreadId.make("bound-thread");
    const boundTask: ScheduledTask = {
      ...mocks.tasks[0]!,
      threadId,
      threadMode: "continue",
      modelSelection: { instanceId: ProviderInstanceId.make("codex"), model: "gpt-5.4" },
    };
    mocks.tasks = [boundTask];
    mocks.boundThread = {
      id: threadId,
      title: "Fix login bug",
      modelSelection: { instanceId: ProviderInstanceId.make("codex"), model: "gpt-5.4" },
    };
    const nextSelection = {
      instanceId: ProviderInstanceId.make("codex"),
      model: "gpt-5.5",
      options: [{ id: "reasoningEffort", value: "low" }],
    };
    act(() =>
      startScheduledTaskEditor({
        environmentId: EnvironmentId.make("environment"),
        environmentLabel: "Environment",
        draft: {
          ...editDraft(boundTask),
          boundModelOverride: { threadId, selection: nextSelection },
        },
      }),
    );
    await act(async () => {
      button("Save changes").click();
    });
    expect(mocks.upsert).toHaveBeenCalledExactlyOnceWith({
      environmentId: "environment",
      input: expect.objectContaining({
        threadId,
        syncBoundThreadModel: true,
        modelSelection: nextSelection,
      }),
    });
  });

  it("blocks pending bound edits when archived until discarded and keeps older servers read-only", async () => {
    const threadId = ThreadId.make("bound-thread");
    const boundTask: ScheduledTask = {
      ...mocks.tasks[0]!,
      threadId,
      threadMode: "continue",
      modelSelection: { instanceId: ProviderInstanceId.make("codex"), model: "gpt-5.4" },
    };
    mocks.tasks = [boundTask];
    mocks.boundThread = {
      id: threadId,
      title: "Archived thread",
      archivedAt: "2026-10-22T00:00:00.000Z",
      modelSelection: { instanceId: ProviderInstanceId.make("codex"), model: "gpt-5.4" },
    };
    act(() =>
      startScheduledTaskEditor({
        environmentId: EnvironmentId.make("environment"),
        environmentLabel: "Environment",
        draft: {
          ...editDraft(boundTask),
          boundModelOverride: {
            threadId,
            selection: { instanceId: ProviderInstanceId.make("codex"), model: "gpt-5.5" },
          },
        },
      }),
    );
    expect(button("Save changes").disabled).toBe(true);
    expect(container.textContent).toContain(
      "This thread is archived. Unarchive it to change its model.",
    );

    // Discarding the pending model edit unblocks saving unrelated task fields.
    act(() => button("Discard model change").click());
    expect(button("Save changes").disabled).toBe(false);

    // Older servers without scheduledTaskBoundModelSync keep the bound model row read-only.
    mocks.serverConfig = {
      providers: [],
      environment: { platform: { machine: "laptop" }, capabilities: {} },
    };
    mocks.boundThread = {
      id: threadId,
      title: "Live thread",
      archivedAt: null,
      modelSelection: { instanceId: ProviderInstanceId.make("codex"), model: "gpt-5.4" },
    };
    act(() =>
      startScheduledTaskEditor({
        environmentId: EnvironmentId.make("environment"),
        environmentLabel: "Environment",
        draft: editDraft(boundTask),
      }),
    );
    const olderServerRow = container.querySelector(
      'button[aria-label^="Model,"]',
    ) as HTMLButtonElement;
    expect(olderServerRow.disabled).toBe(true);
    expect(container.textContent).toContain(
      "Update this environment to change a bound thread's model here.",
    );
  });
});
