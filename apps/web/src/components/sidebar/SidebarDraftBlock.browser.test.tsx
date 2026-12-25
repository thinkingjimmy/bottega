import "~/index.css";

import { scopeProjectRef, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, MessageId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { Profiler, type DragEvent as ReactDragEvent } from "react";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { act, render } from "../../../test/render";
// bottega: Verify Base third-column drafts stay out of the main sidebar.
import { baseTableDraftLogicalKey } from "../../bottega/base/baseChatStore.logic";
import { formatAssistantCitationForComposer } from "../../composer-logic";
import { DraftId, useComposerDraftStore } from "../../composerDraftStore";
import { SidebarDraftBlock } from "./SidebarDraftBlock";

it("keeps draft previews current through edits, promotion and removal", async () => {
  const initial = useComposerDraftStore.getState();
  using _store = {
    [Symbol.dispose]: () => useComposerDraftStore.setState(initial, true),
  };
  useComposerDraftStore.setState({
    draftsByThreadKey: {},
    draftThreadsByThreadKey: {},
    logicalProjectDraftThreadKeyByLogicalProjectKey: {},
  });
  const environmentId = EnvironmentId.make("draft-preview-environment");
  const projectRef = scopeProjectRef(environmentId, ProjectId.make("draft-preview-project"));
  const draftId = DraftId.make("draft-preview");
  const threadId = ThreadId.make("draft-preview-thread");
  // bottega: Keep a populated Base third-column draft out of the global sidebar across edits, promotion, and removal.
  const baseDraftId = DraftId.make("draft-base-table");
  const onRender = vi.fn();
  await using screen = await render(
    <Profiler id="draft-block" onRender={onRender}>
      <ul>
        <SidebarDraftBlock
          projectByKey={new Map()}
          projectDisplayNameByKey={new Map()}
          scopedProjectKeys={null}
          routeDraftId={null}
          onNavigateToDraft={vi.fn()}
          onDraftContextMenu={vi.fn()}
          onFileDropDraft={vi.fn()}
        />
      </ul>
    </Profiler>,
  );
  const row = screen.getByTestId("sidebar-draft-row");
  await expect.element(row).not.toBeInTheDocument();

  await act(() => {
    initial.setProjectDraftThreadId(projectRef, draftId, { threadId });
    initial.setPrompt(draftId, "First draft preview");
    // bottega: Seed a populated Base third-column draft alongside the regular draft.
    initial.setLogicalProjectDraftThreadId(
      baseTableDraftLogicalKey(environmentId, projectRef.projectId, {
        tableId: "tbl-ledger",
      }),
      projectRef,
      baseDraftId,
      { threadId: ThreadId.make("draft-base-thread") },
    );
    initial.setPrompt(baseDraftId, "Summarize Ledger spending");
  });
  await expect.element(row).toHaveAccessibleName("First draft preview, Unsent draft");
  // bottega: Base third-column drafts must stay absent from the main sidebar draft list.
  await expect.element(screen.getByText("Summarize Ledger spending")).not.toBeInTheDocument();

  const rendersBeforeOtherComposer = onRender.mock.calls.length;
  await act(() =>
    initial.setPrompt(scopeThreadRef(environmentId, ThreadId.make("other")), "Other composer"),
  );
  expect(onRender).toHaveBeenCalledTimes(rendersBeforeOtherComposer);
  await act(() => initial.setPrompt(draftId, "Updated draft preview"));
  await expect.element(row).toHaveAccessibleName("Updated draft preview, Unsent draft");

  const quote = "Cache the parsed config per worktree.";
  const citation = formatAssistantCitationForComposer({
    version: 1,
    environmentId,
    threadId: ThreadId.make("source-thread"),
    messageId: MessageId.make("source-message"),
    text: quote,
    start: 0,
    end: quote.length,
    prefix: "",
    suffix: "",
  });
  await act(() => initial.setPrompt(draftId, `${citation}Why per worktree?`));
  await expect.element(row).toHaveAccessibleName(`${quote} Why per worktree?, Unsent draft`);

  await act(() => {
    initial.markDraftThreadPromoting(draftId);
    // bottega: Verify Base drafts remain hidden through promotion and removal.
    initial.markDraftThreadPromoting(baseDraftId);
  });
  await expect.element(row).not.toBeInTheDocument();
  // bottega: Base third-column draft stays excluded after promotion.
  await expect.element(screen.getByText("Summarize Ledger spending")).not.toBeInTheDocument();
  await act(() => {
    initial.clearDraftThread(draftId);
    // bottega: Clean up Base draft and re-assert absence.
    initial.clearDraftThread(baseDraftId);
  });
  await expect.element(screen.getByText("Summarize Ledger spending")).not.toBeInTheDocument();

  const nextDraftId = DraftId.make("next-draft-preview");
  await act(() => {
    initial.setProjectDraftThreadId(projectRef, nextDraftId, { threadId: ThreadId.make("next") });
    initial.setPrompt(nextDraftId, "Next draft preview");
  });
  await expect.element(row).toHaveAccessibleName("Next draft preview, Unsent draft");
  await act(() => initial.clearDraftThread(nextDraftId));
  await expect.element(row).not.toBeInTheDocument();
});

it("collapses drafts without a non-main branch to two lines and reveals the timestamp on hover", async () => {
  const initial = useComposerDraftStore.getState();
  using _store = {
    [Symbol.dispose]: () => useComposerDraftStore.setState(initial, true),
  };
  useComposerDraftStore.setState({
    draftsByThreadKey: {},
    draftThreadsByThreadKey: {},
    logicalProjectDraftThreadKeyByLogicalProjectKey: {},
  });
  const environmentId = EnvironmentId.make("draft-height-environment");
  const projectId = ProjectId.make("draft-height-project");
  const projectKey = `${environmentId}:${projectId}`;
  const projectRef = scopeProjectRef(environmentId, projectId);
  const noBranchDraftId = DraftId.make("draft-no-branch");
  const mainBranchDraftId = DraftId.make("draft-main-branch");
  const featureBranchDraftId = DraftId.make("draft-feature-branch");

  initial.setProjectDraftThreadId(projectRef, noBranchDraftId, {
    threadId: ThreadId.make("thread-no-branch"),
    branch: null,
    createdAt: "2026-01-01T00:02:00.000Z",
  });
  initial.setPrompt(noBranchDraftId, "Draft without branch");
  initial.setProjectDraftThreadId(projectRef, mainBranchDraftId, {
    threadId: ThreadId.make("thread-main-branch"),
    branch: "main",
    createdAt: "2026-01-01T00:01:00.000Z",
  });
  initial.setPrompt(mainBranchDraftId, "Draft on main");
  initial.setProjectDraftThreadId(projectRef, featureBranchDraftId, {
    threadId: ThreadId.make("thread-feature-branch"),
    branch: "feat/draft-height",
    createdAt: "2026-01-01T00:00:00.000Z",
  });
  initial.setPrompt(featureBranchDraftId, "Draft on feature branch");

  await using screen = await render(
    <ul style={{ width: "240px" }}>
      <SidebarDraftBlock
        projectByKey={new Map()}
        projectDisplayNameByKey={new Map([[projectKey, "thinkingjimmy/bottega"]])}
        scopedProjectKeys={null}
        routeDraftId={null}
        onNavigateToDraft={vi.fn()}
        onDraftContextMenu={vi.fn()}
        onFileDropDraft={vi.fn()}
      />
    </ul>,
  );

  const noBranchRow = screen.container.querySelector<HTMLElement>(
    `[data-sidebar-row="draft:${noBranchDraftId}"]`,
  );
  const mainBranchRow = screen.container.querySelector<HTMLElement>(
    `[data-sidebar-row="draft:${mainBranchDraftId}"]`,
  );
  const featureBranchRow = screen.container.querySelector<HTMLElement>(
    `[data-sidebar-row="draft:${featureBranchDraftId}"]`,
  );
  expect(noBranchRow).not.toBeNull();
  expect(mainBranchRow).not.toBeNull();
  expect(featureBranchRow).not.toBeNull();

  // Drafts without a visible branch omit the third line and collapse below the 3-line height.
  expect(noBranchRow!.firstElementChild?.children.length).toBe(2);
  expect(mainBranchRow!.firstElementChild?.children.length).toBe(2);
  expect(featureBranchRow!.firstElementChild?.children.length).toBe(3);

  const noBranchHeight = noBranchRow!.getBoundingClientRect().height;
  const mainBranchHeight = mainBranchRow!.getBoundingClientRect().height;
  const featureBranchHeight = featureBranchRow!.getBoundingClientRect().height;
  expect(mainBranchHeight).toBe(noBranchHeight);
  expect(noBranchHeight).toBeLessThan(featureBranchHeight);

  // Hovering a 3-line branched draft reveals its timestamp via the row group.
  const featureTimestamp = featureBranchRow!.firstElementChild!.children[2]!
    .lastElementChild as HTMLElement;
  expect(getComputedStyle(featureTimestamp).visibility).toBe("hidden");
  await userEvent.hover(featureBranchRow!);
  await vi.waitFor(() => {
    expect(getComputedStyle(featureTimestamp).visibility).toBe("visible");
  });
});

it("lays a right-to-left project name out right to left above the draft preview", async () => {
  const initial = useComposerDraftStore.getState();
  using _store = {
    [Symbol.dispose]: () => useComposerDraftStore.setState(initial, true),
  };
  useComposerDraftStore.setState({
    draftsByThreadKey: {},
    draftThreadsByThreadKey: {},
    logicalProjectDraftThreadKeyByLogicalProjectKey: {},
  });
  const environmentId = EnvironmentId.make("draft-rtl-environment");
  const projectId = ProjectId.make("draft-rtl-project");
  const draftId = DraftId.make("draft-rtl");
  const projectName = "مشروع الموقع الجديد";
  await using screen = await render(
    <ul>
      <SidebarDraftBlock
        projectByKey={new Map()}
        projectDisplayNameByKey={new Map([[`${environmentId}:${projectId}`, projectName]])}
        scopedProjectKeys={null}
        routeDraftId={null}
        onNavigateToDraft={vi.fn()}
        onDraftContextMenu={vi.fn()}
        onFileDropDraft={vi.fn()}
      />
    </ul>,
  );

  await act(() => {
    initial.setProjectDraftThreadId(scopeProjectRef(environmentId, projectId), draftId, {
      threadId: ThreadId.make("draft-rtl-thread"),
    });
    initial.setPrompt(draftId, "Plan the launch");
  });

  await expect.element(screen.getByText(projectName)).toHaveAttribute("dir", "rtl");
});

it("does not re-render while typing in the open draft", async () => {
  const initial = useComposerDraftStore.getState();
  using _store = {
    [Symbol.dispose]: () => useComposerDraftStore.setState(initial, true),
  };
  useComposerDraftStore.setState({
    draftsByThreadKey: {},
    draftThreadsByThreadKey: {},
    logicalProjectDraftThreadKeyByLogicalProjectKey: {},
  });
  const environmentId = EnvironmentId.make("open-draft-environment");
  const draftId = DraftId.make("open-draft");
  initial.setProjectDraftThreadId(
    scopeProjectRef(environmentId, ProjectId.make("open-draft-project")),
    draftId,
    { threadId: ThreadId.make("open-draft-thread") },
  );
  initial.setPrompt(draftId, "Frozen preview");
  const onRender = vi.fn();
  await using screen = await render(
    <Profiler id="draft-block" onRender={onRender}>
      <ul>
        <SidebarDraftBlock
          projectByKey={new Map()}
          projectDisplayNameByKey={new Map()}
          scopedProjectKeys={null}
          routeDraftId={draftId}
          onNavigateToDraft={vi.fn()}
          onDraftContextMenu={vi.fn()}
          onFileDropDraft={vi.fn()}
        />
      </ul>
    </Profiler>,
  );
  const row = screen.getByTestId("sidebar-draft-row");
  await expect.element(row).toHaveAccessibleName("Frozen preview, Unsent draft");

  const rendersBeforeTyping = onRender.mock.calls.length;
  await act(() => initial.setPrompt(draftId, "Frozen preview, now edited"));
  expect(onRender).toHaveBeenCalledTimes(rendersBeforeTyping);
  await expect.element(row).toHaveAccessibleName("Frozen preview, Unsent draft");
});

it("claims file drags so the sidebar folder drop zone leaves them alone", async () => {
  const initial = useComposerDraftStore.getState();
  using _store = {
    [Symbol.dispose]: () => useComposerDraftStore.setState(initial, true),
  };
  useComposerDraftStore.setState({
    draftsByThreadKey: {},
    draftThreadsByThreadKey: {},
    logicalProjectDraftThreadKeyByLogicalProjectKey: {},
  });
  const environmentId = EnvironmentId.make("draft-drop-environment");
  const draftId = DraftId.make("draft-drop");
  initial.setProjectDraftThreadId(
    scopeProjectRef(environmentId, ProjectId.make("draft-drop-project")),
    draftId,
    { threadId: ThreadId.make("draft-drop-thread") },
  );
  initial.setPrompt(draftId, "Drop an image here");
  // SidebarFolderDrop only steps aside for drags a row already prevented.
  const claimedByRow: Record<string, boolean> = {};
  const recordClaim = (event: ReactDragEvent) => {
    claimedByRow[event.type] = event.defaultPrevented;
  };
  const onFileDropDraft = vi.fn();
  await using screen = await render(
    <div onDragEnter={recordClaim} onDragOver={recordClaim} onDrop={recordClaim}>
      <ul>
        <SidebarDraftBlock
          projectByKey={new Map()}
          projectDisplayNameByKey={new Map()}
          scopedProjectKeys={null}
          routeDraftId={null}
          onNavigateToDraft={vi.fn()}
          onDraftContextMenu={vi.fn()}
          onFileDropDraft={onFileDropDraft}
        />
      </ul>
    </div>,
  );
  const row = screen.getByTestId("sidebar-draft-row");
  await expect.element(row).toBeInTheDocument();

  const dataTransfer = new DataTransfer();
  dataTransfer.items.add(new File(["png"], "shot.png", { type: "image/png" }));
  for (const type of ["dragenter", "dragover", "drop"]) {
    row
      .element()
      .dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer }));
  }

  expect(claimedByRow).toEqual({ dragenter: true, dragover: true, drop: true });
  expect(onFileDropDraft).toHaveBeenCalledWith(draftId, [
    expect.objectContaining({ name: "shot.png" }),
  ]);
});
