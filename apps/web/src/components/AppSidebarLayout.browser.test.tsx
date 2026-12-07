import "~/index.css";

import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { commands, page, userEvent } from "vite-plus/test/browser";
import { describe, expect, it, vi } from "vite-plus/test";

import { act, render } from "../../test/render";
import { __setClientSettingsForTests } from "../hooks/useSettings";
import { usePanelAnimationSettings, usePanelNavigationSuppression } from "../panelAnimations";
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

function PanelAnimationReader() {
  return (
    <output data-panel-animation-reader="">{String(usePanelAnimationSettings().active)}</output>
  );
}

function SuppressionProbe(props: { readonly navigationKey: string; readonly animated: boolean }) {
  return (
    <output>{String(usePanelNavigationSuppression(props.navigationKey, props.animated))}</output>
  );
}

function ShellRoute() {
  return (
    <AppSidebarLayout>
      <PanelAnimationReader />
      <Outlet />
    </AppSidebarLayout>
  );
}

/** Every value `read` took on after this call, in order; frames may pass between assertions. */
function recordChanges(target: Element, read: () => string | null) {
  const seen: Array<string | null> = [];
  let last = read();
  const observer = new MutationObserver(() => {
    const next = read();
    if (next !== last) seen.push(next);
    last = next;
  });
  observer.observe(target, {
    attributes: true,
    characterData: true,
    childList: true,
    subtree: true,
  });
  return { seen, [Symbol.dispose]: () => observer.disconnect() };
}

describe("panel animations across a navigation", () => {
  it("stay on until the next route renders, then hold off until it has painted", async () => {
    await page.viewport(1280, 800);
    __setClientSettingsForTests({ ...DEFAULT_CLIENT_SETTINGS, panelAnimationDurationMs: 200 });
    const loaded = Promise.withResolvers<null>();
    const root = createRootRoute({ component: ShellRoute });
    const router = createRouter({
      routeTree: root.addChildren([
        createRoute({ getParentRoute: () => root, path: "/", component: () => <p>First</p> }),
        createRoute({
          getParentRoute: () => root,
          path: "/next",
          loader: () => loaded.promise,
          component: () => <p>Next</p>,
        }),
      ]),
      history: createMemoryHistory({ initialEntries: ["/"] }),
      disableGlobalCatchBoundary: true,
    });
    await using screen = await render(<RouterProvider router={router} />, {
      router: false, // the routes under test are this router's
    });
    const wrapper = screen.container.querySelector('[data-slot="sidebar-wrapper"]')!;
    const reader = screen.container.querySelector("[data-panel-animation-reader]")!;
    await vi.waitFor(() => {
      expect(wrapper.getAttribute("data-panel-animations")).toBe("true");
      expect(reader.textContent).toBe("true");
    });
    using attribute = recordChanges(wrapper, () => wrapper.getAttribute("data-panel-animations"));
    using context = recordChanges(reader, () => reader.textContent);

    let navigation = Promise.resolve();
    await act(() => {
      navigation = router.navigate({ href: "/next" });
    });
    expect(router.state.location.pathname).toBe("/next");
    await expect.element(screen.getByText("First")).toBeInTheDocument();
    expect([attribute.seen, context.seen]).toEqual([[], []]);

    await act(async () => {
      loaded.resolve(null);
      await navigation;
    });
    await expect.element(screen.getByText("Next")).toBeInTheDocument();
    await vi.waitFor(() =>
      expect([attribute.seen, context.seen]).toEqual([
        ["false", "true"],
        ["false", "true"],
      ]),
    );
  });

  it("are never held off while they are switched off", async () => {
    await using screen = await render(<SuppressionProbe navigationKey="/a" animated={false} />);
    const output = screen.container.querySelector("output")!;
    expect(output.textContent).toBe("false");
    using suppressed = recordChanges(output, () => output.textContent);
    await screen.rerender(<SuppressionProbe navigationKey="/b" animated={false} />);
    expect(suppressed.seen).toEqual([]);
  });
});
