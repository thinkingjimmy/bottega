import { act } from "react";
import { EnvironmentId, ProjectId } from "@t3tools/contracts";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vite-plus/test";

vi.mock("react-native", () => ({ Alert: { alert: vi.fn() } }));
vi.mock("../../state/queries", () => ({
  useComposerPathSearch: () => ({ entries: [], isPending: false }),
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

it.each(["ios", "android"] as const)(
  "offers skills under the %s composer's trigger",
  async (platform) => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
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
    const directory =
      platform === "android"
        ? {
            slashActions: {
              project: {
                environmentId: EnvironmentId.make("local"),
                projectId: ProjectId.make("project"),
              },
              canSketch: true,
            },
          }
        : {};
    const onChangeDraftMessage = vi.fn();
    const options = {
      environmentId: null,
      projectCwd: null,
      selectedProviderStatus: provider,
      ...directory,
      hasThread: true,
      hasCompactableConversation: false,
      onChangeDraftMessage,
      onOpenModelPicker: vi.fn(),
    };
    let mentionMenu: ReturnType<typeof useComposerCommandMenu> | undefined;
    let slashMenu: ReturnType<typeof useComposerCommandMenu> | undefined;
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
      return null;
    }

    const root = createRoot(document.createElement("div"));
    await act(async () => root.render(<Probe />));

    const [skillMenu, otherMenu] =
      platform === "ios" ? [slashMenu, mentionMenu] : [mentionMenu, slashMenu];
    expect(otherMenu?.items.some((item) => item.type === "skill")).toBe(false);
    const topSkill = skillMenu?.items.find((item) => item.type === "skill");
    expect(topSkill?.id).toBe("skill:review");
    if (!topSkill) throw new Error("Expected the review skill");
    await act(async () => skillMenu?.onSelect(topSkill));
    expect(onChangeDraftMessage).toHaveBeenCalledWith("$review ");
    act(() => root.unmount());
  },
);
