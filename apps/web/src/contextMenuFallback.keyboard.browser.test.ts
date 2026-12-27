// bottega: Load Tailwind styles so scrolling quick-action tooltip placement uses real CSS layout.
import "~/index.css";
// bottega: Exercise the same time and letter actions as the thread menus.
import { mSource } from "gt-react";
import { buildSnoozeActions } from "./bottega/snooze/snoozeActions";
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
  // Chromium sends mouseenter without a mousemove when a menu opens under a still pointer.
  const third = showContextMenuFallback([...items, { id: "delete", label: "Delete" }]);
  press("Home");
  [...document.querySelectorAll("button")]
    .find((button) => button.textContent === "Delete")!
    .dispatchEvent(new MouseEvent("mouseenter"));
  press("Enter");
  await expect(third).resolves.toBe("rename");
});

// bottega: Each snooze time has two independent targets at the same menu depth.
it("keeps time and letter choices on the same row for pointer and keyboard input", async () => {
  using fixture = setup();
  await page.viewport(1120, 700);
  const children = buildSnoozeActions(
    Array.from({ length: 8 }, (_, index) => ({
      id: `at:tomorrow:${10 + index}:00`,
      label: "Tomorrow",
      whenLabel: `${10 + index}:00`,
      snoozedUntil: `2099-04-11T${10 + index}:00:00Z`,
    })),
    mSource,
  );
  const open = () => {
    const result = showContextMenuFallback(
      [{ id: "snooze", label: "Snooze", children }],
      { x: 560, y: 26 },
      "keyboard",
    );
    press("ArrowRight");
    return result;
  };
  const time = page.getByRole("menuitem", { name: "Tomorrow, 10:00", exact: true });
  const letter = page.getByRole("menuitem", { name: "Write a letter · Tomorrow, 10:00" });
  const first = open();
  expect(time.element()).toHaveFocus();
  expect(page.getByRole("menuitem", { name: "Write to your future self" }).query()).toBeNull();
  const timeRect = time.element().getBoundingClientRect();
  const letterRect = letter.element().getBoundingClientRect();
  expect(letterRect.top).toBe(timeRect.top);
  expect(letterRect.left).toBeGreaterThanOrEqual(timeRect.right);
  await letter.hover();
  const tooltip = page.getByRole("tooltip", { name: "Write to your future self" });
  await expect.element(tooltip).toBeVisible();
  expect(tooltip.element().getBoundingClientRect().left).toBeGreaterThanOrEqual(letterRect.right);
  await letter.click();
  await expect(first).resolves.toBe("snooze:letter:at:tomorrow:10:00");
  expect(tooltip.query()).toBeNull();
  expect(fixture.origin).toHaveFocus();

  const second = open();
  await time.click();
  await expect(second).resolves.toBe("snooze:at:tomorrow:10:00");

  // With no room on the right, keep the last button clear of its tooltip.
  await page.viewport(960, 360);
  const third = open();
  press("ArrowRight");
  expect(letter.element()).toHaveFocus();
  press("ArrowDown");
  expect(
    page.getByRole("menuitem", { name: "Write a letter · Tomorrow, 11:00" }).element(),
  ).toHaveFocus();
  press("ArrowUp");
  press("ArrowLeft");
  expect(time.element()).toHaveFocus();
  press("End");
  press("ArrowRight");
  const custom = page.getByRole("menuitem", { name: /Write a letter · Custom/ }).element();
  expect(custom).toHaveFocus();
  expect(tooltip.element().getBoundingClientRect().bottom).toBeLessThanOrEqual(
    custom.getBoundingClientRect().top,
  );
  press("Enter");
  await expect(third).resolves.toBe("snooze:letter:custom");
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
