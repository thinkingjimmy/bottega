import { act } from "react";
import { EnvironmentId, ProjectId, type ProjectEntry } from "@t3tools/contracts";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vite-plus/test";

const pathSearchState = vi.hoisted(() => ({
  entries: [] as ReadonlyArray<ProjectEntry>,
  isPending: false,
}));

vi.mock("react-native", () => ({ Alert: { alert: vi.fn() } }));
vi.mock("../../state/queries", () => ({
  useComposerPathSearch: () => ({
    entries: pathSearchState.entries,
    isPending: pathSearchState.isPending,
  }),
  useComposerPullRequestSearch: () => ({ entries: [], isPending: false, error: null }),
  useThreadSearch: () => undefined,
}));
vi.mock("../../state/use-composer-drafts", () => ({
  getComposerDraftSnapshot: vi.fn(),
  setComposerDraftContext: vi.fn(),
  useComposerDraftSelection: () => null,
}));
vi.mock("../../lib/uuid", () => ({ uuidv4: () => "context-id" }));
vi.mock("../../state/server", () => ({
  serverEnvironment: {
    providersValueAtom: vi.fn(),
    refreshProviders: Symbol("refreshProviders"),
  },
}));

import { useComposerCommandMenu } from "./use-composer-command-menu";

it("/model clears only its trigger and opens the model picker", async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  pathSearchState.entries = [];
  pathSearchState.isPending = false;
  const onChangeDraftMessage = vi.fn();
  const onOpenModelPicker = vi.fn();
  let menu: ReturnType<typeof useComposerCommandMenu> | undefined;
  function Probe() {
    menu = useComposerCommandMenu({
      draftMessage: "fix this /mod",
      ownerKey: "draft",
      environmentId: null,
      projectCwd: null,
      selectedProviderStatus: null,
      hasThread: true,
      hasCompactableConversation: false,
      onChangeDraftMessage,
      onOpenModelPicker,
    });
    return null;
  }

  const root = createRoot(document.createElement("div"));
  await act(async () => root.render(<Probe />));
  const model = menu?.items.find((item) => item.id === "cmd:model");
  if (!model) throw new Error("Expected /model in the slash menu");
  await act(async () => menu?.onSelect(model));

  expect(onOpenModelPicker).toHaveBeenCalledOnce();
  expect(onChangeDraftMessage).toHaveBeenCalledWith("fix this ");
  act(() => root.unmount());
});

it("offers skills under @ and Bottega actions under / in the unified mobile directory", async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  pathSearchState.entries = [];
  pathSearchState.isPending = false;
  const skill = (name: string, description: string) => ({
    name,
    description,
    path: `/skills/${name}/SKILL.md`,
    enabled: true,
  });
  const provider = {
    instanceId: "codex",
    driver: "codex",
    slashCommands: [],
    skills: [
      skill("lint", "Run lint before review"),
      skill("ship", "Open a pull request after review"),
      skill("review", "Review the current diff"),
    ],
  } as unknown as NonNullable<
    Parameters<typeof useComposerCommandMenu>[0]["selectedProviderStatus"]
  >;
  const onChangeDraftMessage = vi.fn();
  const options = {
    environmentId: null,
    projectCwd: null,
    selectedProviderStatus: provider,
    slashActions: {
      project: {
        environmentId: EnvironmentId.make("local"),
        projectId: ProjectId.make("project"),
      },
      canSketch: false,
    },
    hasThread: true,
    hasCompactableConversation: false,
    onChangeDraftMessage,
    onOpenModelPicker: vi.fn(),
  };
  let mentionMenu: ReturnType<typeof useComposerCommandMenu> | undefined;
  let slashMenu: ReturnType<typeof useComposerCommandMenu> | undefined;
  let bareSlashMenu: ReturnType<typeof useComposerCommandMenu> | undefined;
  function Probe() {
    mentionMenu = useComposerCommandMenu({
      ...options,
      draftMessage: "@review",
      ownerKey: "draft",
    });
    slashMenu = useComposerCommandMenu({
      ...options,
      draftMessage: "/review",
      ownerKey: "draft-slash",
    });
    bareSlashMenu = useComposerCommandMenu({
      ...options,
      draftMessage: "/",
      ownerKey: "draft-bare-slash",
    });
    return null;
  }

  const root = createRoot(document.createElement("div"));
  await act(async () => root.render(<Probe />));

  expect(slashMenu?.items.some((item) => item.type === "skill")).toBe(false);
  expect(bareSlashMenu?.items.some((item) => item.type === "bottega-action")).toBe(true);
  const topSkill = mentionMenu?.items.find((item) => item.type === "skill");
  expect(topSkill?.id).toBe("skill:review");
  if (!topSkill) throw new Error("Expected the review skill");
  await act(async () => mentionMenu?.onSelect(topSkill));
  expect(onChangeDraftMessage).toHaveBeenCalledWith("$review ");
  act(() => root.unmount());
});

it("normalizes sheet search overrides (leading trigger & spaces) and withholds stale file entries while pending", async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  pathSearchState.entries = [];
  pathSearchState.isPending = false;
  const onChangeDraftMessage = vi.fn();
  const onOpenModelPicker = vi.fn();
  let slashMenu: ReturnType<typeof useComposerCommandMenu> | undefined;
  let mentionMenu: ReturnType<typeof useComposerCommandMenu> | undefined;
  function Probe(props: {
    readonly slashOverride: string | null;
    readonly mentionOverride: string | null;
  }) {
    slashMenu = useComposerCommandMenu({
      draftMessage: "build /design",
      ownerKey: "draft-override-slash",
      environmentId: null,
      projectCwd: null,
      selectedProviderStatus: null,
      slashActions: {
        project: {
          environmentId: EnvironmentId.make("local"),
          projectId: ProjectId.make("project"),
        },
        canSketch: false,
      },
      searchQueryOverride: props.slashOverride,
      hasThread: true,
      hasCompactableConversation: false,
      onChangeDraftMessage,
      onOpenModelPicker,
    });
    mentionMenu = useComposerCommandMenu({
      draftMessage: "inspect @app",
      ownerKey: "draft-override-mention",
      environmentId: EnvironmentId.make("local"),
      projectCwd: "/repo",
      selectedProviderStatus: null,
      slashActions: {
        project: {
          environmentId: EnvironmentId.make("local"),
          projectId: ProjectId.make("project"),
        },
        canSketch: false,
      },
      searchQueryOverride: props.mentionOverride,
      hasThread: true,
      hasCompactableConversation: false,
      onChangeDraftMessage,
      onOpenModelPicker,
    });
    return null;
  }

  const root = createRoot(document.createElement("div"));
  await act(async () => root.render(<Probe slashOverride={null} mentionOverride={null} />));
  expect(slashMenu?.items.some((item) => item.id === "cmd:model")).toBe(false);

  // Clearing the sheet search reveals the full command directory including /model.
  await act(async () => root.render(<Probe slashOverride="" mentionOverride={null} />));
  expect(slashMenu?.items.some((item) => item.id === "cmd:model")).toBe(true);

  // Leading `/` and trailing whitespace still match /model and replace the original /design range.
  await act(async () => root.render(<Probe slashOverride="/model " mentionOverride={null} />));
  const model = slashMenu?.items.find((item) => item.id === "cmd:model");
  if (!model) throw new Error("Expected /model via normalized sheet search override");
  await act(async () => slashMenu?.onSelect(model));
  expect(onOpenModelPicker).toHaveBeenCalledOnce();
  expect(onChangeDraftMessage).toHaveBeenCalledWith("build ");

  // While host file search is still pending for a changed `@` sheet query, stale file results are withheld.
  pathSearchState.entries = [{ path: "src/app.tsx", kind: "file" }];
  pathSearchState.isPending = true;
  await act(async () => root.render(<Probe slashOverride={null} mentionOverride="@auth " />));
  expect(mentionMenu?.isLoading).toBe(true);
  expect(mentionMenu?.items.some((item) => item.type === "path")).toBe(false);

  // Once the host answers for the current query, matching file entries become selectable.
  pathSearchState.entries = [{ path: "src/auth.ts", kind: "file" }];
  pathSearchState.isPending = false;
  await act(async () => root.render(<Probe slashOverride={null} mentionOverride="@auth " />));
  expect(mentionMenu?.items.find((item) => item.type === "path")?.id).toBe("path:src/auth.ts");
  act(() => root.unmount());
});
