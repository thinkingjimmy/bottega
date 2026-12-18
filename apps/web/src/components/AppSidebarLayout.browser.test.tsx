import "~/index.css";

import { commands, page, userEvent } from "vite-plus/test/browser";
import { describe, expect, it, vi } from "vite-plus/test";

import { act, render, stubGlobal } from "../../test/render";
import { __setClientSettingsForTests } from "../hooks/useSettings";
import { WorkspaceTitlebarControls } from "./chat/PanelLayoutControls";
import {
  SidebarFooter,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "./ui/sidebar";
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

it.each(["release", "lost pointer capture"])(
  "keeps the width reached by dragging the sidebar after %s",
  async (ending) => {
    await page.viewport(1280, 800);
    await using screen = await render(
      <AppSidebarLayout>
        <SidebarInset />
      </AppSidebarLayout>,
    );
    const wrapper = screen.container.querySelector('[data-slot="sidebar-wrapper"]')!;
    const gap = wrapper.querySelector('[data-slot="sidebar-gap"]')!;
    const sidebar = wrapper.querySelector('[data-slot="sidebar-container"]')!;
    const rail = screen.getByRole("button", { name: "Resize Sidebar" });
    const surface = page.elementLocator(wrapper);
    const { left, top } = wrapper.getBoundingClientRect();

    for (const delta of [-32, 64]) {
      const targetWidth = gap.getBoundingClientRect().width + delta;
      const handle = rail.element() as HTMLElement;
      const edge = handle.getBoundingClientRect();
      const pointer = Promise.withResolvers<number>();
      handle.addEventListener("pointerdown", (event) => pointer.resolve(event.pointerId), {
        once: true,
      });
      const position = {
        x: edge.left + edge.width / 2 + delta - left,
        y: edge.top + edge.height / 2 - top,
      };
      await userEvent.hover(rail);
      await commands.pointerDown();
      try {
        await userEvent.hover(surface, { force: true, position });
        await vi.waitFor(() => expect(gap.getBoundingClientRect().width).toBe(targetWidth));
        if (ending === "lost pointer capture") {
          const lostCapture = Promise.withResolvers<void>();
          handle.addEventListener("lostpointercapture", () => lostCapture.resolve(), {
            once: true,
          });
          handle.releasePointerCapture(await pointer.promise);
          await userEvent.hover(surface, {
            force: true,
            position: { ...position, y: position.y + 1 },
          });
          await lostCapture.promise;
        }
      } finally {
        await commands.pointerUp();
      }
      expect(gap.getBoundingClientRect().width).toBe(targetWidth);
      expect(sidebar.getBoundingClientRect().width).toBe(targetWidth);
    }
  },
);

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

  // bottega: Collapsing keeps the sidebar stationary behind the sliding card and restores the resize rail once clear.
  it("keeps the sidebar behind the sliding workspace card and restores rail hits when reopened", async () => {
    await page.viewport(1280, 800);
    const previousOpen = localStorage.getItem("chat_thread_sidebar_open");
    localStorage.removeItem("chat_thread_sidebar_open");
    try {
      await using screen = await render(
        <AppSidebarLayout>
          <SidebarInset>
            <div className="h-full w-full" />
          </SidebarInset>
        </AppSidebarLayout>,
      );
      const wrapper = screen.container.querySelector<HTMLElement>('[data-slot="sidebar-wrapper"]')!;
      const gap = wrapper.querySelector<HTMLElement>('[data-slot="sidebar-gap"]')!;
      const sidebarContainer = wrapper.querySelector<HTMLElement>(
        '[data-slot="sidebar-container"]',
      )!;
      const inset = wrapper.querySelector<HTMLElement>('[data-slot="sidebar-inset"]')!;
      const trigger = screen.getByRole("button", { name: "Toggle main sidebar" });

      wrapper.style.setProperty("--sidebar-motion-duration", "1000ms");
      const openWidth = sidebarContainer.getBoundingClientRect().width;
      const runningTransitions = () =>
        [gap, sidebarContainer, inset].flatMap((element) =>
          element
            .getAnimations()
            .filter((animation): animation is CSSTransition => animation instanceof CSSTransition),
        );
      const seekTransitions = (timeMs: number) => {
        for (const animation of runningTransitions()) {
          animation.pause();
          animation.currentTime = timeMs;
        }
      };
      const finishTransitions = () => {
        for (const animation of runningTransitions()) animation.finish();
      };

      await userEvent.click(trigger);
      await vi.waitFor(() =>
        expect(
          gap
            .getAnimations()
            .some(
              (animation) =>
                animation instanceof CSSTransition && animation.transitionProperty === "width",
            ),
        ).toBe(true),
      );
      seekTransitions(500);
      const midCollapseLeft = inset.getBoundingClientRect().left;
      expect(sidebarContainer.getBoundingClientRect().left).toBe(0);
      expect(inset.contains(document.elementFromPoint(midCollapseLeft + 16, 400))).toBe(true);
      finishTransitions();
      expect(sidebarContainer.checkVisibility({ visibilityProperty: true })).toBe(false);

      await userEvent.click(trigger);
      await vi.waitFor(() =>
        expect(
          gap
            .getAnimations()
            .some(
              (animation) =>
                animation instanceof CSSTransition && animation.transitionProperty === "width",
            ),
        ).toBe(true),
      );
      seekTransitions(500);
      const midExpandLeft = inset.getBoundingClientRect().left;
      expect(sidebarContainer.getBoundingClientRect().left).toBe(0);
      expect(inset.contains(document.elementFromPoint(midExpandLeft + 16, 400))).toBe(true);
      expect(sidebarContainer.contains(document.elementFromPoint(16, 400))).toBe(true);
      finishTransitions();
      const rail = screen.getByRole("button", { name: "Resize Sidebar" }).element();
      const railRect = rail.getBoundingClientRect();
      expect(
        rail.contains(
          document.elementFromPoint(
            railRect.left + railRect.width / 2,
            railRect.top + railRect.height / 2,
          ),
        ),
      ).toBe(true);

      // Drag-collapse also keeps the sidebar pinned at x = 0 despite the rail's inline left offset.
      rail.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          pointerId: 1,
          pointerType: "mouse",
          clientX: openWidth,
        }),
      );
      rail.dispatchEvent(
        new PointerEvent("pointermove", {
          bubbles: true,
          pointerId: 1,
          pointerType: "mouse",
          clientX: 50,
        }),
      );
      await vi.waitFor(() => expect(wrapper.dataset.sidebarDragState).toBe("collapsed"));
      expect(sidebarContainer.getBoundingClientRect().left).toBe(0);
      rail.dispatchEvent(
        new PointerEvent("pointerup", {
          bubbles: true,
          pointerId: 1,
          pointerType: "mouse",
          clientX: 50,
        }),
      );
      await vi.waitFor(() => expect(wrapper.getAttribute("data-sidebar-state")).toBe("collapsed"));
      expect(sidebarContainer.getBoundingClientRect().left).toBe(0);
    } finally {
      if (previousOpen === null) localStorage.removeItem("chat_thread_sidebar_open");
      else localStorage.setItem("chat_thread_sidebar_open", previousOpen);
    }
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

  it("aligns the sidebar toggle icon with the sidebar icon column on Linux", async () => {
    await page.viewport(1280, 800);
    using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("Linux x86_64");
    document.documentElement.classList.add("wco");
    const previousFontSize = document.documentElement.style.fontSize;
    try {
      await using screen = await render(
        <AppSidebarLayout>
          <div className="fixed bottom-0 left-0 w-64">
            <SidebarFooter>
              <SidebarMenu className="flex-row items-center">
                <SidebarMenuItem>
                  <SidebarMenuButton aria-label="Settings" size="icon">
                    <svg className="size-4" data-testid="footer-icon" />
                  </SidebarMenuButton>
                </SidebarMenuItem>
              </SidebarMenu>
            </SidebarFooter>
          </div>
        </AppSidebarLayout>,
      );

      const triggerIcon = screen.container.querySelector<SVGElement>(
        '[data-sidebar="trigger"] svg',
      )!;
      const footerIcon = screen.container.querySelector<SVGElement>('[data-testid="footer-icon"]')!;

      for (const fontSize of [16, 18]) {
        document.documentElement.style.fontSize = `${fontSize}px`;
        await vi.waitFor(() => {
          const triggerRect = triggerIcon.getBoundingClientRect();
          const footerRect = footerIcon.getBoundingClientRect();
          expect(triggerRect.left + triggerRect.width / 2).toBeCloseTo(
            footerRect.left + footerRect.width / 2,
            1,
          );
        });
      }

      document.documentElement.style.fontSize = "16px";
      await page.viewport(375, 800);
      await vi.waitFor(() => {
        const mobileTriggerRect = triggerIcon.getBoundingClientRect();
        const mobileFooterRect = footerIcon.getBoundingClientRect();
        expect(mobileTriggerRect.left + mobileTriggerRect.width / 2).toBeCloseTo(
          mobileFooterRect.left + mobileFooterRect.width / 2,
          1,
        );
      });
    } finally {
      document.documentElement.classList.remove("wco");
      document.documentElement.style.fontSize = previousFontSize;
    }
  });
});

// regression: #19079
it("disables macOS window dragging in native fullscreen and restores it on exit", async () => {
  using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
  let setFullscreen: (fullscreen: boolean) => void;
  using _bridge = stubGlobal("desktopBridge", {
    getWindowFullscreenState: () => true,
    onWindowFullscreenStateChange: (listener: (fullscreen: boolean) => void) => {
      setFullscreen = listener;
      return () => {};
    },
    onMenuAction: () => () => {},
  });
  await using screen = await render(
    <AppSidebarLayout>
      <header className="drag-region" />
    </AppSidebarLayout>,
  );
  const titlebar = screen.getByRole("banner").element();
  const region = () => getComputedStyle(titlebar).getPropertyValue("-webkit-app-region");
  expect(region()).not.toBe("drag");
  await act(() => setFullscreen(false));
  expect(region()).toBe("drag");
});
