/**
 * [INPUT]: HtmlRenderFrame, McpAppFrame, HtmlRenderLoadingSkeleton, and real htmlRenderCache in Chromium.
 * [OUTPUT]: Browser tests verifying 150ms delayed skeleton, sandboxed srcDoc isolation/theme/scroll/Escape, and inline McpAppFrame skeleton bounds.
 * [POS]: Prevents app-origin blob escapes, blank remote gaps, local skeleton flashes, and oversized MCP skeletons with zero module mocks.
 * [PROTOCOL]: Update this header when making changes.
 */
import { utf8ByteLength } from "@t3tools/client-runtime/bottega/html-render-cache";
import { EnvironmentId, ThreadId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import { injectHtmlRenderBootstrap } from "@t3tools/shared/htmlRender";
import { MCP_APP_DEFAULT_HEIGHT } from "@t3tools/shared/mcpApp";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { HtmlRenderFrame } from "~/components/chat/HtmlRenderFrame";
import { McpAppFrame } from "~/components/chat/McpAppFrame";
import { act, fakeTimers, render } from "../../../test/render";
import { htmlRenderCache } from "./htmlRenderCache";
import {
  HTML_RENDER_SKELETON_DELAY_MS,
  HtmlRenderLoadingSkeleton,
} from "./HtmlRenderLoadingSkeleton";

const ENV_ID = EnvironmentId.make("remote-mini-browser-test");

describe("HtmlRenderLoadingSkeleton", () => {
  it("stays hidden under 150ms, appears at 150ms, and clears immediately when loaded", async () => {
    await using screen = await render(<div />);
    {
      using _timers = fakeTimers();
      await screen.rerender(
        <div className="relative" style={{ height: 280 }}>
          <HtmlRenderLoadingSkeleton loading title="Sales Chart" height={280} />
        </div>,
      );

      await act(() => vi.advanceTimersByTimeAsync(HTML_RENDER_SKELETON_DELAY_MS - 10));
      expect(
        screen.container.querySelector("[data-slot='html-render-loading-skeleton']"),
      ).toBeNull();

      await act(() => vi.advanceTimersByTimeAsync(10));
      expect(
        screen.container.querySelector("[data-slot='html-render-loading-skeleton']"),
      ).not.toBeNull();
      expect(screen.container.querySelector("[role='status']")?.getAttribute("aria-label")).toBe(
        "Loading Sales Chart",
      );

      await screen.rerender(
        <div className="relative" style={{ height: 280 }}>
          <HtmlRenderLoadingSkeleton loading={false} title="Sales Chart" height={280} />
        </div>,
      );
      expect(
        screen.container.querySelector("[data-slot='html-render-loading-skeleton']"),
      ).toBeNull();
    }
  });
});

describe("HtmlRenderFrame with cached sandboxed srcDoc", () => {
  it("renders in an opaque srcDoc origin with theme, contained scroll, and fullscreen Escape", async () => {
    const html = injectHtmlRenderBootstrap(
      `<!doctype html><html><body>
        <div style="height: 20px">Top</div>
        <button id="scroll-target" style="margin-top: 120px">Target</button>
        <script>
          const rootStyle = getComputedStyle(document.documentElement);
          const bg = rootStyle.getPropertyValue("--background").trim();
          const hasContainedScroll = !Element.prototype.scrollIntoView.toString().includes("[native code]");
          parent.postMessage({
            kind: "probe",
            origin: window.origin,
            hasThemeVar: bg.length > 0,
            hasContainedScroll,
          }, "*");
        </script>
      </body></html>`,
    );
    const attachmentId = "instant-browser-card.html";
    await htmlRenderCache.resolve({ environmentId: ENV_ID, attachmentId }, async () => ({
      kind: "html",
      html,
      sizeBytes: utf8ByteLength(html),
    }));
    await using _cacheCleanup = {
      [Symbol.asyncDispose]: () => htmlRenderCache.clearEnvironment(ENV_ID),
    };

    const probes: Array<{
      readonly origin: string;
      readonly hasThemeVar: boolean;
      readonly hasContainedScroll: boolean;
    }> = [];
    const controller = new AbortController();
    using _listener = { [Symbol.dispose]: () => controller.abort() };
    window.addEventListener(
      "message",
      (event) => {
        if (event.data?.kind === "probe") probes.push(event.data);
      },
      { signal: controller.signal },
    );

    await using screen = await render(
      <HtmlRenderFrame
        environmentId={ENV_ID}
        htmlRender={{ attachmentId, title: "Design Card", height: 240 }}
        threadRef={undefined}
      />,
    );

    const iframe = screen.getByTitle("Design Card").element() as HTMLIFrameElement;
    expect(iframe.loading).toBe("eager");
    expect(iframe.getAttribute("src")).toBeNull();
    expect(iframe.getAttribute("srcdoc")).not.toBeNull();
    expect(iframe.getAttribute("sandbox")).toBe("allow-scripts allow-forms");

    await vi.waitFor(() => expect(probes.length).toBeGreaterThanOrEqual(1));
    expect(probes[0]).toEqual({
      kind: "probe",
      origin: "null",
      hasThemeVar: true,
      hasContainedScroll: true,
    });
    await vi.waitFor(() => expect(iframe.className).not.toContain("opacity-0"));
    expect(screen.container.querySelector("[data-slot='html-render-loading-skeleton']")).toBeNull();

    const probeCountBeforeFullscreen = probes.length;
    await screen.getByRole("button", { name: "Open full screen" }).click();

    const dialog = page.getByRole("dialog");
    await expect.element(dialog).toBeVisible();
    const dialogFrame = dialog.getByTitle("Design Card").element() as HTMLIFrameElement;
    expect(dialogFrame.getAttribute("src")).toBeNull();
    expect(dialogFrame.getAttribute("srcdoc")).not.toBeNull();
    await vi.waitFor(() => expect(probes.length).toBeGreaterThan(probeCountBeforeFullscreen));
    expect(probes[probes.length - 1]).toEqual({
      kind: "probe",
      origin: "null",
      hasThemeVar: true,
      hasContainedScroll: false,
    });
    await expect.element(dialog.getByTitle("Design Card")).toHaveFocus();

    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(page.getByRole("dialog").query()).toBeNull());
  });
});

describe("McpAppFrame inline loading skeleton", () => {
  it("stays bounded inside the MCP app card inside a larger positioned timeline container", async () => {
    await using screen = await render(<div />);
    {
      using _timers = fakeTimers();
      await screen.rerender(
        <div data-testid="outer-timeline" className="relative h-[600px] w-[800px] p-10">
          <div data-testid="app-lane" className="w-[420px]">
            <McpAppFrame
              environmentId={ENV_ID}
              threadId={ThreadId.make("mcp-skeleton-thread")}
              conversationThreadId={ThreadId.make("mcp-skeleton-thread")}
              itemId={TurnItemId.make("mcp-skeleton-item")}
              revision="1"
              app={{
                attachmentId: "pending-mcp-app",
                server: "Demo",
                tool: "show",
                resourceUri: "ui://demo/app",
              }}
              onSendMessage={undefined}
            />
          </div>
        </div>,
      );

      await act(() => vi.advanceTimersByTimeAsync(HTML_RENDER_SKELETON_DELAY_MS));
      const skeleton = screen.container.querySelector(
        "[data-slot='html-render-loading-skeleton']",
      ) as HTMLElement | null;
      expect(skeleton).not.toBeNull();

      const laneRect = screen.getByTestId("app-lane").element().getBoundingClientRect();
      const skeletonRect = skeleton!.getBoundingClientRect();
      expect(Math.round(skeletonRect.width)).toBe(Math.round(laneRect.width));
      expect(Math.round(skeletonRect.height)).toBe(MCP_APP_DEFAULT_HEIGHT);
      expect(Math.round(skeletonRect.top)).toBe(Math.round(laneRect.top));
      expect(Math.round(skeletonRect.left)).toBe(Math.round(laneRect.left));
    }
  });
});
