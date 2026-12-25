import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { PullRequestCheck } from "@t3tools/contracts/pullRequest";
import { SourceControlProviderKind } from "@t3tools/contracts/sourceControl";
import { DraftId } from "~/composerDraftStore";
// bottega: Exercise a refused merge with a host error.
import * as Cause from "effect/Cause";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";

const state = vi.hoisted(() => ({
  title: "Test PR",
  // bottega: The saved summary can arrive before the host checks permissions.
  loadingDetail: false,
  detailTimestamp: 1,
  refresh: vi.fn(),
  // bottega: The environment may grant fewer rights than the repository host.
  canWrite: true,
  behind: false,
  // bottega: A review can block an otherwise green build.
  reviewDecision: null as "changes-requested" | "review-required" | null,
  issuesSupported: false,
  isDraft: false,
  unresolvedThreadsBlockMerge: false,
  // bottega: A host may omit the head on the first read.
  headSha: "shown-head" as string | undefined,
  status: "success" as PullRequestCheck["status"],
  extraStatus: null as PullRequestCheck["status"] | null,
  mergeMethods: ["merge"] as Array<"merge" | "squash" | "rebase">,
  perform: vi.fn(),
  newThread: vi.fn(),
  prepareThread: vi.fn(),
  checkoutError: null as Error | null,
  addToast: vi.fn(),
  updateToast: vi.fn(),
  projects: [] as unknown[],
  pullRequests: [] as unknown[],
  projectMergeMethods: {} as Record<string, "merge" | "squash" | "rebase">,
}));

// bottega: Exercise connection-level permissions alongside host permissions.
vi.mock(import("~/state/session"), async (original) => ({
  ...(await original()),
  useEnvironmentScope: () => state.canWrite,
}));
vi.mock(import("~/state/use-atom-command"), () => ({
  useAtomCommand: (() => state.perform) as never,
}));

vi.mock(import("~/state/entities"), async (importOriginal) => ({
  ...(await importOriginal()),
  // Rows render a pull request only with a project, so this does not reach tests that pass none.
  useServerConfigs: (() =>
    new Map([
      [
        EnvironmentId.make("environment"),
        { environment: { capabilities: { pullRequests: true, issues: state.issuesSupported } } },
      ],
    ])) as never,
  useServerConfigEnvironmentIds: () => new Set([EnvironmentId.make("environment")]),
  useProjects: (() => state.projects) as never,
  useQuietThreadShell: ((ref: unknown) =>
    ref === null ? null : { branch: null, pullRequests: state.pullRequests }) as never,
}));
vi.mock(import("~/state/issues"), () => ({ useLinkedIssueDetail: () => null }));

const queryData = () => ({
  projectId: ProjectId.make("project"),
  workspaceRoot: "/workspace",
  url: "https://github.com/owner/repo/pull/1",
  number: 1,
  title: state.title,
  state: "open",
  isDraft: state.isDraft,
  unresolvedThreadsBlockMerge: state.unresolvedThreadsBlockMerge,
  // bottega: Refresh the review decision independently of checks.
  reviewDecision: state.reviewDecision,
  headSha: state.headSha,
  mergeability: "mergeable",
  headBranch: "feature",
  baseBranch: "main",
  // bottega: The host may require the latest base before merging.
  baseComparison: state.behind ? "behind" : "current",
  changedFiles: 1,
  additions: 1,
  deletions: 0,
  checks: [state.status, ...(state.extraStatus ? [state.extraStatus] : [])].map((status) => ({
    name: `CI-${status}`,
    status,
    description: null,
    url: null,
  })),
  // bottega: The update must use an explicitly allowed method.
  capabilities: {
    actions: ["merge", "ready", "update-branch"],
    mergeMethods: state.mergeMethods,
    updateMethods: ["merge"],
  },
  viewerPermissions: { actions: ["merge", "ready", "update-branch"], updateMethods: ["merge"] },
  mergeCapabilities: {
    merge: state.mergeMethods.includes("merge"),
    squash: state.mergeMethods.includes("squash"),
    rebase: state.mergeMethods.includes("rebase"),
  },
});
// bottega: A passing summary alone must never authorize a merge.
vi.mock(import("~/state/pullRequests"), async (importOriginal) => ({
  ...(await importOriginal()),
  useSharedPullRequestSummary: (() =>
    state.loadingDetail
      ? {
          state: "open",
          isDraft: false,
          checksState: "passing",
          mergeability: "mergeable",
        }
      : null) as never,
}));
vi.mock(import("~/state/query"), async (importOriginal) => ({
  ...(await importOriginal()),
  useEnvironmentQuerySelector: ((_atom: unknown, select: (result: unknown) => unknown) =>
    // bottega: Model a pending first read separately from the cached summary.
    select(
      state.loadingDetail
        ? AsyncResult.initial(true)
        : AsyncResult.success(queryData(), { timestamp: state.detailTimestamp }),
    )) as never,
  useEnvironmentQueryIsNewer: () => true,
  useEnvironmentQueryRefresh: () => ({ refresh: state.refresh, isPending: () => false }),
  useEnvironmentQuery: (() => ({
    data: {
      code: { additions: 1, deletions: 0 },
      tests: { additions: 0, deletions: 0 },
      mocks: { additions: 0, deletions: 0 },
      generated: { additions: 0, deletions: 0 },
      docs: { additions: 7, deletions: 3 },
    },
    isPending: false,
  })) as never,
}));
vi.mock(import("../pullRequest/usePullRequestActions"), async (importOriginal) => ({
  ...(await importOriginal()),
  usePullRequestDefaultMergeMethodResolver: ((_environmentId: unknown, projectId: unknown) => () =>
    state.projectMergeMethods[String(projectId)]) as never,
}));

vi.mock(import("~/hooks/useHandleNewThread"), async (original) => ({
  ...(await original()),
  useNewThreadHandler: (() => state.newThread) as never,
}));
vi.mock(import("~/state/sourceControlActions"), async (original) => ({
  ...(await original()),
  usePreparePullRequestThreadAction: (() => ({
    run: state.prepareThread,
    isAllowed: true,
    error: state.checkoutError,
  })) as never,
}));
vi.mock(import("../ui/toast"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    toastManager: {
      ...actual.toastManager,
      add: state.addToast,
      update: state.updateToast,
    } as never,
  };
});

import { act, render as renderUi } from "../../../test/render";
// bottega: Test the same remote-only confirmation used by a dirty checkout.
import { usePullRequestLifecycle } from "~/bottega/composer/usePullRequestLifecycle";
import { useComposerDraftStore } from "~/composerDraftStore";
import { removeThreadDetailsExpanded } from "~/threadDetailsExpandedStore";
import { useUiStateStore } from "~/uiStateStore";
import { ThreadDetailsPrRow } from "./ThreadDetailsPrRow";
import { ThreadDetailsThreadPrRows } from "./ThreadDetailsPrRows";

const threadRef: ScopedThreadRef = {
  environmentId: EnvironmentId.make("environment"),
  threadId: ThreadId.make("thread"),
};
const scratchProject = {
  id: ProjectId.make("scratch"),
  environmentId: EnvironmentId.make("environment"),
  title: "No project",
  workspaceRoot: "/home/user/.t3/scratch",
  scripts: [],
};
const repositoryProject = {
  id: ProjectId.make("repository"),
  environmentId: EnvironmentId.make("environment"),
  title: "repo",
  workspaceRoot: "/work/repo",
  defaultModelSelection: null,
  createdAt: "2026-11-18T00:00:00.000Z",
  updatedAt: "2026-11-18T00:00:00.000Z",
  scripts: [],
  repositoryIdentity: {
    canonicalKey: "github.com/owner/repo",
    locator: {
      source: "git-remote",
      remoteName: "origin",
      remoteUrl: "https://github.com/owner/repo.git",
    },
    provider: SourceControlProviderKind.make("github"),
    owner: "owner",
    name: "repo",
    displayName: "owner/repo",
  },
} satisfies EnvironmentProject;

const clickButton = async (scope: ParentNode, label: string) =>
  await act(async () => {
    [...scope.querySelectorAll("button")]
      .find((button) => button.textContent?.trim() === label)!
      .click();
  });

// bottega: The host verifies eligibility before a separate confirmation can merge a specific head.
it("verifies the merge, then confirms the selected method and the head shown when opened", async () => {
  await using screen = await setup();
  state.mergeMethods = ["merge", "squash"];
  useUiStateStore.getState().setPullRequestMergeMethod("squash");
  const rerender = () =>
    act(async () => {
      await screen.rerender(
        <ThreadDetailsPrRow
          environmentId={EnvironmentId.make("environment")}
          pr={null}
          number={1}
          status={null}
          project={repositoryProject}
          label="Test PR"
          onOpen={vi.fn()}
        />,
      );
    });
  // bottega: Missing head metadata must not permit an unpinned merge.
  state.headSha = undefined;
  await rerender();
  await expect.element(screen.getByRole("button", { name: "Retry" })).toBeEnabled();
  expect(screen.getByRole("button", { name: "Merge", exact: true }).query()).toBeNull();
  state.headSha = "shown-head";
  // bottega: Keep the same control on screen through verification and allow dismissal without merging.
  state.loadingDetail = true;
  await rerender();
  const merge = screen.getByRole("button", { name: "Merge", exact: true });
  await expect.element(merge).toBeDisabled();
  const trigger = merge.element();
  state.loadingDetail = false;
  await rerender();
  await expect.element(merge).toBeEnabled();
  expect(merge.element()).toBe(trigger);
  await merge.click();
  const confirmation = page.getByRole("dialog", { name: "Merge #1" });
  await expect.element(confirmation).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(confirmation).not.toBeInTheDocument();
  await expect.element(merge).toHaveFocus();
  // bottega: A second press on the original trigger dismisses the popover without confirming it.
  await merge.click();
  await expect.element(confirmation).toBeVisible();
  await userEvent.click(trigger);
  await expect.element(confirmation).not.toBeInTheDocument();
  // bottega: A check that starts during confirmation revokes the action.
  await merge.click();
  state.status = "pending";
  await rerender();
  await expect.element(confirmation).not.toBeInTheDocument();
  await expect.element(merge).not.toBeInTheDocument();
  expect(state.perform).not.toHaveBeenCalled();
  state.status = "success";
  await rerender();
  await merge.click();
  // bottega: Review feedback revokes a confirmation even if all checks still pass.
  state.reviewDecision = "changes-requested";
  await rerender();
  await expect.element(confirmation).not.toBeInTheDocument();
  await expect.element(merge).not.toBeInTheDocument();
  await expect.element(screen.getByRole("button", { name: "Changes requested" })).toBeEnabled();
  expect(screen.getByRole("button", { name: "View feedback" }).query()).toBeNull();
  state.reviewDecision = "review-required";
  await rerender();
  await expect.element(screen.getByRole("button", { name: "Awaiting approval" })).toBeEnabled();
  expect(screen.getByRole("button", { name: "View reviews" }).query()).toBeNull();
  state.reviewDecision = null;
  await rerender();
  await merge.click();
  expect(confirmation.element().textContent).toContain("using squash");
  // bottega: Display the revision the user is authorizing.
  expect(confirmation.element().textContent).toContain("shown-he");
  // A push that a background refresh picks up while the confirmation is open.
  state.headSha = "pushed-head";
  await rerender();
  // bottega: Only the confirmation button submits the merge.
  await confirmation.getByRole("button", { name: "Confirm merge", exact: true }).click();
  expect(state.perform).toHaveBeenCalledWith(
    expect.objectContaining({
      input: expect.objectContaining({
        action: "merge",
        mergeMethod: "squash",
        expectedHeadSha: "shown-head",
      }),
    }),
  );
});

// bottega: A rejected merge cannot be submitted again against the previous host snapshot.
it("requires fresh detail after a refused merge and never retries the write", async () => {
  await using screen = await setup();
  state.perform.mockResolvedValueOnce({
    _tag: "Failure",
    cause: Cause.fail(new Error("Head moved")),
  });
  const row = () => (
    <ThreadDetailsPrRow
      environmentId={EnvironmentId.make("environment")}
      pr={null}
      number={1}
      status={null}
      project={repositoryProject}
      label="Test PR"
      onOpen={vi.fn()}
    />
  );
  await screen.rerender(row());
  const merge = screen.getByRole("button", { name: "Merge", exact: true });
  await merge.click();
  await page.getByRole("button", { name: "Confirm merge" }).click();
  await expect.element(merge).not.toBeInTheDocument();
  await expect.element(screen.getByText("Merge failed")).toBeVisible();
  state.refresh.mockClear();
  await screen.getByRole("button", { name: "Retry" }).click();
  expect(state.refresh).toHaveBeenCalled();
  expect(state.perform).toHaveBeenCalledTimes(1);
  state.detailTimestamp++;
  await screen.rerender(row());
  await expect.element(merge).toBeEnabled();
});

it("names the unresolved threads that block a merge instead of asking to confirm it", async () => {
  await using screen = await setup();
  state.unresolvedThreadsBlockMerge = true;
  await act(async () => {
    await screen.rerender(
      <ThreadDetailsPrRow
        environmentId={EnvironmentId.make("environment")}
        pr={null}
        number={1}
        status={null}
        project={repositoryProject}
        label="Test PR"
        onOpen={vi.fn()}
      />,
    );
  });
  await expect
    .element(screen.getByRole("button", { name: "Merge" }))
    .toHaveAccessibleDescription("Resolve all threads before merging");
  await clickButton(screen.container, "Merge");
  expect(document.querySelector('[role="alertdialog"]')).toBeNull();
  expect(page.getByRole("dialog", { name: "Merge #1" }).query()).toBeNull();
});

async function setup() {
  // bottega: Start with a settled detail unless the case defers it.
  state.loadingDetail = false;
  state.refresh.mockReset();
  state.detailTimestamp = 1;
  state.perform.mockReset().mockResolvedValue({ _tag: "Success", value: undefined });
  // bottega: Each case starts with no outstanding review.
  state.reviewDecision = null;
  state.canWrite = true;
  state.behind = false;
  state.checkoutError = null;
  state.newThread.mockReset().mockResolvedValue({
    draftId: DraftId.make("new-draft"),
    threadId: ThreadId.make("new-thread"),
  });
  state.prepareThread.mockReset();
  state.addToast.mockReset().mockReturnValue("checkout-toast");
  state.updateToast.mockReset();

  state.issuesSupported = false;
  state.title = "Test PR";
  state.headSha = "shown-head";
  state.isDraft = false;
  state.unresolvedThreadsBlockMerge = false;
  state.status = "success";
  state.extraStatus = null;
  state.mergeMethods = ["merge"];
  state.projects = [];
  state.pullRequests = [];
  state.projectMergeMethods = {};
  useComposerDraftStore.getState().clearComposerContent(threadRef);
  removeThreadDetailsExpanded(threadRef);
  useUiStateStore.getState().setPullRequestMergeMethod("merge");
  return renderUi(null);
}

it("adds the failing checks to a given composer instead of opening a new thread", async () => {
  await using screen = await setup();
  state.status = "failure";
  await act(async () => {
    await screen.rerender(
      <ThreadDetailsPrRow
        environmentId={EnvironmentId.make("environment")}
        pr={null}
        number={1}
        status={null}
        project={repositoryProject}
        label="Test PR"
        onOpen={vi.fn()}
        composerTarget={threadRef}
      />,
    );
  });
  // bottega: Confirm the handoff before writing anything to the composer.
  await clickButton(screen.container, "Fix checks");
  const confirm = page.getByRole("dialog", { name: "Fix checks" });
  await confirm.getByRole("button", { name: "Fix checks" }).click();
  expect(state.newThread).not.toHaveBeenCalled();
  expect(state.prepareThread).not.toHaveBeenCalled();
  expect(useComposerDraftStore.getState().getComposerDraft(threadRef)?.prompt).toContain(
    "https://github.com/owner/repo/pull/1",
  );
});

// bottega: Reviewing and updating a stale base never constitute consent to merge.
it("opens checks and reviews, then confirms an allowed base update without merging", async () => {
  await using screen = await setup();
  const open = vi.fn();
  const show = async () =>
    screen.rerender(
      <ThreadDetailsPrRow
        environmentId={EnvironmentId.make("environment")}
        pr={null}
        number={1}
        status={null}
        project={repositoryProject}
        label="Test PR"
        onOpen={open}
      />,
    );
  // bottega: Pending checks and review states open from the status control without duplicate view buttons.
  state.status = "pending";
  await show();
  expect(screen.getByRole("button", { name: "View checks" }).query()).toBeNull();
  await screen.getByRole("button", { name: /^Open checks:/ }).click();
  await expect.element(page.getByText("CI-pending")).toBeVisible();
  await userEvent.keyboard("{Escape}");
  state.status = "success";
  state.reviewDecision = "review-required";
  await show();
  expect(screen.getByRole("button", { name: "View reviews" }).query()).toBeNull();
  await screen.getByRole("button", { name: "Awaiting approval" }).click();
  expect(open).toHaveBeenCalledOnce();
  state.reviewDecision = null;
  state.behind = true;
  await show();
  // bottega: Being behind does not make the host require an update.
  await expect.element(screen.getByRole("button", { name: "Merge", exact: true })).toBeEnabled();
  // bottega: The update does not replace the check details.
  await screen.getByRole("button", { name: /^Open checks:/ }).click();
  await expect.element(page.getByText("CI-success")).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await screen.getByRole("button", { name: "Update branch" }).click();
  expect(state.perform).not.toHaveBeenCalled();
  await page
    .getByRole("dialog", { name: "Update branch" })
    .getByRole("button", { name: "Update branch" })
    .click();
  expect(state.perform).toHaveBeenCalledWith(
    expect.objectContaining({
      input: expect.objectContaining({ action: "update-branch", updateMethod: "merge" }),
    }),
  );
});

it("keeps the PR readable when a connection cannot perform source control writes", async () => {
  await using screen = await setup();
  state.canWrite = false;
  const open = vi.fn();
  await screen.rerender(
    <ThreadDetailsPrRow
      environmentId={EnvironmentId.make("environment")}
      pr={null}
      number={1}
      status={null}
      project={repositoryProject}
      label="Test PR"
      onOpen={open}
    />,
  );
  // bottega: Read-only PRs open details from the status control without a duplicate trailing button.
  expect(screen.getByRole("button", { name: "Merge", exact: true }).query()).toBeNull();
  expect(screen.getByRole("button", { name: "View details" }).query()).toBeNull();
  await screen.getByRole("button", { name: "Read only" }).click();
  expect(open).toHaveBeenCalledOnce();
  expect(state.perform).not.toHaveBeenCalled();
});

// bottega: Local edits must never be mistaken for part of an approved remote revision.
function UnsyncedPr() {
  const environmentId = EnvironmentId.make("environment");
  const lifecycle = usePullRequestLifecycle({
    environmentId,
    number: 1,
    project: repositoryProject,
    localUnsyncedWarning: "uncommitted",
  });
  return (
    <>
      <ThreadDetailsPrRow
        environmentId={environmentId}
        pr={null}
        number={1}
        lifecycle={lifecycle}
        status={null}
        project={repositoryProject}
        label="Test PR"
        onOpen={vi.fn()}
        hideMerge
      />
      {lifecycle.mergeDialog}
    </>
  );
}

it("keeps remote-only merge behind the status and a warning when local changes exist", async () => {
  await using screen = await setup();
  // bottega: A behind branch can be updated even when edits hide Merge.
  state.behind = true;
  await screen.rerender(<UnsyncedPr />);
  await expect.element(screen.getByRole("button", { name: "Update branch" })).toBeEnabled();
  const status = screen.getByRole("button", { name: "Checks passed" });
  expect(screen.getByRole("button", { name: "Merge", exact: true }).query()).toBeNull();
  await status.click();
  // bottega: Check details stay available alongside the remote-only warning.
  await expect.element(page.getByText("CI-success")).toBeVisible();
  await page.getByRole("button", { name: "Merge remote only" }).click();
  const confirmation = page.getByRole("dialog", { name: "Merge #1" });
  await expect.element(confirmation).toBeVisible();
  expect(confirmation.element().textContent).toContain(
    "Local uncommitted changes will not be included",
  );
  await userEvent.keyboard("{Escape}");
  await expect.element(confirmation).not.toBeInTheDocument();
  await expect.element(status).toHaveFocus();
  expect(state.perform).not.toHaveBeenCalled();
});

const repositoryClone = {
  ...repositoryProject,
  id: ProjectId.make("clone"),
  workspaceRoot: "/work/clone",
};

it.each([
  {
    name: "the thread's own project when it holds the repository too",
    thread: repositoryClone,
    repository: "owner/repo",
    expected: "merge",
  },
])("merges a linked pull request with $name", async ({ thread, repository, expected }) => {
  await using screen = await setup();
  state.mergeMethods = ["merge", "squash", "rebase"];
  state.projects = [scratchProject, repositoryProject, repositoryClone];
  state.projectMergeMethods = { scratch: "squash", repository: "rebase", clone: "merge" };
  useUiStateStore.getState().setPullRequestMergeMethod("squash");
  state.pullRequests = [
    {
      host: "github.com",
      repository,
      number: 1,
      url: `https://github.com/${repository}/pull/1`,
      source: "manual",
      linkedAt: "2026-10-30T00:00:00.000Z",
      snapshot: null,
      stack: null,
    },
  ];
  await act(async () => {
    await screen.rerender(
      <ThreadDetailsThreadPrRows threadRef={threadRef} project={thread as never} />,
    );
  });
  await clickButton(screen.container, "Merge");
  // bottega: Linked rows use the same non-modal confirmation.
  expect(page.getByRole("dialog", { name: "Merge #1" }).element().textContent).toContain(
    `using ${expected}`,
  );
});

it("lays a right-to-left title out right to left in the row's card, so a long one keeps its opening words", async () => {
  await using screen = await setup();
  const title =
    "إصلاح عرض الفواتير في لوحة التحكم عند تغيير العملة وإعادة حساب الضرائب لكل الفواتير المفتوحة في الحساب";
  state.title = title;
  await act(async () => {
    await screen.rerender(
      <ThreadDetailsPrRow
        environmentId={EnvironmentId.make("environment")}
        pr={null}
        number={1}
        status={null}
        project={repositoryProject}
        label="#1"
        onOpen={vi.fn()}
      />,
    );
  });
  await userEvent.hover(screen.getByText(title));
  const label = page.getByText(title, { exact: true }).nth(1);
  await expect.element(label).toBeVisible();
  const element = label.element() as HTMLElement;
  const range = document.createRange();
  range.setStart(element.firstChild!, 0);
  range.setEnd(element.firstChild!, "إصلاح".length);
  const word = range.getBoundingClientRect();
  const box = element.getBoundingClientRect();
  expect(word.left).toBeGreaterThanOrEqual(box.left - 0.5);
  expect(word.right).toBeLessThanOrEqual(box.right + 0.5);
});
