import { expect, it } from "vite-plus/test";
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

// bottega: Verify keyboard navigation and activation across the adaptive horizontal quick-action bar.
it("navigates the adaptive quick-action bar with arrows and activates the selected item", async () => {
  using _fixture = setup();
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
  ] as const;

  const result = showContextMenuFallback(quickMenu, { x: 20, y: 20 }, "keyboard");

  expect(document.activeElement?.getAttribute("aria-label")).toBe("Pin thread, ⇧⌘P");
  expect(document.activeElement?.getAttribute("title")).toBe("Pin thread (⇧⌘P)");
  expect(
    document.activeElement?.querySelector("[data-context-menu-quick-shortcut]")?.textContent,
  ).toBe("⇧⌘P");
  press("ArrowRight");
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Settle thread, ⇧⌘S");
  press("ArrowRight");
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Pop out into window");
  press("ArrowDown");
  expect(label()).toBe("Rename");
  press("ArrowUp");
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Pin thread, ⇧⌘P");
  press("ArrowRight");
  press("Enter");
  await expect(result).resolves.toBe("settle");
});
