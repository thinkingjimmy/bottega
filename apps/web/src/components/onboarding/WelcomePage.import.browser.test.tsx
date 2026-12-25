import { RegistryContext } from "@effect/atom-react";
import type { AgentSessionProjectCandidate } from "@t3tools/contracts/agentSessions";
import {
  AuthOrchestrationOperateScope,
  AuthOrchestrationReadScope,
  // bottega: Onboarding can start Antigravity's managed setup.
  AuthProvidersManageScope,
  AuthTerminalOperateScope,
  type AuthEnvironmentScope,
  type AuthSessionState,
} from "@t3tools/contracts/auth";
import { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { EnvironmentCloudLinkStateResult } from "@t3tools/contracts/environmentHttp";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProvider } from "@t3tools/contracts/server";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { expect, it, vi } from "vite-plus/test";
// bottega: Exercise setup in a short tile.
import { page } from "vite-plus/test/browser";

import "~/index.css";
import { act, render } from "../../../test/render";

type SessionResult = AsyncResult.AsyncResult<AuthSessionState, Error>;
type Project = { id: ProjectId; environmentId: EnvironmentId; workspaceRoot: string };
type CreateProjectInput = {
  environmentId: EnvironmentId;
  input: { projectId: ProjectId; workspaceRoot: string };
};
const state = vi.hoisted(() => ({
  sessions: new Map<string, unknown>(),
  projects: null as unknown,
  providers: null as unknown,
  config: null as unknown,
  candidates: null as unknown,
  createProject: vi.fn(),
  mutateProviderInstance: vi.fn(),
  importThreads: vi.fn(),
  refreshProviders: vi.fn(),
  completeOnboarding: vi.fn(),
  onDone: vi.fn(),
  scan: vi.fn(),
  refreshScan: vi.fn(),
  waitForProject: vi.fn(),
  cloud: false,
  auth: { isLoaded: true, isSignedIn: false, userId: null as string | null },
  linkState: null as unknown,
  linkError: null as string | null,
  refreshLinkState: vi.fn(),
  scanError: null as string | null,
  scanPending: false,
  runningTerminalIds: null as unknown,
  openTerminal: vi.fn(),
  writeTerminal: vi.fn(),
  closeTerminal: vi.fn(),
  showOnboardingPhone: false,
  connectionPhase: "connected" as string,
  hideHistoryImport: false,
}));

vi.mock(import("@t3tools/client-runtime/state/session"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    createEnvironmentSessionAtoms: ((runtime: never) => ({
      ...actual.createEnvironmentSessionAtoms(runtime),
      sessionStateAtom: (id: EnvironmentId) => state.sessions.get(id),
    })) as never,
  };
});
// Bottega hides the phone during setup; the phone test turns it back on to keep its flow covered.
vi.mock(import("@t3tools/shared/bottegaFeatures"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    isHidden: (feature: string) => {
      if (feature === "onboarding-phone") return !state.showOnboardingPhone;
      if (feature === "history-import") return state.hideHistoryImport;
      return actual.isHidden(feature);
    },
  };
});
vi.mock(import("../../cloud/publicConfig"), async (original) => ({
  ...(await original()),
  hasCloudPublicConfig: () => state.cloud,
}));
vi.mock(import("@clerk/react"), async (original) => ({
  ...(await original()),
  useAuth: (() => state.auth) as never,
}));
vi.mock(import("../clerk/clerkLoadFailure"), async (original) => ({
  ...(await original()),
  useClerkLoadFailed: () => false,
}));
vi.mock(import("../clerk/useT3ConnectAuthPrompt"), async (original) => ({
  ...(await original()),
  useT3ConnectAuthPrompt: (() => ({ openAuthPrompt: () => {} })) as never,
}));
vi.mock(import("../../cloud/cloudLinkState"), async (original) => {
  const { useAtomValue } = await import("@effect/atom-react");
  return {
    ...(await original()),
    useCloudLinkState: (() => ({
      data: useAtomValue(state.linkState as Atom.Atom<EnvironmentCloudLinkStateResult | null>),
      error: state.linkError,
      isPending: false,
      refresh: state.refreshLinkState,
    })) as never,
  };
});
vi.mock(import("../../onboarding/firstRun"), async (original) => ({
  ...(await original()),
  completeOnboarding: state.completeOnboarding,
}));
vi.mock(import("../../state/environments"), async (original) => ({
  ...(await original()),
  useEnvironmentIdentities: (() => [{ environmentId: "primary", label: "primary" }]) as never,
  usePrimaryEnvironmentId: (() => "primary") as never,
  useEnvironment: (() => ({ connection: { phase: state.connectionPhase } })) as never,
}));
vi.mock(import("../../state/server"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    environmentProvidersIgnoringCheckedAtAtom: (() => state.providers) as never,
    serverEnvironment: {
      ...actual.serverEnvironment,
      providersValueAtom: (() => state.providers) as never,
      configValueAtom: (() => state.config) as never,
      refreshProviders: "refreshProviders" as never,
    },
  };
});
vi.mock(import("../../state/entities"), async (original) => {
  const { useAtomValue } = await import("@effect/atom-react");
  return {
    ...(await original()),
    useProjects: (() => useAtomValue(state.projects as Atom.Atom<Project[]>)) as never,
    readProjects: (() => appAtomRegistry.get(state.projects as Atom.Atom<Project[]>)) as never,
    waitForProject: ((ref: unknown) => state.waitForProject(ref)) as never,
  };
});
vi.mock(import("../../state/projects"), async (original) => ({
  ...(await original()),
  projectEnvironment: { create: "createProject" } as never,
}));
vi.mock(import("../../state/agentSessions"), async (original) => ({
  ...(await original()),
  agentSessionImport: "importThreads" as never,
}));
vi.mock(import("../../onboarding/useProjectScans"), async (original) => {
  const { useAtomValue } = await import("@effect/atom-react");
  return {
    ...(await original()),
    useProjectScans: (ids: readonly EnvironmentId[]) => {
      const candidates = useAtomValue(
        state.candidates as Atom.Atom<AgentSessionProjectCandidate[]>,
      );
      return ids.map((environmentId) => {
        state.scan({ environmentId });
        return {
          environmentId,
          data: (state.scanPending ? null : { candidates, truncated: false }) as never,
          isPending: state.scanPending,
          error: state.scanError,
          refresh: state.refreshScan,
        };
      });
    },
  };
});
vi.mock(import("../../state/terminal"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    terminalEnvironment: {
      ...actual.terminalEnvironment,
      open: "openTerminal",
      write: "writeTerminal",
      close: "closeTerminal",
    } as never,
  };
});
vi.mock(import("../../state/terminalSessions"), async (original) => {
  const { useAtomValue } = await import("@effect/atom-react");
  return {
    ...(await original()),
    useThreadRunningTerminalIds: (() =>
      useAtomValue(state.runningTerminalIds as Atom.Atom<ReadonlyArray<string>>)) as never,
  };
});
vi.mock(import("../ThreadTerminalDrawer"), async (original) => ({
  ...(await original()),
  TerminalViewport: () => <div />,
}));
vi.mock(import("../../state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: ((
    command:
      | "createProject"
      | "importThreads"
      | "refreshProviders"
      | "openTerminal"
      | "writeTerminal"
      | "closeTerminal",
  ) => (typeof command === "string" ? state[command] : state.mutateProviderInstance)) as never,
}));

import { welcomeImportSelectionKey } from "../../onboarding/welcomeState";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { WelcomePage } from "./WelcomePage";

const primaryId = EnvironmentId.make("primary");
const readyClaude: ServerProvider = {
  instanceId: ProviderInstanceId.make("claudeAgent"),
  driver: ProviderDriverKind.make("claudeAgent"),
  enabled: true,
  installed: true,
  version: "1.0.0",
  status: "ready",
  auth: { status: "authenticated" },
  checkedAt: "2026-01-01T00:00:00.000Z",
  models: [],
  slashCommands: [],
  skills: [],
};

function session(scopes: ReadonlyArray<AuthEnvironmentScope>): AuthSessionState {
  return {
    authenticated: true,
    scopes: [AuthOrchestrationReadScope, ...scopes],
    auth: {
      policy: "remote-reachable",
      bootstrapMethods: ["one-time-token"],
      sessionMethods: ["bearer-access-token"],
      sessionCookieName: "t3_session",
    },
  };
}

function sessionAtom(environmentId: EnvironmentId) {
  return state.sessions.get(environmentId) as Atom.Writable<SessionResult>;
}

function projectsAtom() {
  return state.projects as Atom.Writable<ReadonlyArray<Project>>;
}

function candidatesAtom() {
  return state.candidates as Atom.Writable<ReadonlyArray<AgentSessionProjectCandidate>>;
}

function setGrant(environmentId: EnvironmentId, allowed: boolean) {
  appAtomRegistry.set(
    sessionAtom(environmentId),
    AsyncResult.success(session(allowed ? [AuthOrchestrationOperateScope] : [])),
  );
}

// Default selection only picks recently active projects, so pin "now".
const NOW = Date.parse("2026-01-01T00:00:00.000Z");

function candidate(
  path: string,
  overrides: Partial<AgentSessionProjectCandidate> = {},
): AgentSessionProjectCandidate {
  return {
    path,
    title: path.split("/").at(-1)!,
    sources: ["codex"],
    threadCount: 10,
    lastActiveAt: new Date(NOW - 60_000).toISOString(),
    alreadyImported: false,
    ...overrides,
  };
}

function recordProject({ environmentId, input }: CreateProjectInput) {
  appAtomRegistry.set(projectsAtom(), [
    ...appAtomRegistry.get(projectsAtom()),
    { id: input.projectId, environmentId, workspaceRoot: input.workspaceRoot },
  ]);
  return AsyncResult.success(undefined);
}

// Resolves once the project reaches the mocked projects atom; the real helper's timeout is
// replaced per test with a rejection.
function waitForRecordedProject(ref: { environmentId: EnvironmentId; projectId: string }) {
  const find = () =>
    appAtomRegistry
      .get(projectsAtom())
      .find(
        (project) => project.id === ref.projectId && project.environmentId === ref.environmentId,
      );
  return new Promise<Project>((resolve) => {
    const current = find();
    if (current) return resolve(current);
    const unsubscribe = appAtomRegistry.subscribe(projectsAtom(), () => {
      const project = find();
      if (!project) return;
      unsubscribe();
      resolve(project);
    });
  });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((complete) => {
    resolve = complete;
  });
  return { promise, resolve };
}

function pageText() {
  return document.body.textContent ?? "";
}

function button(label: string) {
  const found = [...document.querySelectorAll("button")].find(
    (element) => element.textContent?.trim() === label,
  );
  if (!found) throw new Error(`Missing button: ${label}`);
  return found;
}

async function click(label: string) {
  const target = button(label);
  expect(target.disabled).toBe(false);
  await act(async () => target.click());
}

// Setup opens on the agents step; the import controls are on the projects step.
// Bottega asks before reading agent history, so the scan starts at Import my projects.
async function toProjects() {
  await click("Continue");
  if (pageText().includes("Import my projects")) await click("Import my projects");
}

async function mountWelcome() {
  return render(
    <RegistryContext.Provider value={appAtomRegistry}>
      <WelcomePage environmentId={primaryId} onDone={state.onDone} />
    </RegistryContext.Provider>,
  );
}

// The mocked modules read `state`, so every test starts by replacing all of it.
// Returns the clock spy so each test can `using` it; the spy would otherwise outlive the test.
function setup() {
  const now = vi.spyOn(Date, "now").mockReturnValue(NOW);
  state.sessions.clear();
  for (const id of [primaryId]) {
    state.sessions.set(
      id,
      Atom.make<SessionResult>(AsyncResult.success(session([AuthOrchestrationOperateScope]))).pipe(
        Atom.keepAlive,
      ),
    );
  }
  state.projects = Atom.make<ReadonlyArray<Project>>([]).pipe(Atom.keepAlive);
  state.providers = Atom.make<ReadonlyArray<ServerProvider>>([readyClaude]).pipe(Atom.keepAlive);
  state.config = Atom.make(null).pipe(Atom.keepAlive);
  state.candidates = Atom.make<ReadonlyArray<AgentSessionProjectCandidate>>([
    candidate("/projects/first"),
    candidate("/projects/second"),
  ]).pipe(Atom.keepAlive);
  state.createProject
    .mockReset()
    .mockImplementation(async (input: CreateProjectInput) => recordProject(input));
  state.importThreads
    .mockReset()
    .mockResolvedValue(AsyncResult.success({ importedCount: 1, skippedCount: 0 }));
  state.refreshProviders.mockReset().mockResolvedValue(AsyncResult.success(undefined));
  state.mutateProviderInstance.mockReset().mockResolvedValue({ _tag: "Success" });
  state.completeOnboarding.mockReset().mockResolvedValue(undefined);
  state.onDone.mockReset();
  state.scan.mockReset();
  state.refreshScan.mockReset();
  state.waitForProject.mockReset().mockImplementation(waitForRecordedProject);
  state.cloud = false;
  state.showOnboardingPhone = false;
  state.connectionPhase = "connected";
  state.hideHistoryImport = false;
  state.auth = { isLoaded: true, isSignedIn: false, userId: null };
  state.linkState = Atom.make<EnvironmentCloudLinkStateResult | null>(null).pipe(Atom.keepAlive);
  state.linkError = null;
  state.refreshLinkState.mockReset();
  state.scanError = null;
  state.scanPending = false;
  state.runningTerminalIds = Atom.make<ReadonlyArray<string>>([]).pipe(Atom.keepAlive);
  for (const command of [state.openTerminal, state.writeTerminal, state.closeTerminal]) {
    command.mockReset().mockResolvedValue(AsyncResult.success(undefined));
  }
  localStorage.removeItem(welcomeImportSelectionKey(primaryId));
  return now;
}

it("reads no agent history before Import my projects is pressed", async () => {
  using _now = setup();
  await using _screen = await mountWelcome();
  await click("Continue");
  expect(pageText()).toContain("Import my projects");
  expect(state.scan).not.toHaveBeenCalled();

  await click("Import my projects");
  expect(state.scan).toHaveBeenCalledWith({ environmentId: primaryId });
});

// bottega: Setting up Antigravity keeps the user in the welcome flow.
it("opens Antigravity setup within the welcome page", async () => {
  using _now = setup();
  const antigravity = ProviderDriverKind.make("antigravity");
  const antigravityId = ProviderInstanceId.make("antigravity");
  appAtomRegistry.set(
    sessionAtom(primaryId),
    AsyncResult.success(session([AuthOrchestrationOperateScope, AuthProvidersManageScope])),
  );
  appAtomRegistry.set(state.config as Atom.Writable<unknown>, {
    cwd: "/workspace",
    environment: { platform: { os: "darwin" } },
    settings: {
      providerInstances: { [antigravityId]: { driver: antigravity, enabled: true } },
      projectSettingsOverrides: {},
    },
  });
  const provider = {
    ...readyClaude,
    instanceId: antigravityId,
    driver: antigravity,
    installed: false,
    status: "error",
    auth: { status: "unknown" },
    setup: { canAuthenticate: true, canInstall: true },
  } satisfies ServerProvider;
  const providers = state.providers as Atom.Writable<ReadonlyArray<ServerProvider>>;
  appAtomRegistry.set(providers, [readyClaude, provider]);
  await using screen = await mountWelcome();
  await screen.getByRole("button", { name: "Set up: Antigravity CLI" }).click();
  await expect
    .element(screen.getByRole("button", { name: "Install Antigravity CLI" }))
    .toBeVisible();

  await act(async () => {
    appAtomRegistry.set(providers, [
      readyClaude,
      { ...provider, installed: true, auth: { status: "unauthenticated" } },
    ]);
  });
  await expect
    .element(screen.getByRole("button", { name: "Sign in with Google", exact: true }))
    .toBeVisible();
  expect(screen.getByRole("button", { name: "Install Antigravity CLI" }).query()).toBeNull();
  // The setup is a dialog over the welcome page, not a trip to Settings.
  await expect
    .element(screen.getByRole("dialog", { name: "Sign in to Antigravity CLI" }))
    .toBeVisible();
  expect(pageText()).toContain("Welcome to Bottega");
});

it("starts without importing with no scan and no usage-access write, even with the checkbox checked", async () => {
  using _now = setup();
  state.config = Atom.make({
    settings: { providerInstances: {}, projectSettingsOverrides: {} },
  }).pipe(Atom.keepAlive);
  await using _screen = await mountWelcome();
  await click("Continue");
  expect(pageText()).toContain("Start without importing");

  await click("Start without importing");
  await vi.waitFor(() => expect(state.onDone).toHaveBeenCalledOnce());
  expect(state.scan).not.toHaveBeenCalled();
  expect(state.createProject).not.toHaveBeenCalled();
  expect(state.mutateProviderInstance).not.toHaveBeenCalled();
});

it("reads no agent history while history import is hidden", async () => {
  using _now = setup();
  state.hideHistoryImport = true;
  await using _screen = await mountWelcome();
  expect(pageText()).not.toContain("Import my projects");
  expect(state.scan).not.toHaveBeenCalled();
});

it("completes accepted imports when permission is revoked after the final server write", async () => {
  using _now = setup();
  appAtomRegistry.set(candidatesAtom(), [candidate("/projects/first")]);
  const imported = deferred<{ importedCount: number; skippedCount: number }>();
  state.importThreads.mockImplementationOnce(async () =>
    AsyncResult.success(await imported.promise),
  );
  await using _screen = await mountWelcome();
  await toProjects();
  await click("Import 1 project and start");
  await act(async () => {
    setGrant(primaryId, false);
    imported.resolve({ importedCount: 1, skippedCount: 0 });
    await imported.promise;
  });
  expect(state.createProject).toHaveBeenCalledOnce();
  expect(state.importThreads).toHaveBeenCalledOnce();
  expect(state.completeOnboarding).toHaveBeenCalledOnce();
  expect(state.onDone).toHaveBeenCalledOnce();
});

it("leaves the Settings import with Back or Escape without importing or finishing setup", async () => {
  using _now = setup();
  const onCancel = vi.fn();
  await using _screen = await render(
    <RegistryContext.Provider value={appAtomRegistry}>
      <WelcomePage
        environmentId={primaryId}
        onDone={state.onDone}
        onCancel={onCancel}
        reviewProjects
      />
    </RegistryContext.Provider>,
  );
  await vi.waitFor(() => button("Import 2 projects and start"));

  await click("Back");
  await act(async () => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  });
  expect(onCancel).toHaveBeenCalledTimes(2);
  expect(state.createProject).not.toHaveBeenCalled();
  expect(state.completeOnboarding).not.toHaveBeenCalled();
  expect(state.onDone).not.toHaveBeenCalled();
});

it("waits for a ready agent to continue, and Continue without an agent still imports", async () => {
  using _now = setup();
  appAtomRegistry.set(state.providers as Atom.Writable<ReadonlyArray<ServerProvider>>, [
    { ...readyClaude, installed: false, status: "error", auth: { status: "unknown" } },
  ]);
  await using _screen = await mountWelcome();
  expect(button("Continue").disabled).toBe(true);

  await click("Continue without an agent");
  if (pageText().includes("Import my projects")) await click("Import my projects");
  await click("Import 2 projects and start");
  await vi.waitFor(() => expect(state.onDone).toHaveBeenCalledOnce());
  expect(state.createProject).toHaveBeenCalledTimes(2);
});

it("shows what did not come in before opening Bottega, and can import it again", async () => {
  using _now = setup();
  appAtomRegistry.set(candidatesAtom(), [candidate("/projects/first")]);
  state.importThreads.mockResolvedValueOnce(
    AsyncResult.success({ importedCount: 1, skippedCount: 2 }),
  );
  await using _screen = await mountWelcome();
  await toProjects();

  await click("Import 1 project and start");
  await vi.waitFor(() => expect(pageText()).toContain("2 threads were not imported"));
  expect(state.completeOnboarding).not.toHaveBeenCalled();
  await click("Details");
  await vi.waitFor(() =>
    expect(pageText()).toContain("2 threads could not be read from the agent's history."),
  );

  await click("Try again");
  await vi.waitFor(() => expect(state.importThreads).toHaveBeenCalledTimes(2));
  // Everything came in on the second run, so setup finishes and opens Bottega.
  await vi.waitFor(() => expect(state.onDone).toHaveBeenCalledOnce());
  expect(state.createProject).toHaveBeenCalledOnce();
});

it("checks an agent again once its install command finishes in the setup terminal", async () => {
  using _now = setup();
  appAtomRegistry.set(
    sessionAtom(primaryId),
    AsyncResult.success(session([AuthOrchestrationOperateScope, AuthTerminalOperateScope])),
  );
  appAtomRegistry.set(state.config as Atom.Writable<unknown>, {
    cwd: "/Users/dev",
    environment: { platform: { os: "darwin" } },
    keybindings: [],
    settings: { providerInstances: {}, projectSettingsOverrides: {} },
  });
  appAtomRegistry.set(state.providers as Atom.Writable<ReadonlyArray<ServerProvider>>, [
    { ...readyClaude, installed: false, status: "error", auth: { status: "unknown" } },
  ]);
  await using _screen = await mountWelcome();
  await vi.waitFor(() => button("Install"));
  await click("Install");
  // Nothing opens or runs until the user presses Run.
  await vi.waitFor(() => expect(button("Run").disabled).toBe(false));
  expect(state.openTerminal).not.toHaveBeenCalled();
  expect(state.writeTerminal).not.toHaveBeenCalled();
  await click("Run");
  await vi.waitFor(() => expect(state.openTerminal).toHaveBeenCalledOnce());
  await vi.waitFor(() => expect(state.writeTerminal).toHaveBeenCalledOnce());
  expect(state.writeTerminal.mock.calls[0]![0].input.data).toMatch(/\r$/);
  const { terminalId } = state.openTerminal.mock.calls[0]![0].input;
  const runningTerminalIds = state.runningTerminalIds as Atom.Writable<ReadonlyArray<string>>;
  const recheck = { environmentId: primaryId, input: { instanceId: readyClaude.instanceId } };

  await act(async () => appAtomRegistry.set(runningTerminalIds, [terminalId]));
  expect(state.refreshProviders).not.toHaveBeenCalledWith(recheck);
  // The shell stays open at its prompt after the install, so only the command exits.
  await act(async () => appAtomRegistry.set(runningTerminalIds, []));
  expect(state.refreshProviders).toHaveBeenCalledWith(recheck);
  expect(state.closeTerminal).not.toHaveBeenCalled();

  // The check finds the agent ready, so its terminal closes; the row's Ready says it worked.
  await act(async () =>
    appAtomRegistry.set(state.providers as Atom.Writable<ReadonlyArray<ServerProvider>>, [
      readyClaude,
    ]),
  );
  await vi.waitFor(() => expect(state.closeTerminal).toHaveBeenCalledOnce());
  expect(document.querySelector("[data-thread-terminal-drawer]")).toBeNull();
});

it("keeps the agent list, dimmed and paused, while the connection comes back", async () => {
  using _now = setup();
  state.connectionPhase = "reconnecting";
  appAtomRegistry.set(state.providers as Atom.Writable<ReadonlyArray<ServerProvider>>, [
    { ...readyClaude, installed: false, status: "error", auth: { status: "unknown" } },
  ]);
  await using _screen = await mountWelcome();
  await vi.waitFor(() => expect(pageText()).toContain("Reconnecting to this computer…"));
  expect(pageText()).toContain("Nothing you chose is lost");
  expect(button("Install").disabled).toBe(true);
  expect(button("Install").closest("[inert]")).not.toBeNull();
});

// bottega: Both lists sit above the page actions in a short window.
it("lets a short welcome page scroll past both lists and shows the next heading", async () => {
  const { innerWidth, innerHeight } = window;
  await page.viewport(400, 360);
  await using _viewport = {
    [Symbol.asyncDispose]: () => page.viewport(innerWidth, innerHeight),
  };
  using _now = setup();
  appAtomRegistry.set(
    state.providers as Atom.Writable<ReadonlyArray<ServerProvider>>,
    Array.from({ length: 8 }, (_, index) => ({
      ...readyClaude,
      instanceId: ProviderInstanceId.make(`installed-${index}`),
    })),
  );
  await using screen = await mountWelcome();
  const expectScrollChaining = () => {
    const list = document.querySelector("[data-slot=scroll-area-viewport]");
    if (!(list instanceof HTMLElement)) throw new Error("Missing setup list");
    expect.soft(getComputedStyle(list).overscrollBehaviorY).toBe("auto");
  };

  expectScrollChaining();
  button("Continue").scrollIntoView({ block: "end", behavior: "instant" });
  await click("Continue");
  const heading = screen.getByRole("heading", { level: 1 }).element();
  expect(heading.getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
  await click("Import my projects");
  expectScrollChaining();
});
