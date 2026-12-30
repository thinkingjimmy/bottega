import { RegistryContext } from "@effect/atom-react";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { AuthSourceControlWriteScope, type AuthSessionState } from "@t3tools/contracts/auth";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { VcsRef } from "@t3tools/contracts/git";
import { IssueTrackerKind, ThreadIssueLink } from "@t3tools/contracts/issue";
import type { ThreadPullRequestLink } from "@t3tools/contracts/threadPullRequest";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
// bottega: The checkbox hit area and popover placement depend on the app's styles.
import "~/index.css";

const decodeIssueLink = Schema.decodeUnknownSync(ThreadIssueLink);
const SCRATCH_ROOT = "/home/user/.t3/scratch";

const state = vi.hoisted(() => ({
  workspaceRoot: "",
  folder: "",
  trackedFolders: [] as string[],
  pullRequests: [] as unknown[],
  issues: [] as unknown[],
  configLoaded: true,
  configAtom: null as unknown,
  hasServerThread: true,
  // bottega: A web client can connect to a primary computer elsewhere.
  clientHost: true,
  // bottega: Branch switching can be revoked while the confirmation is open.
  canFollow: true,
  statusAtom: null as unknown,
  statusAtomsByCwd: new Map<string, unknown>(),
  refsAtom: null as unknown,
}));

// The read of t3.json is a cache: a re-read is the only way to see what is on disk now.
const t3File = vi.hoisted(() => ({
  disk: "",
  cached: "",
  listeners: new Set<() => void>(),
}));

vi.mock(import("~/components/files/projectFilesQueryState"), async (importOriginal) => {
  const actual = await importOriginal();
  const { useSyncExternalStore } = await import("react");
  return {
    ...actual,
    useProjectFileQuery: ((_environmentId: unknown, _cwd: string, relativePath: string | null) => {
      const contents = useSyncExternalStore(
        (listener) => {
          t3File.listeners.add(listener);
          return () => t3File.listeners.delete(listener);
        },
        () => t3File.cached,
      );
      const refresh = () => {
        t3File.cached = t3File.disk;
        for (const listener of t3File.listeners) listener();
      };
      const data =
        relativePath === "t3.json" && contents !== ""
          ? { relativePath, contents, byteLength: contents.length, truncated: false }
          : null;
      return {
        data,
        error: null,
        isPending: false,
        readError: null,
        isNotFile: false,
        isFile: data !== null,
        refresh,
      };
    }) as never,
  };
});

// bottega: Connection order is independent of the browser's location.
vi.mock(import("~/state/clientHostEnvironment"), async (original) => ({
  ...(await original()),
  useIsClientHostEnvironment: () => state.clientHost,
}));

vi.mock(import("~/state/entities"), async (importOriginal) => {
  const threadShell = (ref: unknown) =>
    ref === null || !state.hasServerThread
      ? null
      : {
          id: "thread",
          environmentId: "environment",
          projectId: "project",
          worktreePath: state.folder,
          branch: null,
          runtime: null,
          pullRequests: state.pullRequests,
          issues: state.issues,
        };
  return {
    ...(await importOriginal()),
    useProject: ((ref: unknown) =>
      ref === null
        ? null
        : {
            id: "project",
            environmentId: "environment",
            title: state.workspaceRoot === SCRATCH_ROOT ? "No project" : "plain",
            workspaceRoot: state.workspaceRoot,
            trackedFolders: state.trackedFolders,
            scripts: [],
          }) as never,
    useProjects: (() => []) as never,
    useQuietThreadShell: threadShell as never,
    readThreadShell: threadShell as never,
    useThreadIssueLinks: (() => state.issues) as never,
    useServerConfigs: (() =>
      new Map(
        state.configLoaded
          ? [
              [
                EnvironmentId.make("environment"),
                {
                  scratchWorkspaceRoot: SCRATCH_ROOT,
                  environment: { capabilities: { pullRequests: true } },
                },
              ],
            ]
          : [],
      )) as never,
    useServerConfigEnvironmentIds: () =>
      new Set(state.configLoaded ? [EnvironmentId.make("environment")] : []),
  };
});
vi.mock(import("~/state/server"), async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    serverEnvironment: {
      ...actual.serverEnvironment,
      configValueAtom: (() => state.configAtom) as never,
    },
  };
});
vi.mock(import("~/state/session"), async (importOriginal) => {
  const actual = await importOriginal();
  const session = Atom.make(
    AsyncResult.success({
      authenticated: true,
      scopes: [AuthSourceControlWriteScope],
      auth: {
        policy: "remote-reachable",
        bootstrapMethods: ["one-time-token"],
        sessionMethods: ["bearer-access-token"],
        sessionCookieName: "t3_session",
      },
    } as const satisfies AuthSessionState),
  );
  return {
    ...actual,
    useEnvironmentScope: () => true,
    // bottega: Keep source control writable when thread updates are disallowed.
    readEnvironmentScope: (_id, scope) => scope !== "orchestration:operate" || state.canFollow,
    environmentSession: {
      ...actual.environmentSession,
      sessionStateAtom: (() => session) as never,
    },
  };
});
// Neither folder is a repository by default, which is what the server reports for both.
vi.mock(import("~/state/vcs"), async (importOriginal) => {
  const actual = await importOriginal();
  const notARepo = Atom.make(
    AsyncResult.success({
      isRepo: false,
      hasPrimaryRemote: false,
      isDefaultRef: false,
      refName: null,
      hasWorkingTreeChanges: false,
      workingTree: { files: [], insertions: 0, deletions: 0 },
      hasUpstream: false,
      aheadCount: 0,
      behindCount: 0,
      aheadOfDefaultCount: 0,
      pr: null,
    }),
  );
  return {
    ...actual,
    vcsEnvironment: {
      ...actual.vcsEnvironment,
      status: ((target: { input?: { cwd?: string } } | undefined) => {
        const cwd = target?.input?.cwd;
        if (cwd && state.statusAtomsByCwd.has(cwd)) {
          return state.statusAtomsByCwd.get(cwd);
        }
        return state.statusAtom ?? notARepo;
      }) as never,
      listRefs: (() => state.refsAtom) as never,
      refreshLocalStatusForPicker: {
        ...actual.vcsEnvironment.refreshLocalStatusForPicker,
        run: () => Effect.void,
      } as never,
      switchRef: {
        ...actual.vcsEnvironment.switchRef,
        run: (_registry: unknown, target: { input: { refName: string } }) =>
          Effect.succeed({ refName: target.input.refName }),
      } as never,
    },
  };
});

import { render } from "../../../test/render";

function clearCollapseStorage() {
  for (const key of Object.keys(window.localStorage)) {
    if (key.startsWith("bottega:thread-details-section-collapsed:v1:")) {
      window.localStorage.removeItem(key);
    }
  }
}
import { selectThreadDiffRepositoryForChanges } from "~/bottega/composer/openThreadChangesInDiffPanel";
import { DraftId, useComposerDraftStore } from "../../composerDraftStore";
import {
  selectThreadBranchBaseRef,
  // bottega: Verify that the displayed totals match the comparison opened.
  selectThreadDiffPanelSelection,
  selectThreadGitRepositoryPath,
  useDiffPanelStore,
} from "../../diffPanelStore";
import { __setClientSettingsForTests } from "../../hooks/useSettings";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { useRightPanelStore } from "../../rightPanelStore";
import { useThreadRepositoryPinsStore } from "../../threadRepositoryPinsStore";
import { PopoverCreateHandle } from "../ui/popover";
import { ChatCanvasContext } from "./ChatCanvasContext";
import { resolveChatCanvasLayout } from "./chatCanvasLayout";
import { ThreadDetailsPanel } from "./ThreadDetailsPanel";

const threadRef: ScopedThreadRef = {
  environmentId: EnvironmentId.make("environment"),
  threadId: ThreadId.make("thread"),
};
const container = { width: 1200, height: 800 };
const placement = { x: 908, y: 0, right: 12, width: 280, height: 400 } as const;

const linkedPullRequest: ThreadPullRequestLink = {
  host: "github.com",
  repository: "pingdotgg/t3code",
  number: 27513,
  url: "https://github.com/pingdotgg/t3code/pull/27513",
  source: "manual",
  linkedAt: "2026-10-30T00:00:00.000Z",
  snapshot: null,
  stack: null,
};

function setup(input: {
  workspaceRoot: string;
  folder: string;
  pullRequests?: ThreadPullRequestLink[];
  issues?: ThreadIssueLink[];
  configLoaded?: boolean;
  hasServerThread?: boolean;
  repo?: {
    currentBranch: string;
    // bottega: An initial branch has no commit to branch from.
    isUnbornHead?: boolean;
    refs: readonly VcsRef[];
    hasWorkingTreeChanges?: boolean;
    insertions?: number;
    deletions?: number;
    pr?: {
      number: number;
      title: string;
      url: string;
      baseRef: string;
      headRef: string;
      state: "open" | "merged" | "closed";
    } | null;
  };
  secondaryRepos?: ReadonlyArray<{
    cwd: string;
    name: string;
    branch: string;
    insertions?: number;
    deletions?: number;
  }>;
  draftId?: DraftId;
}) {
  // bottega: Each checkout starts with permission to follow its branch.
  state.canFollow = true;
  // bottega: Reset the machine location for each panel.
  state.clientHost = true;
  state.configLoaded = input.configLoaded ?? true;
  if (state.configAtom === null) {
    // bottega: Keep the mocked config atom alive across unmount/remount within a test fixture.
    state.configAtom = Atom.keepAlive(Atom.make<unknown>(undefined));
  }
  appAtomRegistry.set(
    state.configAtom as Atom.Writable<unknown>,
    state.configLoaded
      ? {
          scratchWorkspaceRoot: SCRATCH_ROOT,
          environment: { capabilities: { pullRequests: true } },
          settings: {},
        }
      : undefined,
  );
  state.workspaceRoot = input.workspaceRoot;
  state.folder = input.folder;
  state.trackedFolders = (input.secondaryRepos ?? []).map((repo) => repo.cwd);
  state.pullRequests = input.pullRequests ?? [];
  state.issues = input.issues ?? [];
  state.hasServerThread = input.hasServerThread ?? true;
  __setClientSettingsForTests(DEFAULT_CLIENT_SETTINGS);
  useDiffPanelStore.getState().removeThread(threadRef);
  state.statusAtomsByCwd.clear();
  state.statusAtom = input.repo
    ? Atom.make(
        AsyncResult.success({
          isRepo: true,
          hasPrimaryRemote: true,
          // bottega: An initial default branch still requires push confirmation.
          isDefaultRef: input.repo.currentBranch === "main",
          isUnbornHead: input.repo.isUnbornHead,
          refName: input.repo.currentBranch,
          hasWorkingTreeChanges: input.repo.hasWorkingTreeChanges ?? false,
          workingTree: {
            rootPath: input.workspaceRoot,
            files: [],
            insertions: input.repo.insertions ?? 0,
            deletions: input.repo.deletions ?? 0,
          },
          hasUpstream: false,
          aheadCount: 0,
          behindCount: 0,
          aheadOfDefaultCount: 0,
          pr: input.repo.pr ?? null,
        }),
      )
    : null;
  useThreadRepositoryPinsStore.setState({ pinsByThread: {} });
  for (const secondary of input.secondaryRepos ?? []) {
    state.statusAtomsByCwd.set(
      secondary.cwd,
      Atom.make(
        AsyncResult.success({
          isRepo: true,
          hasPrimaryRemote: true,
          isDefaultRef: secondary.branch === "main",
          refName: secondary.branch,
          hasWorkingTreeChanges: (secondary.insertions ?? 0) > 0 || (secondary.deletions ?? 0) > 0,
          workingTree: {
            rootPath: secondary.cwd,
            files: [],
            insertions: secondary.insertions ?? 0,
            deletions: secondary.deletions ?? 0,
          },
          hasUpstream: true,
          aheadCount: 0,
          behindCount: 0,
          aheadOfDefaultCount: 0,
          pr: null,
        }),
      ),
    );
    useThreadRepositoryPinsStore
      .getState()
      .pin(threadRef, { repositoryPath: secondary.cwd, name: secondary.name });
  }
  state.refsAtom = input.repo
    ? Atom.make(
        AsyncResult.success({
          refs: input.repo.refs,
          isRepo: true,
          hasPrimaryRemote: true,
          nextCursor: null,
          totalCount: input.repo.refs.length,
        }),
      )
    : null;
  useRightPanelStore.setState({ threadPanelVisibilityByThreadKey: {} });
  clearCollapseStorage();
  const anchor = document.createElement("div");
  document.body.append(anchor);
  return {
    anchor: { current: anchor },
    handle: PopoverCreateHandle(),
    [Symbol.dispose]: () => {
      clearCollapseStorage();
      state.statusAtomsByCwd.clear();
      state.issues = [];
      __setClientSettingsForTests(DEFAULT_CLIENT_SETTINGS);
      useDiffPanelStore.getState().removeThread(threadRef);
      useThreadRepositoryPinsStore.setState({ pinsByThread: {} });
      if (input.draftId) useComposerDraftStore.getState().clearDraftThread(input.draftId);
      anchor.remove();
    },
  };
}

const machines = (["This Mac", "Server"] as const).map((label, index) => ({
  environmentId: EnvironmentId.make(index === 0 ? "environment" : "other"),
  projectId: ProjectId.make("project"),
  label,
  isPrimary: index === 0,
  machine: "server" as const,
}));

function Panel({
  fixture,
  withScripts = false,
  draftId,
  draftEnvMode,
  worktreePath,
  isGitRepo = false,
  offersWorkspaceModes = false,
  forceNewWorktree = false,
  onMachines = false,
  // bottega: A desktop can run on its local service without a primary connection.
  isPrimary = true,
  cardHeight,
  onOpenChanges,
}: {
  fixture: ReturnType<typeof setup>;
  withScripts?: boolean;
  draftId?: DraftId;
  /** Renders an unsent draft in this mode instead of a started thread. */
  draftEnvMode?: "local" | "worktree";
  worktreePath?: string | null;
  isGitRepo?: boolean;
  offersWorkspaceModes?: boolean;
  forceNewWorktree?: boolean;
  onMachines?: boolean;
  // bottega: Model the connection independently of the computer's location.
  isPrimary?: boolean;
  cardHeight?: number;
  onOpenChanges?: (repositoryPath?: string | null) => void;
}) {
  const noop = () => {};
  const scriptResult = async () => ({ ok: true }) as never;
  const panelPlacement =
    cardHeight === undefined ? placement : { ...placement, height: cardHeight };
  return (
    <RegistryContext.Provider value={appAtomRegistry}>
      <ChatCanvasContext
        value={{
          container,
          lane: { padding: 48, minChatWidth: 640 },
          layout: resolveChatCanvasLayout({ container, preview: null }),
          previewKey: null,
          measureDetailsCard: noop,
          detailsCardTopInset: 0,
          preferredDetailsCard: panelPlacement,
          detailsCardPlacement: panelPlacement,
        }}
      >
        <ThreadDetailsPanel
          anchor={fixture.anchor}
          handle={fixture.handle}
          environmentId={threadRef.environmentId}
          threadId={threadRef.threadId}
          projectId={ProjectId.make("project")}
          {...(draftId ? { draftId } : {})}
          composerDraftTarget={draftId ?? threadRef}
          worktreePath={
            worktreePath !== undefined
              ? worktreePath
              : draftEnvMode === undefined
                ? state.folder
                : null
          }
          isServerThread={draftEnvMode === undefined}
          activeProjectName={state.workspaceRoot === SCRATCH_ROOT ? "No project" : "plain"}
          activeProjectScripts={withScripts ? [] : undefined}
          preferredScriptId={null}
          keybindings={[]}
          availableEditors={[]}
          showOpenInPicker={false}
          openInShortcutEnabled={false}
          gitCwd={state.folder}
          workspaceMutationId={null}
          isGitRepo={isGitRepo}
          offersWorkspaceModes={offersWorkspaceModes}
          forceNewWorktree={forceNewWorktree}
          envLocked={draftEnvMode === undefined}
          // bottega: A single local machine is the usual case.
          availableEnvironments={onMachines ? machines : [{ ...machines[0]!, isPrimary }]}
          {...(onMachines ? { onEnvironmentChange: noop } : {})}
          onEnvModeChange={noop}
          envMode={draftEnvMode ?? "local"}
          startFromOrigin={false}
          onStartFromOriginChange={noop}
          onComposerFocusRequest={noop}
          {...(onOpenChanges ? { onOpenChanges } : {})}
          onRunProjectScript={noop}
          onAddProjectScript={scriptResult}
          onUpdateProjectScript={scriptResult}
          onDeleteProjectScript={scriptResult}
          usage={{} as never}
          taskList={null}
        />
      </ChatCanvasContext>
    </RegistryContext.Provider>
  );
}

it("offers no git controls in a No project thread, but shows its linked pull request", async () => {
  using fixture = setup({
    workspaceRoot: SCRATCH_ROOT,
    folder: `${SCRATCH_ROOT}/thread`,
    pullRequests: [linkedPullRequest],
  });
  await using _screen = await render(<Panel fixture={fixture} />);
  await expect.element(page.getByText("#27513")).toBeVisible();
  await expect
    .element(page.getByRole("button", { name: "Initialize Git" }))
    .not.toBeInTheDocument();
});

it("shows Current checkout where no worktree can come from, even when New worktree is the default", async () => {
  using fixture = setup({ workspaceRoot: SCRATCH_ROOT, folder: SCRATCH_ROOT });
  await using _screen = await render(<Panel fixture={fixture} draftEnvMode="worktree" />);
  // bottega: Keep the checkout row even when the only computer is implicit.
  await expect.element(page.getByLabelText("Run context: This Mac")).not.toBeInTheDocument();
  await expect.element(page.getByLabelText("Run context: Current checkout")).toBeVisible();
  await expect.element(page.getByRole("button", { name: /Run context/ })).not.toBeInTheDocument();
});

// bottega: The machine label and worktree choice are independent.
it.each([
  { local: true, isPrimary: true },
  { local: false, isPrimary: true },
  { local: true, isPrimary: false },
])(
  "keeps the worktree picker on a single computer (local $local, primary $isPrimary)",
  async ({ local, isPrimary }) => {
    using fixture = setup({
      workspaceRoot: "/work/repo",
      folder: "/work/repo",
      hasServerThread: false,
      repo: { currentBranch: "main", refs: [] },
    });
    state.clientHost = local;
    await using _screen = await render(
      <Panel
        fixture={fixture}
        isPrimary={isPrimary}
        draftEnvMode="local"
        isGitRepo
        offersWorkspaceModes
      />,
    );
    const computer = page.getByLabelText("Run context: This Mac");
    if (local) await expect.element(computer).not.toBeInTheDocument();
    else await expect.element(computer).toBeVisible();
    await page.getByRole("button", { name: /^Run context:/ }).click();
    await expect.element(page.getByText("New worktree", { exact: true })).toBeVisible();
    await userEvent.keyboard("{Escape}");
  },
);

it("offers only machines where no worktree can come from and several machines exist", async () => {
  using fixture = setup({ workspaceRoot: SCRATCH_ROOT, folder: SCRATCH_ROOT });
  await using _screen = await render(
    <Panel fixture={fixture} draftEnvMode="worktree" onMachines />,
  );
  // bottega: Separate machine and workspace rows label the machine trigger by machine alone.
  await page.getByRole("button", { name: "Run context: This Mac" }).click();
  await expect.element(page.getByText("Run on")).toBeVisible();
  await expect.element(page.getByText("New worktree")).not.toBeInTheDocument();
});

it("shows a linked pull request in a folder that is not a git repository", async () => {
  using fixture = setup({
    workspaceRoot: "/work/plain",
    folder: "/work/plain",
    pullRequests: [linkedPullRequest],
  });
  await using _screen = await render(<Panel fixture={fixture} />);
  await expect.element(page.getByRole("region", { name: "Workspace" })).toBeVisible();
  await expect.element(page.getByText("#27513")).toBeVisible();
  const gitAction = page.getByRole("button", { name: "Initialize Git" });
  await expect.element(gitAction).toBeVisible();
  // bottega: Hovering an action must not expose a focusable reorder grip.
  await gitAction.hover();
  await expect
    .element(page.getByRole("button", { name: "Move Git actions" }))
    .not.toBeInTheDocument();
});

it("offers no Initialize Git before the server config says where No project lives", async () => {
  using fixture = setup({
    workspaceRoot: SCRATCH_ROOT,
    folder: `${SCRATCH_ROOT}/thread`,
    configLoaded: false,
  });
  await using _screen = await render(<Panel fixture={fixture} />);
  await expect.element(page.getByRole("region", { name: "Workspace" })).toBeVisible();
  await expect
    .element(page.getByRole("button", { name: "Initialize Git" }))
    .not.toBeInTheDocument();
});

it("lists the t3.json actions on disk when the actions menu opens again after the file changed", async () => {
  using fixture = setup({ workspaceRoot: "/work/plain", folder: "/work/plain" });
  const t3Json = (name: string) =>
    JSON.stringify({ scripts: [{ name, command: `npm run dev -- --port ${name.slice(-4)}` }] });
  t3File.disk = t3Json("Dev 4100");
  t3File.cached = t3File.disk;
  await using _screen = await render(<Panel fixture={fixture} withScripts />);

  const chooser = page.getByRole("button", { name: "Choose project action" });
  // bottega: The visible label opens the menu and Escape returns to that same trigger.
  await chooser.getByText("Actions", { exact: true }).click();
  await expect.element(page.getByRole("menuitem", { name: /Dev 4100/ })).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(page.getByRole("menu")).not.toBeInTheDocument();
  await expect.element(chooser).toHaveFocus();

  // A setup hook rewrites this checkout's t3.json outside T3 Code.
  t3File.disk = t3Json("Dev 4200");

  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByRole("menuitem", { name: /Dev 4200/ })).toBeVisible();
});

it("updates the draft base branch instead of checking out a previous worktree when forceNewWorktree is set", async () => {
  const worktreePath = "/work/repo/.t3/worktrees/prev";
  const draftId = DraftId.make("multi-model-draft");
  using fixture = setup({
    workspaceRoot: "/work/repo",
    folder: worktreePath,
    hasServerThread: false,
    repo: {
      currentBranch: "t3/previous",
      refs: [
        { name: "t3/previous", current: true, isDefault: false, worktreePath },
        { name: "feature", current: false, isDefault: false, worktreePath: null },
        { name: "main", current: false, isDefault: true, worktreePath: "/work/repo" },
      ],
    },
    draftId,
  });
  const store = useComposerDraftStore.getState();
  store.setProjectDraftThreadId(
    scopeProjectRef(threadRef.environmentId, ProjectId.make("project")),
    draftId,
  );
  store.setDraftThreadContext(draftId, {
    branch: "t3/previous",
    worktreePath,
    envMode: "worktree",
  });

  await using _screen = await render(
    <Panel
      fixture={fixture}
      draftId={draftId}
      draftEnvMode="worktree"
      worktreePath={worktreePath}
      isGitRepo
      offersWorkspaceModes
      forceNewWorktree
    />,
  );

  const branchTrigger = page.getByRole("combobox", { name: /^Branch:/ });
  await expect.element(branchTrigger).toHaveAccessibleName("Branch: From t3/previous");
  await branchTrigger.click();
  await page.getByRole("option", { name: "feature", exact: true }).click();

  await expect.element(branchTrigger).toHaveAccessibleName("Branch: From feature");
  expect(useComposerDraftStore.getState().getDraftSession(draftId)).toMatchObject({
    branch: "feature",
    worktreePath: null,
    envMode: "worktree",
  });

  // bottega: Only the worktree base is shown for a single repository.
  await expect.element(page.getByRole("button", { name: /^plain/ })).not.toBeInTheDocument();
});

it("separates Code and unmatched Pull Requests into independent collapsible sections, persists collapse, and recomputes density", async () => {
  using fixture = setup({
    workspaceRoot: "/work/repo",
    folder: "/work/repo",
    pullRequests: [linkedPullRequest],
    // bottega: Only multiple checkouts have a collapsible Code group.
    secondaryRepos: [
      { cwd: "/work/docs", name: "docs", branch: "main", insertions: 1, deletions: 0 },
    ],
    repo: {
      currentBranch: "feat/panel-redesign",
      refs: [
        {
          name: "feat/panel-redesign",
          current: true,
          isDefault: false,
          worktreePath: "/work/repo",
        },
        { name: "main", current: false, isDefault: true, worktreePath: null },
      ],
    },
  });

  {
    await using screen = await render(
      <Panel fixture={fixture} isGitRepo worktreePath={null} withScripts />,
    );

    const codeToggle = page.getByRole("button", { name: /^Code/ });
    const prToggle = page.getByRole("button", { name: /^Pull Requests/ });
    const branchTrigger = page.getByRole("combobox", { name: /^Branch:/ });
    await expect.element(codeToggle).toHaveAttribute("aria-expanded", "true");
    await expect.element(prToggle).toHaveAttribute("aria-expanded", "true");
    await expect.element(branchTrigger).toBeVisible();
    const branchEl = branchTrigger.element();
    await expect.element(page.getByText("#27513")).toBeVisible();
    // Each section renders a single heading with a unique DOM id.
    expect(document.querySelectorAll("#thread-details-pull-requests-heading")).toHaveLength(1);

    // Measure the expanded fitting height (excluding the scrollable PR list that density ignores),
    // then constrain cardHeight below it so density enters compact.
    const card = page.getByRole("region", { name: "Thread details" });
    const prListHeight =
      document.querySelector("[data-thread-details-pr-list]")?.getBoundingClientRect().height ?? 0;
    const expandedFittingHeight = Math.floor(
      card.element().getBoundingClientRect().height - prListHeight,
    );
    await screen.rerender(
      <Panel
        fixture={fixture}
        isGitRepo
        worktreePath={null}
        withScripts
        cardHeight={expandedFittingHeight - 10}
      />,
    );
    await expect.element(card).toHaveAttribute("data-density", "compact");

    // Collapsing Code hides the branch selector, restores full density when the card fits again, and keeps PRs open.
    await codeToggle.click();
    await expect.element(codeToggle).toHaveAttribute("aria-expanded", "false");
    await expect.element(codeToggle.getByText("2")).toBeVisible();
    await expect.element(branchTrigger).not.toBeInTheDocument();
    expect(branchEl.closest("[hidden]")).not.toBeNull();
    await expect.element(card).toHaveAttribute("data-density", "full");
    await expect.element(page.getByText("#27513")).toBeVisible();

    // Collapsing Pull Requests hides the PR rows independently.
    await prToggle.click();
    await expect.element(prToggle).toHaveAttribute("aria-expanded", "false");
    await expect.element(page.getByText("#27513")).not.toBeInTheDocument();
  }

  // Remounting the panel restores persisted collapsed Code and Pull Requests sections.
  await using _remounted = await render(
    <Panel fixture={fixture} isGitRepo worktreePath={null} withScripts />,
  );
  await expect
    .element(page.getByRole("button", { name: /^Code/ }))
    .toHaveAttribute("aria-expanded", "false");
  await expect
    .element(page.getByRole("button", { name: /^Pull Requests/ }))
    .toHaveAttribute("aria-expanded", "false");
});

// bottega: The branch and Git actions can be turned off independently.
it("keeps labeled Git actions when the branch row is hidden", async () => {
  using fixture = setup({
    workspaceRoot: "/work/repo",
    folder: "/work/repo",
    repo: {
      currentBranch: "main",
      isUnbornHead: true,
      hasWorkingTreeChanges: true,
      insertions: 1,
      refs: [],
    },
  });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    threadDetailsItems: { branch: false, gitActions: true },
  });
  await using _screen = await render(<Panel fixture={fixture} isGitRepo />);
  await expect.element(page.getByRole("combobox", { name: /^Branch:/ })).not.toBeInTheDocument();
  await page.getByText("First commit & push", { exact: true }).click();
  await expect.element(page.getByRole("dialog", { name: "First commit & push" })).toBeVisible();
  await userEvent.keyboard("{Escape}");
});

// bottega: There is no starting commit for a new branch during the initial push.
it("confirms the first push without offering to switch branches", async () => {
  using fixture = setup({
    workspaceRoot: "/work/repo",
    folder: "/work/repo",
    repo: {
      currentBranch: "main",
      isUnbornHead: true,
      hasWorkingTreeChanges: true,
      insertions: 1,
      refs: [{ name: "main", current: true, isDefault: true, worktreePath: "/work/repo" }],
    },
  });
  await using _screen = await render(<Panel fixture={fixture} isGitRepo />);
  await page.getByRole("button", { name: "First commit & push" }).click();
  await page
    .getByRole("dialog", { name: "First commit & push" })
    .getByRole("button", { name: "First commit & push" })
    .click();
  const dialog = page.getByRole("dialog", { name: "Commit & push to default ref?" });
  await expect.element(dialog.getByRole("button", { name: "Commit & push to main" })).toBeEnabled();
  expect(dialog.getByRole("button", { name: /feature branch/i }).query()).toBeNull();
  await userEvent.keyboard("{Escape}");
});

// bottega: Local edits go to the linked PR or stay in the checkout.
it("keeps the PR above local edits and confirms which branch will receive them", async () => {
  await page.viewport(container.width, container.height);
  const matchedPrLink: ThreadPullRequestLink = {
    host: "github.com",
    repository: "org/plain",
    number: 124,
    url: "https://github.com/org/plain/pull/124",
    source: "manual",
    linkedAt: "2026-12-10T00:00:00.000Z",
    snapshot: {
      title: "Fix mobile root bar",
      state: "open",
      isDraft: false,
      headBranch: "fix/panel",
      baseBranch: "main",
      updatedAt: "2026-12-10T00:00:00.000Z",
      syncedAt: "2026-12-10T00:00:00.000Z",
    },
    stack: null,
  };
  using fixture = setup({
    workspaceRoot: "/work/repo",
    folder: "/work/repo",
    pullRequests: [matchedPrLink],
    repo: {
      currentBranch: "fix/panel",
      hasWorkingTreeChanges: true,
      insertions: 18,
      deletions: 4,
      pr: {
        number: 124,
        title: "Fix mobile root bar",
        url: matchedPrLink.url,
        baseRef: "main",
        headRef: "fix/panel",
        state: "open",
      },
      refs: [{ name: "fix/panel", current: true, isDefault: false, worktreePath: "/work/repo" }],
    },
  });

  // bottega: Start with a branch diff selected and open the working tree from the PR.
  const showPanel = () => (
    <Panel
      fixture={fixture}
      isGitRepo
      onOpenChanges={() => useDiffPanelStore.getState().selectDefaultScope(threadRef)}
    />
  );
  // bottega: A saved multi-repo collapse cannot hide the only branch or its actions.
  localStorage.setItem("bottega:thread-details-section-collapsed:v1:code", "1");
  await using screen = await render(showPanel());
  await expect.element(page.getByRole("combobox", { name: /^Branch:/ })).toBeVisible();
  await expect.element(page.getByRole("button", { name: /^plain/ })).not.toBeInTheDocument();
  await page.getByRole("button", { name: /Changes Uncommitted/ }).click();
  expect(selectThreadDiffPanelSelection(useDiffPanelStore.getState(), threadRef).kind).toBe(
    "unstaged",
  );

  // Current-branch PR is fused inside the repo, so no standalone Pull Requests section renders.
  await expect
    .element(page.getByRole("button", { name: /^Pull Requests/ }))
    .not.toBeInTheDocument();
  await expect.element(page.getByText("#124")).toBeVisible();
  // bottega: The two outcomes are visible together. Opening a confirmation does not publish.
  const update = page.getByRole("button", { name: "Commit & push to #124" });
  await expect.element(update).toBeVisible();
  await expect
    .element(page.getByRole("button", { name: "Commit only", exact: true }))
    .toBeVisible();
  await update.click();
  const confirmation = page.getByRole("dialog", { name: "Commit & push to #124" });
  await expect.element(confirmation.getByRole("checkbox")).not.toBeChecked();
  await confirmation.getByRole("checkbox").click();
  await expect
    .element(confirmation.getByRole("button", { name: "Create on new branch" }))
    .toBeEnabled();
  await userEvent.keyboard("{Escape}");
  await expect.element(confirmation).not.toBeInTheDocument();
  await expect.element(update).toHaveFocus();
  // bottega: Losing branch access must not retarget the pending publish to the existing PR.
  await update.click();
  await confirmation.getByRole("checkbox").click();
  state.canFollow = false;
  await screen.rerender(showPanel());
  await expect.element(confirmation).not.toBeInTheDocument();
});

it("collapses the initially open repo in multi-repo Code and clears the diff base ref when opening another repo's Changes", async () => {
  using fixture = setup({
    workspaceRoot: "/work/repo",
    folder: "/work/repo",
    repo: {
      currentBranch: "feat/panel",
      hasWorkingTreeChanges: true,
      insertions: 12,
      deletions: 2,
      refs: [{ name: "feat/panel", current: true, isDefault: false, worktreePath: "/work/repo" }],
    },
    secondaryRepos: [
      { cwd: "/work/docs", name: "docs", branch: "main", insertions: 5, deletions: 1 },
    ],
  });
  useDiffPanelStore.getState().selectBranchBaseRef(threadRef, "release/1.0");

  await using _screen = await render(
    <Panel
      fixture={fixture}
      isGitRepo
      worktreePath={null}
      onOpenChanges={(repositoryPath) =>
        selectThreadDiffRepositoryForChanges(threadRef, repositoryPath)
      }
    />,
  );

  const codeToggle = page.getByRole("button", { name: /^Code/ });
  await expect.element(codeToggle).toBeVisible();
  await expect.element(codeToggle.getByText("2")).toBeVisible();

  // The initially expanded primary repo can be collapsed cleanly.
  const primaryToggle = page.getByRole("button", { name: /^plain/ });
  await expect.element(primaryToggle).toHaveAttribute("aria-expanded", "true");
  await primaryToggle.click();
  await expect.element(primaryToggle).toHaveAttribute("aria-expanded", "false");

  // Expanding a secondary repo and opening its Changes switches the diff store and clears the prior repo's base ref.
  const docsToggle = page.getByRole("button", { name: /^docs/ });
  await expect.element(docsToggle).toHaveAttribute("aria-expanded", "false");
  await docsToggle.click();
  await expect.element(docsToggle).toHaveAttribute("aria-expanded", "true");

  const docsGroup = page.getByRole("group", { name: "Repository docs" });
  await docsGroup.getByRole("button", { name: /Changes/ }).click();
  expect(selectThreadGitRepositoryPath(useDiffPanelStore.getState(), threadRef)).toBe("/work/docs");
  expect(selectThreadBranchBaseRef(useDiffPanelStore.getState(), threadRef)).toBeNull();
});

it("keeps linked Issues visible when Code and pull requests is hidden", async () => {
  const linkedIssue: ThreadIssueLink = {
    tracker: IssueTrackerKind.make("github"),
    host: "github.com",
    scope: "org/plain",
    key: "88",
    projectId: ProjectId.make("project"),
    displayKey: "#88",
    url: "https://github.com/org/plain/issues/88",
    title: "Keep issues visible",
    source: "manual",
    linkedAt: "2026-12-10T00:00:00.000Z",
  };
  using fixture = setup({
    workspaceRoot: "/work/repo",
    folder: "/work/repo",
    pullRequests: [linkedPullRequest],
    issues: [linkedIssue],
    repo: {
      currentBranch: "feat/panel",
      refs: [{ name: "feat/panel", current: true, isDefault: false, worktreePath: "/work/repo" }],
    },
  });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    threadDetailsItems: { branch: false, gitActions: false, changes: false },
  });

  await using _screen = await render(<Panel fixture={fixture} isGitRepo />);
  await expect.element(page.getByRole("button", { name: /^plain/ })).not.toBeInTheDocument();
  await expect
    .element(page.getByRole("button", { name: /^Pull Requests/ }))
    .not.toBeInTheDocument();
  await expect.element(page.getByRole("button", { name: /^Issues/ })).toBeVisible();
});

it("names the Changes row's line counts in words for screen readers", async () => {
  using fixture = setup({
    workspaceRoot: "/work/repo",
    folder: "/work/repo",
    repo: {
      currentBranch: "feature",
      refs: [{ name: "feature", current: true, isDefault: false, worktreePath: "/work/repo" }],
      hasWorkingTreeChanges: true,
      insertions: 84,
      deletions: 2,
    },
  });

  await using _screen = await render(<Panel fixture={fixture} isGitRepo />);

  const changes = page.getByRole("button", { name: /^Changes/ });
  await expect.element(changes).toHaveAccessibleName(/84 additions, 2 deletions/);
});

it("lists a linked issue when the project root is not a repository", async () => {
  using fixture = setup({
    workspaceRoot: "/work/plain",
    folder: "/work/plain",
    issues: [
      decodeIssueLink({
        tracker: "jira",
        host: "example.atlassian.net",
        scope: "PROJ",
        key: "PROJ-7",
        projectId: "project",
        url: "https://example.atlassian.net/browse/PROJ-7",
        source: "agent",
        linkedAt: "2026-12-10T00:00:00.000Z",
        displayKey: "PROJ-7",
        title: "Linked from a plain folder",
      }),
    ],
  });

  await using _screen = await render(<Panel fixture={fixture} />);

  await expect
    .element(page.getByRole("link", { name: "Issue PROJ-7: Linked from a plain folder" }))
    .toBeInTheDocument();
});
