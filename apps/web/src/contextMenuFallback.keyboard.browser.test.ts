// bottega: Load Tailwind styles so scrolling quick-action tooltip placement uses real CSS layout.
import "~/index.css";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import {
  dismissContextMenu,
  isContextMenuOpen,
  showContextMenuFallback,
} from "./contextMenuFallback";

const items = [
  { id: "heading", label: "Thread actions", header: true },
  { id: "disabled", label: "Unavailable", disabled: true },
  { id: "rename", label: "Rename" },
  { id: "pin", label: "Pinned", checked: true, separatorBefore: true },
  {
    id: "copy",
    label: "Copy",
    children: [
      { id: "copy-unavailable", label: "Unavailable copy", disabled: true },
      { id: "path", label: "Path" },
      { id: "branch", label: "Branch" },
    ],
  },
];

function setup() {
  const origin = document.createElement("button");
  origin.textContent = "Selected thread";
  document.body.append(origin);
  origin.focus();
  return {
    origin,
    [Symbol.dispose]() {
      dismissContextMenu();
      origin.remove();
    },
  };
}

function press(key: string, shiftKey = false) {
  const event = new KeyboardEvent("keydown", { key, shiftKey, bubbles: true, cancelable: true });
  document.activeElement!.dispatchEvent(event);
  return event;
}

const label = () => document.activeElement?.textContent;

it("opens and cancels one submenu level at a time, then returns to the thread", async () => {
  using fixture = setup();
  const result = showContextMenuFallback(items);
  press("End");
  const parent = document.activeElement;
  press("ArrowRight");
  expect(label()).toBe("Path");
  press("ArrowLeft");
  expect(document.activeElement).toBe(parent);
  press("Enter");
  expect(label()).toBe("Path");
  press("Escape");
  expect(document.activeElement).toBe(parent);
  expect(isContextMenuOpen()).toBe(true);
  press("Escape");
  expect(document.activeElement).toBe(fixture.origin);
  await expect(result).resolves.toBeNull();
});

it("activates the focused action with Space or Enter", async () => {
  using _fixture = setup();
  const first = showContextMenuFallback(items);
  press(" ");
  await expect(first).resolves.toBe("rename");
  const second = showContextMenuFallback(items);
  press("Enter");
  await expect(second).resolves.toBe("rename");
});

// bottega: Verify keyboard navigation, floating shortcut tooltips, scrolling repositioning, and activation across the quick-action bar.
it("navigates the adaptive quick-action bar with arrows and activates the selected item", async () => {
  using _fixture = setup();
  await page.viewport(600, 270);
  const quickMenu = [
    {
      id: "pin",
      label: "Pin thread",
      shortLabel: "Pin",
      detail: "⇧⌘P",
      icon: "pin",
      quickAction: true,
    },
    {
      id: "settle",
      label: "Settle thread",
      shortLabel: "Settle",
      detail: "⇧⌘S",
      icon: "circle-check",
      quickAction: true,
    },
    {
      id: "popout",
      label: "Pop out into window",
      shortLabel: "Pop out",
      icon: "square-arrow-out-up-right",
      quickAction: true,
    },
    { id: "rename", label: "Rename", icon: "pencil" },
    ...Array.from({ length: 12 }, (_, index) => ({
      id: `extra-${index}` as const,
      label: `Extra action ${index + 1}`,
    })),
  ] as const;

  const result = showContextMenuFallback(quickMenu, { x: 20, y: 120 }, "keyboard");

  const quickButtons = [
    ...document.querySelectorAll<HTMLButtonElement>("[data-context-menu-quick-action]"),
  ];
  expect(quickButtons).toHaveLength(3);
  expect(
    quickButtons.every(
      (button) => button.querySelector("[data-context-menu-quick-shortcut]") === null,
    ),
  ).toBe(true);

  const tooltip = () => document.querySelector<HTMLElement>("[data-context-menu-quick-tooltip]");
  const tooltipShortcut = () =>
    tooltip()?.querySelector<HTMLElement>("[data-context-menu-quick-shortcut]")?.textContent ??
    null;

  expect(document.activeElement?.getAttribute("aria-label")).toBe("Pin thread, ⇧⌘P");
  expect(document.activeElement?.getAttribute("title")).toBeNull();
  expect(tooltip()?.textContent).toContain("Pin thread");
  expect(tooltipShortcut()).toBe("⇧⌘P");

  // Jumping to the bottom and back to Home scrolls the menu; the tooltip must stay onscreen without covering Pin.
  const scrollContainer = document.querySelector<HTMLElement>("[data-context-menu]")!
    .firstElementChild as HTMLElement;
  press("End");
  expect(scrollContainer.scrollTop).toBeGreaterThan(0);
  expect(tooltip()).toBeNull();
  press("Home");
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Pin thread, ⇧⌘P");
  await vi.waitFor(() => {
    const pinRect = quickButtons[0]!.getBoundingClientRect();
    const tooltipRect = tooltip()!.getBoundingClientRect();
    expect(tooltipRect.top).toBeGreaterThanOrEqual(0);
    expect(tooltipRect.bottom).toBeLessThanOrEqual(window.innerHeight);
    expect(tooltipRect.bottom <= pinRect.top || tooltipRect.top >= pinRect.bottom).toBe(true);
  });

  press("ArrowRight");
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Settle thread, ⇧⌘S");
  expect(tooltip()?.textContent).toContain("Settle thread");
  expect(tooltipShortcut()).toBe("⇧⌘S");
  press("ArrowRight");
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Pop out into window");
  expect(tooltip()?.textContent).toContain("Pop out into window");
  expect(tooltipShortcut()).toBeNull();
  press("ArrowDown");
  expect(label()).toBe("Rename");
  expect(tooltip()).toBeNull();
  press("ArrowUp");
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Pin thread, ⇧⌘P");
  expect(tooltipShortcut()).toBe("⇧⌘P");
  press("ArrowRight");
  press("Enter");
  await expect(result).resolves.toBe("settle");
  expect(tooltip()).toBeNull();
});
