import type { ReactNode } from "react";
// bottega: Portal a read-only preview into a child document to test pop-out quoting and Select All.
import { createPortal } from "react-dom";
import { describe, expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import "~/index.css";

import { render } from "../../../test/render";

import { makeThreadOverlayAtom } from "~/components/chat/ChatOverlayHosts";
import { PortalContainerContext } from "~/components/ui/portal-container";
import { OwnerWindowContext } from "~/lib/ownerWindow";
import { getSyntaxHighlighterPromise } from "~/lib/syntaxHighlighting";
import { appAtomRegistry } from "~/rpc/atomRegistry";

// The pool starts its workers before showing any code, which can outlast a cold CI browser.
vi.mock(import("~/components/DiffWorkerPoolProvider"), () => ({
  DiffWorkerPoolProvider: ({ children }: { children?: ReactNode }) => <>{children}</>,
}));

import ReadOnlySourcePreview from "./ReadOnlySourcePreview";

const LINE_COUNT = 301;
const text = `${Array.from({ length: LINE_COUNT }, (_, index) => `line ${index + 1}`).join("\n")}\n`;

// The browser ignores a copy event's data unless the event is cancelled, and copies the selection itself.
function copiedText(target: Element) {
  const clipboardData = new DataTransfer();
  const handled = !target.dispatchEvent(
    new ClipboardEvent("copy", { clipboardData, bubbles: true, cancelable: true, composed: true }),
  );
  return handled ? clipboardData.getData("text/plain") : null;
}

describe("ReadOnlySourcePreview", () => {
  it("opens a find field on mod+f after a click in the file, as the editable view does", async () => {
    const source = 'export const needle = "findme";\n';
    await getSyntaxHighlighterPromise("typescript");
    await using screen = await render(
      <>
        <p>Surrounding workspace chrome</p>
        <div className="flex h-100 flex-col">
          <ReadOnlySourcePreview name="other.ts" text={source} />
        </div>
      </>,
    );
    const root = screen.container.querySelector("diffs-container")!.shadowRoot!;
    const firstRow = () => root.querySelector("[data-line]");
    await vi.waitFor(() => expect(firstRow()?.textContent).toContain("needle"));

    await userEvent.click(firstRow()!);
    await userEvent.keyboard("{ControlOrMeta>}f{/ControlOrMeta}");

    let findInput: HTMLInputElement | undefined;
    await vi.waitFor(() => {
      let active = document.activeElement;
      while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
      expect(active).toBeInstanceOf(HTMLInputElement);
      findInput = active as HTMLInputElement;
    });

    await userEvent.keyboard("findme");
    await vi.waitFor(() =>
      expect(Array.from(CSS.highlights.get("diffs-search-current") ?? [], String)).toEqual([
        "findme",
      ]),
    );

    // Mod+A inside the Find input keeps native input selection instead of selecting the file.
    await userEvent.keyboard("{ControlOrMeta>}a{/ControlOrMeta}");
    expect(findInput!.selectionStart).toBe(0);
    expect(findInput!.selectionEnd).toBe("findme".length);

    // Mod+A on a non-editable button inside the Find panel selects the source file, not page chrome.
    const searchPanel = screen.container.querySelector("[data-search-panel]")!;
    const matchCaseButton =
      searchPanel.shadowRoot!.querySelector<HTMLButtonElement>("button[aria-pressed]")!;
    matchCaseButton.focus();
    expect(searchPanel.shadowRoot!.activeElement).toBe(matchCaseButton);
    await userEvent.keyboard("{ControlOrMeta>}a{/ControlOrMeta}");
    expect(document.getSelection()?.toString()).not.toContain("Surrounding workspace chrome");
    expect(copiedText(firstRow()!)).toBe(source);

    // Dispatching copy on the Find input after whole-file Select All must not be hijacked by SourceSelection.
    expect(copiedText(findInput!)).toBeNull();

    findInput!.focus();
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() =>
      expect(screen.container.querySelector("[data-search-panel]")).toBeNull(),
    );
  });

  it("updates rendered text and search matches when text changes without remounting", async () => {
    await getSyntaxHighlighterPromise("typescript");
    await using screen = await render(
      <div className="flex h-100 flex-col">
        <ReadOnlySourcePreview name="stream.ts" text={"const first = 1;\n"} />
      </div>,
    );
    const root = screen.container.querySelector("diffs-container")!.shadowRoot!;
    await vi.waitFor(() => expect(root.textContent).toContain("first"));

    await screen.rerender(
      <div className="flex h-100 flex-col">
        <ReadOnlySourcePreview name="stream.ts" text={"const first = 1;\nconst second = 2;\n"} />
      </div>,
    );
    await vi.waitFor(() => expect(root.textContent).toContain("second"));

    await userEvent.click(root.querySelector("[data-line]")!);
    await userEvent.keyboard("{ControlOrMeta>}f{/ControlOrMeta}");
    await vi.waitFor(() => {
      let active = document.activeElement;
      while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
      expect(active).toBeInstanceOf(HTMLInputElement);
    });
    await userEvent.keyboard("second");
    await vi.waitFor(() =>
      expect(Array.from(CSS.highlights.get("diffs-search-current") ?? [], String)).toEqual([
        "second",
      ]),
    );
  });

  it("copies the whole file after Select All, wherever the preview is scrolled", async () => {
    // File paints nothing until the shared highlighter has loaded; once it has, mount renders synchronously.
    await getSyntaxHighlighterPromise("text");
    await using screen = await render(
      <>
        <p>Surrounding workspace chrome</p>
        <div className="flex h-100 flex-col">
          <ReadOnlySourcePreview name="notes.txt" text={text} wordWrap={false} />
        </div>
      </>,
    );
    const root = screen.container.querySelector("diffs-container")!.shadowRoot!;
    const rows = () => root.querySelectorAll("[data-line]");
    await vi.waitFor(() => expect(rows()[0]?.textContent).toBe("line 1"));
    // Only rows near the viewport are mounted, so the browser's own copy would stop there.
    expect(rows().length).toBeLessThan(LINE_COUNT);

    // Clicking the non-selectable line gutter focuses CodeView without placing a shadow caret.
    await userEvent.click(root.querySelector("[data-column-number]")!);
    await userEvent.keyboard("{ControlOrMeta>}a{/ControlOrMeta}");
    expect(document.getSelection()?.toString()).not.toContain("Surrounding workspace chrome");
    expect(copiedText(rows()[0]!)).toBe(text);
    expect(copiedText(document.activeElement!)).toBe(text);

    // One click inside the selection clears it, as it does anywhere else.
    await userEvent.click(rows()[2]!);
    expect(document.getSelection()?.isCollapsed).toBe(true);
    expect(copiedText(rows()[0]!)).toBeNull();

    document.getSelection()!.removeAllRanges();
    await userEvent.click(rows()[0]!);
    await userEvent.keyboard("{ControlOrMeta>}a{/ControlOrMeta}");
    expect(document.getSelection()?.toString()).not.toContain("Surrounding workspace chrome");
    expect(copiedText(rows()[0]!)).toBe(text);

    const scroller = screen.container.querySelector(".file-preview-virtualizer")!;
    scroller.scrollTop = scroller.scrollHeight;
    await vi.waitFor(() => expect(rows()[0]?.textContent).not.toBe("line 1"));
    expect(copiedText(rows()[0]!)).toBe(text);

    document.getSelection()!.removeAllRanges();
    await userEvent.click(rows()[rows().length - 1]!);
    await userEvent.keyboard("{ControlOrMeta>}a{/ControlOrMeta}");
    expect(copiedText(rows()[0]!)).toBe(text);

    // A selection that stops inside the mounted rows at either end stays the browser's to copy.
    const pre = root.querySelector("pre")!;
    const firstText = rows()[0]!.querySelector("span")!.firstChild!;
    const lastText = [...rows()]
      .findLast((row) => row.querySelector("span") !== null)!
      .querySelector("span")!.firstChild!;
    document.getSelection()!.setBaseAndExtent(pre, 0, lastText, 4);
    expect(copiedText(rows()[0]!)).toBeNull();
    document.getSelection()!.setBaseAndExtent(firstText, 4, pre, pre.childNodes.length);
    expect(copiedText(rows()[0]!)).toBeNull();
  });

  it("shows a floating Quote button for highlighted lines and emits the exact line range", async () => {
    const source = "line 1\nline 2\nline 3\nline 4\n";
    const onQuoteSelection = vi.fn();
    await getSyntaxHighlighterPromise("text");
    await using screen = await render(
      <div className="flex h-100 flex-col">
        <ReadOnlySourcePreview
          name="readonly.txt"
          text={source}
          wordWrap={false}
          onQuoteSelection={onQuoteSelection}
        />
      </div>,
    );
    const root = screen.container.querySelector("diffs-container")!.shadowRoot!;
    const rows = () => root.querySelectorAll<HTMLElement>("[data-line]");
    await vi.waitFor(() => expect(rows().length).toBeGreaterThanOrEqual(4));

    const startNode = rows()[1]!.querySelector("span")!.firstChild!;
    const endNode = rows()[3]!.querySelector("span")!.firstChild!;
    const scroller = screen.container.querySelector<HTMLElement>(".file-preview-virtualizer")!;
    scroller.dispatchEvent(
      new PointerEvent("pointerdown", { bubbles: true, button: 0, isPrimary: true }),
    );
    document.getSelection()!.setBaseAndExtent(startNode, 0, endNode, 6);
    document.dispatchEvent(new Event("selectionchange"));
    window.dispatchEvent(
      new PointerEvent("pointerup", { bubbles: true, button: 0, isPrimary: true }),
    );
    window.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, button: 0 }));

    const quoteButton = await vi.waitFor(() => {
      const button = document.querySelector<HTMLButtonElement>(
        '[data-file-selection-toolbar] button[aria-label="Quote selection in composer"]',
      );
      expect(button).not.toBeNull();
      return button!;
    });

    const dialog = makeThreadOverlayAtom<true>("test-file-dialog");
    appAtomRegistry.set(dialog, { threadKey: "environment:thread", value: true });
    await userEvent.click(quoteButton);
    expect(onQuoteSelection).toHaveBeenCalledWith({
      startLine: 2,
      endLine: 4,
      contents: source,
    });
    // The quote moves the cursor to the message box, so an open dialog would hide what is typed.
    expect(appAtomRegistry.get(dialog)).toBeNull();
    await vi.waitFor(() =>
      expect(document.querySelector("[data-file-selection-toolbar]")).toBeNull(),
    );
  });

  // bottega: Verify read-only file quoting and Select All use root.ownerDocument in child pop-out windows.
  it("quotes highlighted lines and handles Select All inside a child document", async () => {
    const source = "line 1\nline 2\nline 3\nline 4\n";
    const onQuoteSelection = vi.fn();
    await getSyntaxHighlighterPromise("text");

    const iframe = document.createElement("iframe");
    iframe.style.width = "640px";
    iframe.style.height = "480px";
    iframe.style.border = "0";
    document.body.append(iframe);
    using _cleanup = { [Symbol.dispose]: () => iframe.remove() };

    const childWindow = iframe.contentWindow! as Window & typeof globalThis;
    const childDocument = iframe.contentDocument!;
    // Wait for the iframe's initial layout and resize observation to settle before mounting the preview.
    await new Promise<void>((resolve) => {
      const observer = new childWindow.ResizeObserver(() => {
        if (childWindow.innerWidth === 640 && childWindow.innerHeight === 480) {
          observer.disconnect();
          resolve();
        }
      });
      observer.observe(childDocument.documentElement);
    });
    const style = childDocument.createElement("style");
    style.textContent =
      ".contents { display: contents; } .file-preview-virtualizer { flex: 1; min-height: 0; overflow: auto; }";
    childDocument.head.append(style);
    const mount = childDocument.createElement("div");
    mount.style.display = "flex";
    mount.style.flexDirection = "column";
    mount.style.height = "400px";
    childDocument.body.append(mount);

    await using _screen = await render(
      createPortal(
        <OwnerWindowContext.Provider value={childWindow}>
          <PortalContainerContext.Provider value={childDocument.body}>
            <ReadOnlySourcePreview
              name="readonly.txt"
              text={source}
              wordWrap={false}
              onQuoteSelection={onQuoteSelection}
            />
          </PortalContainerContext.Provider>
        </OwnerWindowContext.Provider>,
        mount,
      ),
    );

    const root = mount.querySelector("diffs-container")!.shadowRoot!;
    const rows = () => root.querySelectorAll<HTMLElement>("[data-line]");
    await vi.waitFor(() => expect(rows().length).toBeGreaterThanOrEqual(4));

    const startNode = rows()[1]!.querySelector("span")!.firstChild!;
    const endNode = rows()[3]!.querySelector("span")!.firstChild!;
    const scroller = mount.querySelector<HTMLElement>(".file-preview-virtualizer")!;
    scroller.dispatchEvent(
      new childWindow.PointerEvent("pointerdown", { bubbles: true, button: 0, isPrimary: true }),
    );
    childDocument.getSelection()!.setBaseAndExtent(startNode, 0, endNode, 6);
    childDocument.dispatchEvent(new childWindow.Event("selectionchange"));
    childWindow.dispatchEvent(
      new childWindow.PointerEvent("pointerup", { bubbles: true, button: 0, isPrimary: true }),
    );
    childWindow.dispatchEvent(new childWindow.MouseEvent("mouseup", { bubbles: true, button: 0 }));

    const quoteButton = await vi.waitFor(() => {
      const button = childDocument.querySelector<HTMLButtonElement>(
        '[data-file-selection-toolbar] button[aria-label="Quote selection in composer"]',
      );
      expect(button).not.toBeNull();
      return button!;
    });

    quoteButton.click();
    expect(onQuoteSelection).toHaveBeenCalledWith({
      startLine: 2,
      endLine: 4,
      contents: source,
    });

    // Select All selects inside the child document's selection rather than the main window.
    const isMac = /mac/i.test(navigator.platform);
    scroller.dispatchEvent(
      new childWindow.KeyboardEvent("keydown", {
        key: "a",
        metaKey: isMac,
        ctrlKey: !isMac,
        bubbles: true,
        cancelable: true,
      }),
    );
    const childSelection = childDocument.getSelection();
    expect(childSelection?.isCollapsed).toBe(false);
    expect(childSelection?.toString()).toContain("line 1");
    expect(childSelection?.toString()).toContain("line 4");
  });

  it("selects, copies, and quotes a read-only source preview rendered in a pop-out window", async () => {
    const source = `${Array.from({ length: 80 }, (_, index) => `line ${index + 1}`).join("\n")}\n`;
    const onQuoteSelection = vi.fn();
    await getSyntaxHighlighterPromise("text");

    const frame = document.createElement("iframe");
    document.body.append(frame);
    using _frame = { [Symbol.dispose]: () => frame.remove() };
    const popoutWin = frame.contentWindow!;
    const popoutDoc = frame.contentDocument!;
    popoutDoc.body.style.margin = "0";
    popoutDoc.body.style.overflow = "hidden";
    // A resize after the selection is made dismisses its actions, so sizing has to settle first.
    void popoutWin.innerWidth;
    const resized = new Promise((resolve) => {
      popoutWin.addEventListener("resize", resolve, { once: true });
    });
    frame.style.width = "360px";
    frame.style.height = "320px";
    await resized;

    await using _screen = await render(
      createPortal(
        <OwnerWindowContext value={popoutWin}>
          <div style={{ display: "flex", flexDirection: "column", height: "320px" }}>
            <ReadOnlySourcePreview
              name="popout.txt"
              text={source}
              wordWrap={false}
              onQuoteSelection={onQuoteSelection}
            />
          </div>
        </OwnerWindowContext>,
        popoutDoc.body,
      ),
    );

    const root = await vi.waitFor(() => {
      const shadow = popoutDoc.querySelector("diffs-container")?.shadowRoot;
      expect(shadow).toBeTruthy();
      return shadow!;
    });
    const rows = () => root.querySelectorAll<HTMLElement>("[data-line]");
    await vi.waitFor(() => expect(rows()[0]?.textContent).toBe("line 1"));

    // Highlight lines 2-4 in the pop-out document and trigger Quote.
    const startNode = rows()[1]!.querySelector("span")!.firstChild!;
    const endNode = rows()[3]!.querySelector("span")!.firstChild!;
    const scroller = popoutDoc.querySelector<HTMLElement>(".file-preview-virtualizer")!;
    scroller.dispatchEvent(
      new PointerEvent("pointerdown", { bubbles: true, button: 0, isPrimary: true }),
    );
    popoutDoc.getSelection()!.setBaseAndExtent(startNode, 0, endNode, 6);
    popoutDoc.dispatchEvent(new Event("selectionchange"));
    popoutWin.dispatchEvent(
      new PointerEvent("pointerup", { bubbles: true, button: 0, isPrimary: true }),
    );
    popoutWin.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, button: 0 }));

    const quoteButton = await vi.waitFor(() => {
      const button = popoutDoc.querySelector<HTMLButtonElement>(
        '[data-file-selection-toolbar] button[aria-label="Quote selection in composer"]',
      );
      expect(button).not.toBeNull();
      return button!;
    });
    quoteButton.click();
    expect(onQuoteSelection).toHaveBeenCalledWith({
      startLine: 2,
      endLine: 4,
      contents: source,
    });

    // Mod+A on the pop-out scroll container selects and copies the preview.
    scroller.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "a",
        ctrlKey: !navigator.platform.toLowerCase().includes("mac"),
        metaKey: navigator.platform.toLowerCase().includes("mac"),
        bubbles: true,
        cancelable: true,
        composed: true,
      }),
    );
    const clipboardData = new DataTransfer();
    const handled = !rows()[0]!.dispatchEvent(
      new ClipboardEvent("copy", {
        clipboardData,
        bubbles: true,
        cancelable: true,
        composed: true,
      }),
    );
    expect(handled).toBe(true);
    expect(clipboardData.getData("text/plain")).toBe(source);
  });
});
