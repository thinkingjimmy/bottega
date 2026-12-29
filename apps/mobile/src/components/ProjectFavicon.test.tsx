import type { ReactNode } from "react";
import { act, memo } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vite-plus/test";

const harness = vi.hoisted(() => ({
  Passthrough: ({ children }: { children?: unknown }) => children,
}));

// bottega: ProjectFolderRow renders a hairline section divider via StyleSheet.hairlineWidth.
vi.mock("react-native", () => ({
  StyleSheet: { hairlineWidth: 1 },
  View: harness.Passthrough,
}));
vi.mock("expo-image", () => ({
  Image: (props: { source: { uri: string }; style: { opacity?: number }; onLoad: () => void }) => (
    <img
      alt=""
      src={props.source.uri}
      style={{ opacity: props.style.opacity }}
      onLoad={props.onLoad}
    />
  ),
}));
vi.mock("./ui/AppSymbol", () => ({ SymbolView: () => null }));
vi.mock("./ui/RowPressable", () => ({ RowPressable: harness.Passthrough }));
vi.mock("../state/preferences", () => ({ saveMobilePreferences: { label: "save preferences" } }));
vi.mock("./ui/AppText", () => ({
  AppText: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
}));
vi.mock("../features/settings/appearance/AppearancePreferencesProvider", () => ({
  useAppearancePreferences: () => ({ themeAppearance: "light" }),
}));
vi.mock("../state/assets", async () => {
  const { Atom } = await import("effect/reactivity");
  const url = Atom.make<string | null>("https://example.test/favicon.png");
  const missing = Atom.make<string | null>(null);
  return {
    projectFaviconUrlAtom: (target: { readonly cwd: string }) =>
      target.cwd === "/repo-without-icon" ? missing : url,
  };
});

import { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { ProjectFolderRow } from "../features/apps/workspace/ProjectFolderRow";
import { threadListListItemsAreEqual } from "../features/threads/threadList";

it("shows a member's favicon in a collapsed project header and refreshes it when the group gets its own icon", async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const container = document.createElement("div");
  const root = createRoot(container);
  const environmentId = EnvironmentId.make("env-1");
  const project = {
    environmentId,
    id: ProjectId.make("root"),
    title: "Project",
    workspaceRoot: "/repo-without-icon",
    repositoryIdentity: null,
    defaultModelSelection: null,
    scripts: [],
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
  const member = { ...project, id: ProjectId.make("web"), workspaceRoot: "/repo/apps/web" };
  const projects = [project, member];
  const scope = {
    key: "repo",
    title: project.title,
    projects,
    representative: project,
    projectRefs: projects.map(({ environmentId, id }) => ({ environmentId, projectId: id })),
    pinned: false,
    archived: false,
  };
  const folder = {
    type: "project-folder" as const,
    key: "project-folder:repo",
    scope,
    hiddenCount: 1,
    dot: null,
    expanded: false,
  };
  // bottega: Both mobile lists use this comparison to recycle their folder headers.
  const Header = memo(ProjectFolderRow, (a, b) => threadListListItemsAreEqual(a.folder, b.folder));
  try {
    await act(async () => root.render(<Header folder={folder} />));
    const image = container.querySelector("img")!;
    expect(image.src).toBe("https://example.test/favicon.png");
    await act(async () => {
      image.dispatchEvent(new Event("load"));
    });
    expect(image.style.opacity).not.toBe("0");
    const updated = { ...project, projectIcon: { kind: "emoji" as const, emoji: "🌿" } };
    await act(async () =>
      root.render(
        <Header
          folder={{
            ...folder,
            scope: { ...scope, representative: updated, projects: [updated, member] },
          }}
        />,
      ),
    );
    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toContain("🌿");
  } finally {
    await act(async () => root.unmount());
  }
});
