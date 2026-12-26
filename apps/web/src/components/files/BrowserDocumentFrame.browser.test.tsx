import {
  FILE_PREVIEW_SCROLL_SCRIPT,
  HTML_RENDER_ESCAPE_SCRIPT,
  HTML_RENDER_SELECTION_SCRIPT,
  injectHtmlRenderBootstrap,
  readFilePreviewScroll,
} from "@t3tools/shared/htmlRender";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { createPortal } from "react-dom";
import { describe, expect, it, vi } from "vite-plus/test";
import { cdp, page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { OwnerWindowContext } from "~/lib/ownerWindow";
import { render } from "../../../test/render";

import { HtmlRenderDialog } from "../chat/HtmlRenderDialog";
import { BrowserDocumentFrame, HtmlRenderDocument } from "./BrowserDocumentFrame";
import { PreviewPositionKey } from "./previewPosition";

const links = vi.hoisted(() => ({
  openLink: vi.fn(async () => undefined),
  openChangeRequestLink: vi.fn(() => false),
  openIssueLink: vi.fn(() => true),
}));
vi.mock("~/browser/useOpenLink", () => ({ useOpenLink: () => links.openLink }));
vi.mock("~/lib/openPullRequestLink", () => ({
  useOpenChangeRequestLink: () => links.openChangeRequestLink,
}));
vi.mock("~/lib/openIssueLink", () => ({ useOpenIssueLink: () => links.openIssueLink }));
vi.mock(import("~/state/server"), async (original) => {
  const actual = await original();
  const { Atom } = await import("effect/reactivity");
  const { compileResolvedKeybindingsConfig } = await import("@t3tools/shared/keybindings");
  const keybindings = compileResolvedKeybindingsConfig([
    { key: "ctrl+shift+u", command: "chat.citeSelection" },
    { key: "mod+shift+]", command: "thread.next" },
    { key: "mod+f", command: "preview.find", when: "previewFocus" },
    { key: "mod+f", command: "chat.find", when: "!previewFocus" },
  ]);
  return { ...actual, primaryServerKeybindingsAtom: Atom.make(keybindings) };
});

const sizeChanged = (height: number) => ({
  jsonrpc: "2.0",
  method: "ui/notifications/size-changed",
  params: { height },
});

describe("HtmlRenderDocument", () => {
  it("offers the same selection toolbar for preview text as for replies", async () => {
    const html =
      injectHtmlRenderBootstrap(`<!doctype html><html><body style="margin:0;height:1500px"><span style="position:absolute;top:276px">Revenue</span><script>
      addEventListener("message", ({ data }) => {
        const shortcuts = data.params?.shortcuts;
        if (shortcuts) parent.postMessage({ canCite: shortcuts.some(({ key }) => key === "u") }, "*");
      });
    </script></body></html>`);
    let canCite: boolean | undefined;
    const listener = new AbortController();
    using _listener = { [Symbol.dispose]: () => listener.abort() };
    window.addEventListener("message", ({ data }) => (canCite = data?.canCite ?? canCite), {
      signal: listener.signal,
    });
    const src = URL.createObjectURL(
      new Blob([html, HTML_RENDER_SELECTION_SCRIPT], { type: "text/html" }),
    );
    using _url = { [Symbol.dispose]: () => URL.revokeObjectURL(src) };
    const onCite = vi.fn(() => true);
    const onAskInSideChat = vi.fn(() => true);
    await using screen = await render(
      <div data-testid="scrollport" style={{ height: 300, overflowY: "auto" }}>
        <div className="relative" style={{ height: 1500 }}>
          <HtmlRenderDocument
            src={src}
            title="Chart"
            className="block size-full"
            onCite={onCite}
            onAskInSideChat={onAskInSideChat}
          />
        </div>
      </div>,
    );
    const revenue = page.frameLocator(screen.getByTitle("Chart")).getByText("Revenue");
    await revenue.dblClick();
    const cite = screen.getByRole("button", { name: "Cite selection in composer" });
    // The page forwards the Cite shortcut only once it has heard of it, which can be after the menu shows.
    const selectRevenue = async () => {
      await vi.waitFor(() => expect(canCite).toBe(false));
      await revenue.dblClick();
      await expect.element(cite).toBeVisible();
      await vi.waitFor(() => expect(canCite).toBe(true));
    };
    await expect.element(cite).toBeVisible();
    const menu = screen.getByRole("toolbar", { name: "Selection actions" });
    expect(menu.element().getBoundingClientRect().bottom).toBeLessThanOrEqual(
      screen.getByTestId("scrollport").element().getBoundingClientRect().bottom,
    );
    await menu.getByRole("button", { name: "Ask in side chat" }).click();
    expect(onAskInSideChat).toHaveBeenCalledWith("Revenue");
    expect(onCite).not.toHaveBeenCalled();
    await expect.element(menu).not.toBeInTheDocument();
    await revenue.click();
    await revenue.dblClick();
    await expect.element(cite).toBeVisible();
    await userEvent.keyboard("{Tab}");
    await expect.element(cite).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    expect(onCite).toHaveBeenCalledWith("Revenue", undefined);
    await expect.element(cite).not.toBeInTheDocument();

    await selectRevenue();
    const chord = { modifiers: 10, key: "U", code: "KeyU", windowsVirtualKeyCode: 85 };
    await cdp().send("Input.dispatchKeyEvent", { ...chord, type: "rawKeyDown" });
    await expect.element(menu).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await cdp().send("Input.dispatchKeyEvent", { ...chord, type: "keyUp" });
    expect(onCite).toHaveBeenCalledTimes(1);

    await revenue.click();
    await selectRevenue();
    await cdp().send("Input.dispatchKeyEvent", { ...chord, type: "rawKeyDown" });
    await expect.element(menu).toHaveFocus();
    await cdp().send("Input.dispatchKeyEvent", { ...chord, type: "keyUp" });
    await vi.waitFor(() => expect(onCite).toHaveBeenCalledTimes(2));
    await expect.element(cite).not.toBeInTheDocument();

    await selectRevenue();
    await userEvent.keyboard("{Control>}{Shift>}{u>}");
    await expect.element(menu).toHaveFocus();
    await userEvent.keyboard("{/Shift}{/Control}");
    expect(onCite).toHaveBeenCalledTimes(2);
    await userEvent.keyboard("{/u}");
    await vi.waitFor(() => expect(onCite).toHaveBeenCalledTimes(3));
  });

  it("closes the selection toolbar of an inline preview on Escape", async () => {
    const html = injectHtmlRenderBootstrap(`<!doctype html><html><body><span>Revenue</span><script>
      addEventListener("keydown", ({ key }) => parent.postMessage({ pressed: key }, "*"));
    </script></body></html>`);
    const pressed = vi.fn();
    const listener = new AbortController();
    using _listener = { [Symbol.dispose]: () => listener.abort() };
    window.addEventListener("message", ({ data }) => data?.pressed && pressed(data.pressed), {
      signal: listener.signal,
    });
    const src = URL.createObjectURL(
      new Blob([html, HTML_RENDER_SELECTION_SCRIPT], { type: "text/html" }),
    );
    using _url = { [Symbol.dispose]: () => URL.revokeObjectURL(src) };
    await using screen = await render(
      <HtmlRenderDocument src={src} title="Chart" onCite={() => true} />,
    );
    await page.frameLocator(screen.getByTitle("Chart")).getByText("Revenue").dblClick();
    const cite = screen.getByRole("button", { name: "Cite selection in composer" });
    await expect.element(cite).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(pressed).toHaveBeenCalledWith("Escape"));
    await expect.element(cite).not.toBeInTheDocument();
  });

  it("closes the selection toolbar when the preview scrolls while the toolbar has focus", async () => {
    const html = injectHtmlRenderBootstrap(
      `<!doctype html><html><body style="margin:0;height:3000px"><span style="position:absolute;top:100px">Revenue</span><script>
        addEventListener("message", ({ data }) => data === "scroll" && scrollBy(0, 40));
        addEventListener("scroll", () => parent.postMessage({ scrolledTo: scrollY }, "*"));
      </script></body></html>`,
    );
    const scrolled = vi.fn();
    const listener = new AbortController();
    using _listener = { [Symbol.dispose]: () => listener.abort() };
    window.addEventListener("message", ({ data }) => data?.scrolledTo && scrolled(), {
      signal: listener.signal,
    });
    const src = URL.createObjectURL(
      new Blob([html, HTML_RENDER_SELECTION_SCRIPT], { type: "text/html" }),
    );
    using _url = { [Symbol.dispose]: () => URL.revokeObjectURL(src) };
    await using screen = await render(
      <div style={{ height: 300 }}>
        <HtmlRenderDocument src={src} title="Chart" onCite={() => true} />
      </div>,
    );
    const frame = screen.getByTitle("Chart");
    await page.frameLocator(frame).getByText("Revenue").dblClick();
    const cite = screen.getByRole("button", { name: "Cite selection in composer" });
    await expect.element(cite).toBeVisible();
    await userEvent.tab();
    await expect.element(cite).toHaveFocus();
    (frame.element() as HTMLIFrameElement).contentWindow?.postMessage("scroll", "*");
    await vi.waitFor(() => expect(scrolled).toHaveBeenCalled());
    await expect.element(cite).not.toBeInTheDocument();
  });

  it("focuses the fullscreen document and closes on an unhandled Escape", async () => {
    const reported = vi.fn();
    const listener = new AbortController();
    using _listener = { [Symbol.dispose]: () => listener.abort() };
    window.addEventListener("message", (event) => reported(event.data), {
      signal: listener.signal,
    });
    const html =
      injectHtmlRenderBootstrap(`<!doctype html><html><body><script>
      parent.postMessage("Preview loaded", "*");
      document.addEventListener("keydown", (event) => {
        if (event.key !== "Escape" || document.body.dataset.escaped) return;
        event.preventDefault();
        document.body.dataset.escaped = "true";
        parent.postMessage("Preview handled Escape", "*");
      });
    </script></body></html>`) + HTML_RENDER_ESCAPE_SCRIPT;
    const src = URL.createObjectURL(new Blob([html], { type: "text/html" }));
    using _url = { [Symbol.dispose]: () => URL.revokeObjectURL(src) };
    const onClose = vi.fn();
    await using _screen = await render(
      <HtmlRenderDialog
        src={src}
        htmlRender={{ attachmentId: "report", title: "Report", height: 300 }}
        onClose={onClose}
      />,
    );

    const frame = page.getByRole("dialog").getByTitle("Report");
    await vi.waitFor(() => expect(reported).toHaveBeenCalledWith("Preview loaded"));
    await expect.element(frame).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(reported).toHaveBeenCalledWith("Preview handled Escape"));
    expect(onClose).not.toHaveBeenCalled();

    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  });

  it("reports the rounded-up height at each frame width and ignores other windows", async () => {
    using pageUrl = (() => {
      const page = injectHtmlRenderBootstrap(
        '<!doctype html><html style="width:250px;height:600.4px"><body></body></html>',
      );
      const url = URL.createObjectURL(new Blob([page], { type: "text/html" }));
      return { url, [Symbol.dispose]: () => URL.revokeObjectURL(url) };
    })();
    const onContentHeight = vi.fn();
    await using screen = await render(
      <HtmlRenderDocument src={pageUrl.url} title="Report" onContentHeight={onContentHeight} />,
    );

    const frame = screen.getByTitle("Report").element() as HTMLIFrameElement;
    await vi.waitFor(() =>
      expect(onContentHeight).toHaveBeenCalledWith(601, { width: frame.clientWidth, height: 601 }),
    );

    const nextWidth = frame.clientWidth + 100;
    frame.style.width = `${nextWidth}px`;
    await vi.waitFor(() =>
      expect(onContentHeight).toHaveBeenCalledWith(601, { width: nextWidth, height: 601 }),
    );

    // Listeners run in registration order, so once this one sees the message the frame's has too.
    const delivered = new Promise<void>((resolve) =>
      window.addEventListener("message", () => resolve(), { once: true }),
    );
    window.postMessage(sizeChanged(999), "*");
    await delivered;
    expect(onContentHeight).toHaveBeenCalledTimes(2);
  });

  it("opens a clicked issue link beside the thread, as chat Markdown does", async () => {
    const issueUrl = "https://github.com/pingdotgg/t3code/issues/41939";
    const html = injectHtmlRenderBootstrap(
      `<!doctype html><html><body><a href="${issueUrl}">Issue #41939</a></body></html>`,
    );
    const src = URL.createObjectURL(new Blob([html], { type: "text/html" }));
    using _url = { [Symbol.dispose]: () => URL.revokeObjectURL(src) };
    const threadRef = scopeThreadRef(EnvironmentId.make("local"), ThreadId.make("thread"));
    await using screen = await render(
      <HtmlRenderDocument src={src} title="Links" threadRef={threadRef} />,
    );

    await page.frameLocator(screen.getByTitle("Links")).getByRole("link").click();

    // The frame tries the pull request handler first, then settles the click in the same call.
    await vi.waitFor(() => expect(links.openChangeRequestLink).toHaveBeenCalled());
    expect(links.openLink).not.toHaveBeenCalled();
    expect(links.openIssueLink).toHaveBeenCalledWith(
      expect.anything(),
      issueUrl,
      threadRef.environmentId,
    );
  });

  it("cancels a clicked thread link so the frame does not navigate away from the report", async () => {
    const html = injectHtmlRenderBootstrap(`<!doctype html><html><body>
      <a href="t3-thread://v2/environment/thread">Open owner</a>
      <script>
        document.addEventListener("click", (event) => {
          parent.postMessage({ linkClick: true, cancelled: event.defaultPrevented }, "*");
        });
      </script>
    </body></html>`);
    const src = URL.createObjectURL(new Blob([html], { type: "text/html" }));
    using _url = { [Symbol.dispose]: () => URL.revokeObjectURL(src) };
    const reported = vi.fn();
    const listener = new AbortController();
    using _listener = { [Symbol.dispose]: () => listener.abort() };
    window.addEventListener(
      "message",
      (event) => {
        if (event.data?.linkClick) reported(event.data.cancelled);
      },
      { signal: listener.signal },
    );
    await using screen = await render(<HtmlRenderDocument src={src} title="Report" />);

    await page.frameLocator(screen.getByTitle("Report")).getByRole("link").click();

    await vi.waitFor(() => expect(reported).toHaveBeenCalled());
    expect(reported).toHaveBeenCalledWith(true);
  });

  it("forwards Ctrl+Shift+] typed as } on a Japanese keyboard", async () => {
    using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("Linux x86_64");
    const html = injectHtmlRenderBootstrap(`<!doctype html><html><body><p>Loading</p><script>
      addEventListener("message", (event) => {
        if (event.data?.params?.shortcuts) document.querySelector("p").textContent = "Ready";
      });
    </script></body></html>`);
    const src = URL.createObjectURL(new Blob([html], { type: "text/html" }));
    using _url = { [Symbol.dispose]: () => URL.revokeObjectURL(src) };
    const forwarded = vi.fn();
    await using screen = await render(<HtmlRenderDocument src={src} title="Keys" />);
    const frame = screen.getByTitle("Keys");
    (frame.element() as HTMLIFrameElement).addEventListener("keydown", (event) =>
      forwarded(event.key),
    );

    await page.frameLocator(frame).getByText("Ready").click();
    // JIS types "}" on the Backslash key with Shift; ctrl (2) + shift (8).
    for (const type of ["rawKeyDown", "keyUp"] as const) {
      await cdp().send("Input.dispatchKeyEvent", {
        type,
        modifiers: 10,
        key: "}",
        code: "Backslash",
        windowsVirtualKeyCode: 221,
      });
    }

    await vi.waitFor(() => expect(forwarded).toHaveBeenCalledWith("}"));
  });

  it("forwards Ctrl+F from a focused HTML render inside a thread pop-out", async () => {
    using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("Linux x86_64");
    const html = injectHtmlRenderBootstrap(`<!doctype html><html><body><p>Ready</p><script>
      addEventListener("message", (event) => {
        if (event.data?.params?.shortcuts) parent.postMessage("shortcuts-received", "*");
      });
    </script></body></html>`);
    const src = URL.createObjectURL(new Blob([html], { type: "text/html" }));
    using _url = { [Symbol.dispose]: () => URL.revokeObjectURL(src) };
    const popout = document.createElement("iframe");
    popout.title = "Pop-out";
    popout.style.cssText = "width: 400px; height: 300px; border: 0;";
    document.body.append(popout);
    using _popout = { [Symbol.dispose]: () => popout.remove() };
    const popoutWindow = popout.contentWindow;
    if (popoutWindow === null) throw new Error("expected pop-out iframe window");
    const receivedShortcuts = vi.fn();
    const onPopoutMessage = (event: MessageEvent) => {
      if (event.data === "shortcuts-received") receivedShortcuts();
    };
    popoutWindow.addEventListener("message", onPopoutMessage);
    using _listener = {
      [Symbol.dispose]: () => popoutWindow.removeEventListener("message", onPopoutMessage),
    };
    const forwarded = vi.fn();
    await using _screen = await render(
      createPortal(
        <OwnerWindowContext value={popoutWindow}>
          <HtmlRenderDocument src={src} title="Pop-out keys" />
        </OwnerWindowContext>,
        popoutWindow.document.body,
      ),
    );
    const renderFrame = popoutWindow.document.querySelector<HTMLIFrameElement>(
      'iframe[title="Pop-out keys"]',
    );
    if (renderFrame === null) throw new Error("expected HTML render iframe");
    renderFrame.addEventListener("keydown", (event) => forwarded(event.key));

    await vi.waitFor(() => expect(receivedShortcuts).toHaveBeenCalled());
    const outer = window.frameElement?.getBoundingClientRect() ?? { left: 0, top: 0 };
    const popoutBox = popout.getBoundingClientRect();
    const renderBox = renderFrame.getBoundingClientRect();
    const clickX = outer.left + popoutBox.left + renderBox.left + 20;
    const clickY = outer.top + popoutBox.top + renderBox.top + 20;
    for (const type of ["mousePressed", "mouseReleased"] as const) {
      await cdp().send("Input.dispatchMouseEvent", {
        type,
        x: clickX,
        y: clickY,
        button: "left",
        buttons: type === "mouseReleased" ? 0 : 1,
        clickCount: 1,
      });
    }
    await vi.waitFor(() => expect(popoutWindow.document.activeElement).toBe(renderFrame));
    // Ctrl (2); as by default, mod+f is bound to both chat.find and preview.find.
    for (const type of ["rawKeyDown", "keyUp"] as const) {
      await cdp().send("Input.dispatchKeyEvent", {
        type,
        modifiers: 2,
        key: "f",
        code: "KeyF",
        windowsVirtualKeyCode: 70,
      });
    }

    await vi.waitFor(() => expect(forwarded).toHaveBeenCalledWith("f"));
  });

  it("opens the visible image beneath opacity-zero stacked images", async () => {
    const swatch = (color: string) =>
      `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="${color}"/></svg>`)}`;
    const html = injectHtmlRenderBootstrap(`<!doctype html><html><head><style>
      .stage { position: relative; width: 80px; height: 80px; }
      .stage > img, .stage > div { position: absolute; inset: 0; width: 80px; height: 80px; }
      .slide { opacity: 0; }
      .slide.on { opacity: 1; }
      .slide img { width: 80px; height: 80px; }
    </style></head><body>
      <div id="wrapped" class="stage">
        <div class="slide on"><img alt="Riviera" src="${swatch("#1b7a8c")}"></div>
        <div class="slide"><img alt="Hidden" src="${swatch("#333333")}"></div>
      </div>
      <div id="mutating" class="stage">
        <img alt="Underneath" src="${swatch("#2d6a4f")}">
        <img id="fader" alt="Top" src="${swatch("#d97706")}">
      </div>
      <script>
        document.getElementById("fader").addEventListener("click", (event) => {
          event.currentTarget.style.opacity = "0";
        });
      </script>
    </body></html>`);
    const src = URL.createObjectURL(new Blob([html], { type: "text/html" }));
    using _url = { [Symbol.dispose]: () => URL.revokeObjectURL(src) };
    await using screen = await render(
      <HtmlRenderDocument src={src} title="Gallery" className="h-72 w-60" />,
    );

    const frame = page.frameLocator(screen.getByTitle("Gallery"));
    await frame.getByAltText("Hidden").click();
    await expect
      .element(page.getByRole("dialog").getByRole("img", { name: "Riviera" }))
      .toBeVisible();
    // bottega: ExpandedImageDialog labels its close button "Close".
    await page.getByRole("button", { name: "Close" }).click();
    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();

    await frame.getByAltText("Top").click();
    await expect.element(page.getByRole("dialog").getByRole("img", { name: "Top" })).toBeVisible();
  });

  it("leaves images the page zooms in place to the page", async () => {
    const swatch = (color: string) =>
      `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="${color}"/></svg>`)}`;
    const html = injectHtmlRenderBootstrap(`<!doctype html><html><head><style>
      img { display: block; width: 40px; height: 40px; }
      #eased { transition: transform 1s 200ms; }
      #eased.zoomed { transform: scale(2); }
      #faded { transition: filter 1s; }
      #faded.selected { filter: brightness(0.5); }
    </style></head><body>
      <img id="resized" alt="Resized" src="${swatch("#1b7a8c")}">
      <img id="eased" alt="Eased" src="${swatch("#d97706")}">
      <img id="faded" alt="Faded" src="${swatch("#2d6a4f")}">
      <script>
        document.getElementById("resized").addEventListener("click", (event) => {
          event.currentTarget.style.width = "80px";
          parent.postMessage("zoomed resized", "*");
        });
        document.getElementById("eased").addEventListener("click", (event) => {
          event.currentTarget.classList.add("zoomed");
          parent.postMessage("zoomed eased", "*");
        });
        document.getElementById("faded").addEventListener("click", (event) => {
          event.currentTarget.classList.add("selected");
        });
      </script>
    </body></html>`);
    const src = URL.createObjectURL(new Blob([html], { type: "text/html" }));
    using _url = { [Symbol.dispose]: () => URL.revokeObjectURL(src) };
    const reported = vi.fn();
    const listener = new AbortController();
    using _listener = { [Symbol.dispose]: () => listener.abort() };
    window.addEventListener("message", (event) => reported(event.data), {
      signal: listener.signal,
    });
    await using screen = await render(
      <HtmlRenderDocument src={src} title="Zoom" className="h-72 w-60" />,
    );

    const frame = page.frameLocator(screen.getByTitle("Zoom"));
    await frame.getByAltText("Resized").click();
    await vi.waitFor(() => expect(reported).toHaveBeenCalledWith("zoomed resized"));
    await frame.getByAltText("Eased").click();
    await vi.waitFor(() => expect(reported).toHaveBeenCalledWith("zoomed eased"));
    await frame.getByAltText("Faded").click();
    await expect
      .element(page.getByRole("dialog").getByRole("img", { name: "Faded" }))
      .toBeVisible();
  });
});

const scrollIntoViewPage = injectHtmlRenderBootstrap(`<!doctype html><html><head><style>
  .fill { height: 1400px; }
  .panel { height: 200px; overflow: auto; }
  .card { height: 100px; overflow: hidden; }
  .gap { height: 600px; }
  .card .gap { height: 300px; }
</style></head><body>
  <nav id="top">Index</nav>
  <div class="fill"></div>
  <div class="panel" id="panel"><div class="gap"></div>
    <div class="card" id="card"><div class="gap"></div><p id="deep">Deep</p></div>
  </div>
<script>
  addEventListener("message", function(event) {
    if (event.data?.type !== "scroll-into-view") return;
    document.getElementById(event.data.id).scrollIntoView({ block: "nearest" });
    parent.postMessage({
      type: "scrolled",
      id: event.data.id,
      card: document.getElementById("card").scrollTop,
      panel: document.getElementById("panel").scrollTop,
      page: document.scrollingElement.scrollTop,
    }, "*");
  });
</script></body></html>`);

// Inline chat frames are fitted and contained; the expanded view keeps native scrolling, since
// its dialog scroller is how the page's own navigation reaches a section.
it.each([{ name: "a fitted inline frame", containScroll: true, fitted: true }])(
  "scrolls only what it should when a page script scrolls into view in $name",
  async (frameCase) => {
    const src = URL.createObjectURL(new Blob([scrollIntoViewPage], { type: "text/html" }));
    using _url = { [Symbol.dispose]: () => URL.revokeObjectURL(src) };
    const scroller = document.createElement("div");
    scroller.style.cssText = "height: 400px; overflow: auto; width: 728px;";
    const scrolled = vi.fn();
    const messages = new AbortController();
    using _messages = { [Symbol.dispose]: () => messages.abort() };
    window.addEventListener(
      "message",
      (event) => {
        if (event.data?.type === "scrolled") scrolled(event.data);
      },
      { signal: messages.signal },
    );
    const contentHeight = vi.fn((height: number) => {
      if (frameCase.fitted) scroller.style.setProperty("--content-height", `${height}px`);
    });
    await using screen = await render(
      <>
        <style>{`iframe[title="Index"] {
        display: block; width: 100%; height: var(--content-height, 300px); border: 0;
      }`}</style>
        <div style={{ height: 600 }} />
        <HtmlRenderDocument
          src={src}
          title="Index"
          containScroll={frameCase.containScroll}
          onContentHeight={contentHeight}
        />
        <div style={{ height: 100 }} />
      </>,
      { container: scroller },
    );

    const frame = screen.getByTitle("Index").element() as HTMLIFrameElement;
    await vi.waitFor(() => expect(contentHeight).toHaveBeenCalled());
    if (frameCase.fitted) {
      await vi.waitFor(() => expect(frame.getBoundingClientRect().height).toBeGreaterThan(1400));
    }
    scroller.scrollTop = scroller.scrollHeight;
    const scrollTop = scroller.scrollTop;

    frame.contentWindow?.postMessage({ type: "scroll-into-view", id: "deep" }, "*");
    await vi.waitFor(() =>
      expect(scrolled).toHaveBeenCalledWith(expect.objectContaining({ id: "deep" })),
    );
    const deep = scrolled.mock.lastCall?.[0];
    // Every scroller inside the page moves, as the browser would: the clipped card, its panel,
    // and in a capped frame the page itself.
    expect(deep.card).toBeGreaterThan(0);
    expect(deep.panel).toBeGreaterThan(0);
    if (!frameCase.fitted) expect(deep.page).toBeGreaterThan(0);
    expect(scroller.scrollTop).toBe(scrollTop);

    frame.contentWindow?.postMessage({ type: "scroll-into-view", id: "top" }, "*");
    await vi.waitFor(() =>
      expect(scrolled).toHaveBeenCalledWith(expect.objectContaining({ id: "top" })),
    );
    if (frameCase.containScroll) expect(scroller.scrollTop).toBe(scrollTop);
    else expect(scroller.scrollTop).toBeLessThan(scrollTop);
  },
);

describe("BrowserDocumentFrame", () => {
  it("opens the next revision where the reader left the page", async () => {
    // The first page scrolls itself, as a reader would; the second is served without scrolling.
    const tall = '<div style="height:5000px">report</div>';
    using pages = (() => {
      const urls = [
        `${tall}<script>addEventListener("load",()=>scrollTo(0,1200))</script>`,
        tall,
      ].map((body) =>
        URL.createObjectURL(new Blob([body + FILE_PREVIEW_SCROLL_SCRIPT], { type: "text/html" })),
      );
      return { urls, [Symbol.dispose]: () => urls.forEach((url) => URL.revokeObjectURL(url)) };
    })();
    const [first, second] = pages.urls as [string, string];
    const reports: Array<{ source: MessageEventSource | null; y: number }> = [];
    const onMessage = (event: MessageEvent) => {
      const scroll = readFilePreviewScroll(event.data);
      if (scroll !== undefined) reports.push({ source: event.source, y: scroll.y });
    };
    window.addEventListener("message", onMessage);
    using _listener = { [Symbol.dispose]: () => window.removeEventListener("message", onMessage) };
    const frame = (revision: string, src: string) => (
      <div className="flex h-75 w-100 flex-col">
        <BrowserDocumentFrame
          src={src}
          title="Report"
          pdf={false}
          documentKey={`report:${revision}`}
          documentId="report"
        />
      </div>
    );
    await using screen = await render(frame("1", first));
    const iframes = () => Array.from(screen.container.querySelectorAll("iframe"));
    await vi.waitFor(() => expect(reports.map((report) => report.y)).toContain(1200));

    await screen.rerender(frame("2", second));
    await vi.waitFor(() => expect(iframes().map((element) => element.src)).toEqual([second]));
    const shown = iframes()[0]!.contentWindow;
    expect(
      reports.filter((report) => report.source === shown).map((report) => report.y),
      "the next revision was uncovered before it took the reader's position",
    ).toContain(1200);
  });

  it("reopens a page where the reader left it after switching threads", async () => {
    const tall = '<div style="height:5000px">report</div>';
    using pages = (() => {
      const urls = [
        `${tall}<script>addEventListener("load",()=>scrollTo(0,1200))</script>`,
        tall,
        tall,
      ].map((body) =>
        URL.createObjectURL(new Blob([body + FILE_PREVIEW_SCROLL_SCRIPT], { type: "text/html" })),
      );
      return { urls, [Symbol.dispose]: () => urls.forEach((url) => URL.revokeObjectURL(url)) };
    })();
    const [first, second, other] = pages.urls as [string, string, string];
    const reports: Array<{ source: MessageEventSource | null; y: number }> = [];
    const onMessage = (event: MessageEvent) => {
      const scroll = readFilePreviewScroll(event.data);
      if (scroll !== undefined) reports.push({ source: event.source, y: scroll.y });
    };
    window.addEventListener("message", onMessage);
    using _listener = { [Symbol.dispose]: () => window.removeEventListener("message", onMessage) };
    // Each visit mints a new URL, so only the preview's position key identifies the file.
    const frame = (positionKey: string, src: string) => (
      <PreviewPositionKey key={src} value={positionKey}>
        <div className="flex h-75 w-100 flex-col">
          <BrowserDocumentFrame
            src={src}
            title="Report"
            pdf={false}
            documentKey={`${src}:1`}
            documentId={src}
          />
        </div>
      </PreviewPositionKey>
    );
    await using screen = await render(frame("thread-a:report.html", first));
    await vi.waitFor(() => expect(reports.map((report) => report.y)).toContain(1200));

    await screen.rerender(frame("thread-b:report.html", other));
    const iframe = () => screen.container.querySelector("iframe")!;
    await vi.waitFor(() => expect(iframe().src).toBe(other));
    await screen.rerender(frame("thread-a:report.html", second));
    await vi.waitFor(() => expect(iframe().src).toBe(second));
    const shown = iframe().contentWindow;
    await vi.waitFor(() =>
      expect(
        reports.filter((report) => report.source === shown).map((report) => report.y),
        "the reopened page started from the top",
      ).toContain(1200),
    );
  });

  it("opens the next revision where the reader left the page in a thread pop-out", async () => {
    const tall = '<div style="height:5000px">report</div>';
    using pages = (() => {
      const urls = [
        `${tall}<script>addEventListener("load",()=>scrollTo(0,1200))</script>`,
        tall,
      ].map((body) =>
        URL.createObjectURL(new Blob([body + FILE_PREVIEW_SCROLL_SCRIPT], { type: "text/html" })),
      );
      return { urls, [Symbol.dispose]: () => urls.forEach((url) => URL.revokeObjectURL(url)) };
    })();
    const [first, second] = pages.urls as [string, string];
    const popoutWindow = window.open("about:blank", "", "popup,width=400,height=300");
    if (popoutWindow === null) throw new Error("expected pop-out window to open");
    using _popout = { [Symbol.dispose]: () => popoutWindow.close() };
    const reports: Array<{ source: MessageEventSource | null; y: number }> = [];
    const onMessage = (event: MessageEvent) => {
      const scroll = readFilePreviewScroll(event.data);
      if (scroll !== undefined) reports.push({ source: event.source, y: scroll.y });
    };
    popoutWindow.addEventListener("message", onMessage);
    using _listener = {
      [Symbol.dispose]: () => popoutWindow.removeEventListener("message", onMessage),
    };
    const frame = (revision: string, src: string) =>
      createPortal(
        <OwnerWindowContext value={popoutWindow}>
          <div
            style={{ display: "flex", flexDirection: "column", height: "300px", width: "400px" }}
          >
            <BrowserDocumentFrame
              src={src}
              title="Report"
              pdf={false}
              documentKey={`report:${revision}`}
              documentId="report"
            />
          </div>
        </OwnerWindowContext>,
        popoutWindow.document.body,
      );
    await using screen = await render(frame("1", first));
    const iframes = () => Array.from(popoutWindow.document.querySelectorAll("iframe"));
    await vi.waitFor(() => expect(reports.map((report) => report.y)).toContain(1200));

    await screen.rerender(frame("2", second));
    await vi.waitFor(() => expect(iframes().map((element) => element.src)).toEqual([second]));
    const shown = iframes()[0]!.contentWindow;
    expect(
      reports.filter((report) => report.source === shown).map((report) => report.y),
      "the next revision was uncovered before it took the reader's position",
    ).toContain(1200);
  });

  // bottega: Reset shared hoisted link mocks around file-preview link routing tests.
  function setupLinkMocks(options?: { readonly openIssueLink?: boolean }) {
    links.openLink.mockClear();
    links.openChangeRequestLink.mockClear();
    links.openIssueLink.mockClear();
    links.openChangeRequestLink.mockReturnValue(false);
    links.openIssueLink.mockReturnValue(options?.openIssueLink ?? false);
    return {
      [Symbol.dispose]: () => {
        links.openLink.mockClear();
        links.openChangeRequestLink.mockClear();
        links.openIssueLink.mockClear();
        links.openChangeRequestLink.mockReturnValue(false);
        links.openIssueLink.mockReturnValue(true);
      },
    };
  }

  // bottega: Verify FileDocument routes trusted external links, PR/Issue links, and Cmd/Ctrl+clicks through useOpenLink.
  it("routes external http(s) links to the in-app browser, PR/Issue handlers, and Cmd/Ctrl+click via useOpenLink", async () => {
    using _links = setupLinkMocks();
    const html = `<!doctype html><html><body>
      <a href="https://example.com/brief" target="_blank">External brief</a>
      <a href="https://example.com/same-tab">Inline link</a>
      <a href="https://github.com/pingdotgg/t3code/issues/41939" target="_blank">Issue #41939</a>
    </body></html>${FILE_PREVIEW_SCROLL_SCRIPT}`;
    const src = URL.createObjectURL(new Blob([html], { type: "text/html" }));
    using _url = { [Symbol.dispose]: () => URL.revokeObjectURL(src) };
    const threadRef = scopeThreadRef(EnvironmentId.make("local"), ThreadId.make("thread"));
    await using screen = await render(
      <div className="flex h-75 w-100 flex-col">
        <BrowserDocumentFrame src={src} title="Briefing" pdf={false} threadRef={threadRef} />
      </div>,
    );

    const frameElement = screen.getByTitle("Briefing").element() as HTMLIFrameElement;
    const sandbox = frameElement.getAttribute("sandbox") ?? "";
    expect(sandbox).not.toContain("allow-same-origin");
    expect(sandbox).toContain("allow-downloads");

    const frame = page.frameLocator(screen.getByTitle("Briefing"));
    await frame.getByRole("link", { name: "External brief" }).click();
    await vi.waitFor(() =>
      expect(links.openLink).toHaveBeenCalledWith("https://example.com/brief", {
        event: expect.objectContaining({ metaKey: false, ctrlKey: false }),
        preference: "app",
      }),
    );

    links.openLink.mockClear();
    await frame.getByRole("link", { name: "Inline link" }).click();
    await vi.waitFor(() =>
      expect(links.openLink).toHaveBeenCalledWith("https://example.com/same-tab", {
        event: expect.objectContaining({ metaKey: false, ctrlKey: false }),
        preference: "app",
      }),
    );
    expect(frameElement.src).toBe(src);

    links.openLink.mockClear();
    links.openIssueLink.mockReturnValue(true);
    await frame.getByRole("link", { name: "Issue #41939" }).click();
    await vi.waitFor(() =>
      expect(links.openIssueLink).toHaveBeenCalledWith(
        expect.anything(),
        "https://github.com/pingdotgg/t3code/issues/41939",
        threadRef.environmentId,
      ),
    );
    expect(links.openLink).not.toHaveBeenCalled();

    // Cmd/Ctrl+click and Shift+click skip PR/Issue handlers and forward modifiers to useOpenLink (which resolves to system browser).
    links.openChangeRequestLink.mockClear();
    links.openIssueLink.mockClear();
    await frame.getByRole("link", { name: "Issue #41939" }).click({ modifiers: ["ControlOrMeta"] });
    await vi.waitFor(() =>
      expect(links.openLink).toHaveBeenCalledWith(
        "https://github.com/pingdotgg/t3code/issues/41939",
        {
          event: expect.objectContaining(
            navigator.platform.includes("Mac") ? { metaKey: true } : { ctrlKey: true },
          ),
          preference: "app",
        },
      ),
    );
    expect(links.openChangeRequestLink).not.toHaveBeenCalled();
    expect(links.openIssueLink).not.toHaveBeenCalled();

    links.openLink.mockClear();
    await frame.getByRole("link", { name: "Issue #41939" }).click({ modifiers: ["Shift"] });
    await vi.waitFor(() =>
      expect(links.openLink).toHaveBeenCalledWith(
        "https://github.com/pingdotgg/t3code/issues/41939",
        {
          event: expect.objectContaining({ shiftKey: true }),
          preference: "app",
        },
      ),
    );
    expect(links.openChangeRequestLink).not.toHaveBeenCalled();
    expect(links.openIssueLink).not.toHaveBeenCalled();
  });

  // bottega: Verify page interactions (#anchor, download, preventDefault, non-http(s), untrusted clicks) remain unintercepted.
  it("leaves #anchor jumps, download links, preventDefault handlers, non-http(s) links, and synthetic clicks to the page", async () => {
    using _links = setupLinkMocks();
    const messages: unknown[] = [];
    const onMessage = (event: MessageEvent) => messages.push(event.data);
    window.addEventListener("message", onMessage);
    using _listener = { [Symbol.dispose]: () => window.removeEventListener("message", onMessage) };
    const html = `<!doctype html><html><body>
      <a href="#section-2">Jump to section</a>
      <a id="download-link" href="https://example.invalid/report.csv" download="report.csv" target="download-sink">Download CSV</a>
      <a id="modal-link" href="https://example.com/handled" target="_blank">Open modal</a>
      <a id="js-link" href="javascript:void(0)">JavaScript link</a>
      <a id="synthetic-link" href="https://example.invalid/synthetic" target="synthetic-sink">Synthetic</a>
      <dialog id="modal">Modal content <button id="close-modal" type="button">Close modal</button></dialog>
      <iframe name="download-sink" hidden></iframe>
      <iframe name="synthetic-sink" hidden></iframe>
      <div style="height:2000px"></div>
      <section id="section-2">Section 2</section>
      <script>
        addEventListener("load", () => parent.postMessage({ type: "ready" }, "*"));
        addEventListener("hashchange", () => parent.postMessage({ type: "hash", hash: location.hash }, "*"));
        document.getElementById("modal-link").addEventListener("click", (event) => {
          event.preventDefault();
          const dialog = document.getElementById("modal");
          dialog.showModal();
          parent.postMessage({ type: "modal-opened", open: dialog.open }, "*");
        });
        document.getElementById("close-modal").addEventListener("click", () => {
          document.getElementById("modal").close();
          parent.postMessage({ type: "modal-closed" }, "*");
        });
        document.getElementById("download-link").addEventListener("click", () => {
          parent.postMessage({ type: "download-clicked" }, "*");
        });
        document.getElementById("js-link").addEventListener("click", () => {
          parent.postMessage({ type: "js-clicked" }, "*");
        });
        addEventListener("message", (event) => {
          if (event.data !== "trigger-synthetic-click") return;
          // Do not call preventDefault() so this independently proves the !event.isTrusted guard.
          document.getElementById("synthetic-link").click();
          parent.postMessage({ type: "synthetic-done" }, "*");
        });
      </script>
    </body></html>${FILE_PREVIEW_SCROLL_SCRIPT}`;
    // Use a data: URL so Chromium permits #anchor fragment navigation inside an opaque-origin sandbox.
    const src = `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
    const threadRef = scopeThreadRef(EnvironmentId.make("local"), ThreadId.make("thread"));
    await using screen = await render(
      <div className="flex h-75 w-100 flex-col">
        <BrowserDocumentFrame src={src} title="Interactive" pdf={false} threadRef={threadRef} />
      </div>,
    );

    await vi.waitFor(() => expect(messages).toContainEqual({ type: "ready" }));
    const frame = page.frameLocator(screen.getByTitle("Interactive"));
    await frame.getByRole("link", { name: "Jump to section" }).click();
    await vi.waitFor(() => expect(messages).toContainEqual({ type: "hash", hash: "#section-2" }));

    await frame.getByRole("link", { name: "Download CSV" }).click();
    await vi.waitFor(() => expect(messages).toContainEqual({ type: "download-clicked" }));

    await frame.getByRole("link", { name: "JavaScript link" }).click();
    await vi.waitFor(() => expect(messages).toContainEqual({ type: "js-clicked" }));

    await frame.getByRole("link", { name: "Open modal" }).click();
    await vi.waitFor(() => expect(messages).toContainEqual({ type: "modal-opened", open: true }));
    await frame.getByRole("button", { name: "Close modal" }).click();
    await vi.waitFor(() => expect(messages).toContainEqual({ type: "modal-closed" }));

    const iframe = screen.getByTitle("Interactive").element() as HTMLIFrameElement;
    iframe.contentWindow?.postMessage("trigger-synthetic-click", "*");
    await vi.waitFor(() => expect(messages).toContainEqual({ type: "synthetic-done" }));

    expect(links.openLink).not.toHaveBeenCalled();
    expect(
      messages.filter(
        (entry) =>
          typeof entry === "object" &&
          entry !== null &&
          (entry as { method?: unknown }).method === "ui/open-link",
      ),
    ).toEqual([]);
  });

  // bottega: Verify a nested HTML preview iframe whose direct parent lacks the link bridge does not swallow clicks.
  it("does not intercept links inside a nested iframe whose direct parent has no link bridge", async () => {
    using _links = setupLinkMocks();
    const clickOutcomes: Array<{
      readonly source: "outer" | "nested";
      readonly defaultPrevented: boolean;
    }> = [];
    const onMessage = (event: MessageEvent) => {
      if (
        typeof event.data === "object" &&
        event.data !== null &&
        ((event.data as { type?: unknown }).type === "outer-click" ||
          (event.data as { type?: unknown }).type === "nested-click")
      ) {
        clickOutcomes.push({
          source: (event.data as { type: string }).type === "outer-click" ? "outer" : "nested",
          defaultPrevented: Boolean(
            (event.data as { defaultPrevented?: unknown }).defaultPrevented,
          ),
        });
      }
    };
    window.addEventListener("message", onMessage);
    using _listener = { [Symbol.dispose]: () => window.removeEventListener("message", onMessage) };
    // Read event.defaultPrevented in a macrotask after dispatch so dynamically registered bubble listeners have run.
    const innerHtml = `<!doctype html><html><body>
      <a id="nested-link" href="https://example.invalid/nested" target="nested-sink">Nested link</a>
      <iframe name="nested-sink" hidden></iframe>
      <script>
        window.addEventListener("click", (event) => {
          setTimeout(() => {
            window.parent.parent.postMessage(
              { type: "nested-click", defaultPrevented: event.defaultPrevented },
              "*",
            );
          }, 0);
        });
      </script>
    </body></html>${FILE_PREVIEW_SCROLL_SCRIPT}`;
    const innerSrc = `data:text/html;charset=utf-8,${encodeURIComponent(innerHtml)}`;
    const outerHtml = `<!doctype html><html><body>
      <a href="https://example.com/outer" target="_blank">Outer link</a>
      <iframe title="Nested preview" src="${innerSrc}" style="width:240px;height:80px;border:0"></iframe>
      <script>
        window.addEventListener("click", (event) => {
          setTimeout(() => {
            window.parent.postMessage(
              { type: "outer-click", defaultPrevented: event.defaultPrevented },
              "*",
            );
          }, 0);
        });
      </script>
    </body></html>${FILE_PREVIEW_SCROLL_SCRIPT}`;
    const outerSrc = URL.createObjectURL(new Blob([outerHtml], { type: "text/html" }));
    using _url = { [Symbol.dispose]: () => URL.revokeObjectURL(outerSrc) };
    const threadRef = scopeThreadRef(EnvironmentId.make("local"), ThreadId.make("thread"));
    await using screen = await render(
      <div className="flex h-75 w-100 flex-col">
        <BrowserDocumentFrame src={outerSrc} title="Outer" pdf={false} threadRef={threadRef} />
      </div>,
    );

    const outerFrame = page.frameLocator(screen.getByTitle("Outer"));
    await outerFrame.getByRole("link", { name: "Outer link" }).click();
    await vi.waitFor(() =>
      expect(links.openLink).toHaveBeenCalledWith("https://example.com/outer", {
        event: expect.objectContaining({ metaKey: false, ctrlKey: false }),
        preference: "app",
      }),
    );
    await vi.waitFor(() =>
      expect(clickOutcomes).toEqual([{ source: "outer", defaultPrevented: true }]),
    );

    links.openLink.mockClear();
    const nestedFrame = page.frameLocator(outerFrame.getByTitle("Nested preview"));
    await nestedFrame.getByRole("link", { name: "Nested link" }).click();
    await vi.waitFor(() =>
      expect(clickOutcomes).toEqual([
        { source: "outer", defaultPrevented: true },
        { source: "nested", defaultPrevented: false },
      ]),
    );
    expect(links.openLink).not.toHaveBeenCalled();
  });

  // bottega: Verify FileDocument handshake and external link routing inside a thread pop-out window.
  it("routes external http(s) links from a file preview inside a thread pop-out", async () => {
    using _links = setupLinkMocks();
    const html = `<!doctype html><html><body style="margin:0">
      <a href="https://example.com/popout" target="_blank" style="display:block;width:200px;height:60px">Pop-out link</a>
      <script>
        addEventListener("load", () => parent.postMessage("popout-ready", "*"));
        addEventListener("message", (event) => {
          if (event.source === parent && event.data?.jsonrpc === "2.0" && event.data?.result) {
            parent.postMessage("link-ack-received", "*");
          }
        });
      </script>
    </body></html>${FILE_PREVIEW_SCROLL_SCRIPT}`;
    const src = URL.createObjectURL(new Blob([html], { type: "text/html" }));
    using _url = { [Symbol.dispose]: () => URL.revokeObjectURL(src) };
    const popout = document.createElement("iframe");
    popout.title = "Pop-out";
    popout.style.cssText = "width: 400px; height: 300px; border: 0;";
    document.body.append(popout);
    using _popout = { [Symbol.dispose]: () => popout.remove() };
    const popoutWindow = popout.contentWindow;
    if (popoutWindow === null) throw new Error("expected pop-out iframe window");
    const ready = vi.fn();
    const linkAck = vi.fn();
    const onPopoutMessage = (event: MessageEvent) => {
      if (event.data === "popout-ready") ready();
      if (event.data === "link-ack-received") linkAck();
    };
    popoutWindow.addEventListener("message", onPopoutMessage);
    using _listener = {
      [Symbol.dispose]: () => popoutWindow.removeEventListener("message", onPopoutMessage),
    };
    const threadRef = scopeThreadRef(EnvironmentId.make("local"), ThreadId.make("thread"));
    await using _screen = await render(
      createPortal(
        <OwnerWindowContext value={popoutWindow}>
          <div
            style={{ display: "flex", flexDirection: "column", height: "300px", width: "400px" }}
          >
            <BrowserDocumentFrame
              src={src}
              title="Pop-out briefing"
              pdf={false}
              threadRef={threadRef}
            />
          </div>
        </OwnerWindowContext>,
        popoutWindow.document.body,
      ),
    );
    const previewFrame = popoutWindow.document.querySelector<HTMLIFrameElement>(
      'iframe[title="Pop-out briefing"]',
    );
    if (previewFrame === null) throw new Error("expected preview iframe");
    await vi.waitFor(() => expect(ready).toHaveBeenCalledOnce());

    const outer = window.frameElement?.getBoundingClientRect() ?? { left: 0, top: 0 };
    const popoutBox = popout.getBoundingClientRect();
    const previewBox = previewFrame.getBoundingClientRect();
    const clickX = outer.left + popoutBox.left + previewBox.left + 40;
    const clickY = outer.top + popoutBox.top + previewBox.top + 20;
    for (const type of ["mousePressed", "mouseReleased"] as const) {
      await cdp().send("Input.dispatchMouseEvent", {
        type,
        x: clickX,
        y: clickY,
        button: "left",
        buttons: type === "mouseReleased" ? 0 : 1,
        clickCount: 1,
      });
    }

    await vi.waitFor(() =>
      expect(links.openLink).toHaveBeenCalledWith("https://example.com/popout", {
        event: expect.objectContaining({ metaKey: false, ctrlKey: false }),
        preference: "app",
      }),
    );
    await vi.waitFor(() => expect(linkAck).toHaveBeenCalledOnce());
  });
});
