/**
 * [INPUT]: ProjectFolderRow rendered with collapsed/expanded states, status dots, and operable/inoperable projects.
 * [OUTPUT]: Regression coverage ensuring `+` starts a thread without toggling collapse and collapsed status hints render properly.
 * [POS]: Component tests for the shared mobile project folder header.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { EnvironmentId, ProjectId } from "@t3tools/contracts";
import { describe, expect, it, vi } from "vite-plus/test";

const harness = vi.hoisted(() => ({
  savePreferences: vi.fn(),
}));

vi.mock("react-native", () => ({
  View: ({
    children,
    className,
    accessibilityElementsHidden,
  }: {
    readonly children?: ReactNode;
    readonly className?: string;
    readonly accessibilityElementsHidden?: boolean;
  }) => (
    <div data-class={className} aria-hidden={accessibilityElementsHidden ? "true" : undefined}>
      {children}
    </div>
  ),
}));
vi.mock("../../../components/ProjectFavicon", () => ({ ProjectFavicon: () => null }));
vi.mock("../../../components/ui/AppSymbol", () => ({
  SymbolView: ({ name }: { readonly name: string }) => <span data-symbol={name} />,
}));
vi.mock("../../../components/ui/AppText", () => ({
  AppText: ({ children }: { readonly children?: ReactNode }) => <span>{children}</span>,
}));
vi.mock("../../../components/ui/RowPressable", () => ({
  RowPressable: ({
    children,
    onPress,
    accessibilityLabel,
    accessibilityRole,
    accessibilityState,
    accessibilityValue,
    accessibilityElementsHidden,
  }: {
    readonly children?: ReactNode;
    readonly onPress?: () => void;
    readonly accessibilityLabel?: string;
    readonly accessibilityRole?: string;
    readonly accessibilityState?: { readonly expanded?: boolean };
    readonly accessibilityValue?: { readonly text?: string };
    readonly accessibilityElementsHidden?: boolean;
  }) => (
    <button
      type="button"
      role={accessibilityRole}
      aria-label={accessibilityLabel}
      aria-expanded={accessibilityState?.expanded}
      aria-valuetext={accessibilityValue?.text}
      aria-hidden={accessibilityElementsHidden ? "true" : undefined}
      onClick={onPress}
    >
      {children}
    </button>
  ),
}));
vi.mock("../../../state/preferences", () => ({
  saveMobilePreferences: { label: "save preferences" },
}));
vi.mock("../../../state/use-atom-command", () => ({
  useAtomCommand: () => harness.savePreferences,
}));

import type { ProjectFolderListItem } from "../../threads/threadListV2";
import { ProjectFolderRow } from "./ProjectFolderRow";

function makeFolder(overrides: Partial<ProjectFolderListItem> = {}): ProjectFolderListItem {
  const project = {
    environmentId: EnvironmentId.make("env-1"),
    id: ProjectId.make("proj-1"),
    title: "Bottega",
    workspaceRoot: "/workspaces/bottega",
    repositoryIdentity: null,
    defaultModelSelection: null,
    scripts: [],
    createdAt: "2026-06-01T00:00:00.000Z",
    updatedAt: "2026-06-01T00:00:00.000Z",
  };
  return {
    type: "project-folder",
    key: "project-folder:bottega",
    scope: {
      key: "bottega",
      title: "Bottega",
      representative: project,
      projects: [project],
      projectRefs: [{ environmentId: project.environmentId, projectId: project.id }],
      pinned: false,
      archived: false,
    },
    count: 4,
    hiddenCount: 4,
    dot: null,
    expanded: false,
    ...overrides,
  };
}

describe("ProjectFolderRow", () => {
  it("invokes onNewThreadInProject from `+` without toggling collapse and hides `+` when inoperable", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    using _globals = { [Symbol.dispose]: () => vi.unstubAllGlobals() };
    harness.savePreferences.mockReset();

    const folder = makeFolder({ expanded: false, hiddenCount: 3, dot: "working" });
    const targetProject = folder.scope.representative;
    const onNewThreadInProject = vi.fn();
    const container = document.createElement("div");
    const root = createRoot(container);
    using _root = { [Symbol.dispose]: () => act(() => root.unmount()) };

    await act(async () =>
      root.render(
        <ProjectFolderRow
          folder={folder}
          pane="sidebar"
          targetProject={targetProject}
          onNewThreadInProject={onNewThreadInProject}
        />,
      ),
    );

    const newThreadButton = container.querySelector<HTMLButtonElement>(
      'button[aria-label="New thread in Bottega"]',
    );
    expect(newThreadButton).not.toBeNull();
    await act(async () => {
      newThreadButton!.click();
    });
    expect(onNewThreadInProject).toHaveBeenCalledTimes(1);
    expect(onNewThreadInProject).toHaveBeenCalledWith(targetProject);
    expect(harness.savePreferences).not.toHaveBeenCalled();

    const disclosureButton = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Bottega, working"]',
    );
    expect(disclosureButton).not.toBeNull();
    expect(disclosureButton!.getAttribute("aria-valuetext")).toBe("3");
    expect(container.querySelector('[data-class*="bg-adaptive-sky-600-400"]')).not.toBeNull();
    expect(container.textContent).toContain("3");

    await act(async () => {
      disclosureButton!.click();
    });
    expect(harness.savePreferences).toHaveBeenCalledTimes(1);
    expect(onNewThreadInProject).toHaveBeenCalledTimes(1);

    // Hiding `+` when targetProject is unavailable (archived, scratch, or read-only).
    await act(async () =>
      root.render(
        <ProjectFolderRow
          folder={makeFolder({ expanded: true, hiddenCount: 0, dot: null })}
          targetProject={undefined}
          onNewThreadInProject={onNewThreadInProject}
        />,
      ),
    );
    expect(container.querySelector('button[aria-label="New thread in Bottega"]')).toBeNull();
    expect(container.querySelector('button[aria-label="Bottega"]')).not.toBeNull();
    expect(container.querySelector('[data-class*="rounded-full"]')).toBeNull();
    expect(container.textContent).toBe("Bottega");
  });
});
