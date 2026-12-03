import "~/index.css";

import { page, userEvent } from "vite-plus/test/browser";
import { describe, expect, it, vi } from "vite-plus/test";

import { render } from "../../test/render";
import { WorkspaceTitlebarControls } from "./chat/PanelLayoutControls";
import { SidebarInset } from "./ui/sidebar";
import { WorkspacePageHeader } from "./WorkspacePageHeader";

vi.mock(import("../state/server"), async (original) => {
  const actual = await original();
  const { Atom } = await import("effect/reactivity");
  const { compileResolvedKeybindingsConfig } = await import("@t3tools/shared/keybindings");
  const keybindings = compileResolvedKeybindingsConfig([
    { key: "mod+b", command: "sidebar.toggle", when: "!terminalFocus" },
  ]);
  return { ...actual, primaryServerKeybindingsAtom: Atom.make(keybindings) };
});
// The thread list needs live environments; the shortcut lives in the shell around it.
vi.mock(import("./Sidebar"), () => ({ default: (() => null) as never }));

import { AppSidebarLayout } from "./AppSidebarLayout";

describe("sidebar toggle shortcut", () => {
  it("leaves the key to a focused terminal when its rule excludes terminalFocus", async () => {
    await page.viewport(1280, 800);
    using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("Linux x86_64");
    await using screen = await render(
      <AppSidebarLayout>
        <div data-terminal-owner="drawer">
          <textarea aria-label="Terminal input" />
        </div>
        <button type="button">Outside</button>
      </AppSidebarLayout>,
    );
    const wrapper = screen.container.querySelector('[data-slot="sidebar-wrapper"]')!;

    await userEvent.click(screen.getByRole("textbox", { name: "Terminal input" }));
    await userEvent.keyboard("{Control>}b{/Control}");
    expect(wrapper.getAttribute("data-sidebar-state")).toBe("expanded");

    await userEvent.click(screen.getByRole("button", { name: "Outside" }));
    await userEvent.keyboard("{Control>}b{/Control}");
    await vi.waitFor(() => expect(wrapper.getAttribute("data-sidebar-state")).toBe("collapsed"));
  });

  // bottega: Keep card headers and fixed window controls vertically centered on the same topbar row.
  it("aligns the inset card header and top-right controls with the sidebar toggle button", async () => {
    await page.viewport(1280, 800);
    await using screen = await render(
      <AppSidebarLayout>
        <SidebarInset>
          <WorkspaceTitlebarControls
            showMaximizeControl={false}
            rightPanelOpen={false}
            animationsActive={false}
            maximized={false}
            onToggleMaximized={() => {}}
            maximizeShortcutLabel={null}
          >
            <button type="button" className="size-7">
              Panel
            </button>
          </WorkspaceTitlebarControls>
          <WorkspacePageHeader>
            <span>No project / New thread</span>
          </WorkspacePageHeader>
        </SidebarInset>
      </AppSidebarLayout>,
    );

    const centerY = (element: Element) => {
      const rect = element.getBoundingClientRect();
      return rect.top + rect.height / 2;
    };

    const sidebarButton = screen.container.querySelector("[data-sidebar-control] button")!;
    const headerTitle = screen.getByText("No project / New thread").element();
    const rightControl = screen.getByRole("button", { name: "Panel" }).element();

    expect(Math.abs(centerY(headerTitle) - centerY(sidebarButton))).toBeLessThanOrEqual(1);
    expect(Math.abs(centerY(rightControl) - centerY(sidebarButton))).toBeLessThanOrEqual(1);
  });
});
