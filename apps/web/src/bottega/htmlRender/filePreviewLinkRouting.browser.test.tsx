/**
 * [INPUT]: BrowserDocumentFrame, AttachmentFilePreview, ComposerFilePreviewDialog, real useOpenLink/useOpenInSystemBrowser, client settings, and preview atoms in Chromium.
 * [OUTPUT]: End-to-end browser tests covering default-settings built-in browser routing, real local HTML draft previews, composer modal dismissal, and remote Cmd/Ctrl+click resolution with zero module mocks.
 * [POS]: Complements BrowserDocumentFrame.browser.test.tsx by exercising real useOpenLink resolution without mocking link routing.
 * [PROTOCOL]: Update this header when making changes.
 */
import { AuthPreviewOperateScope } from "@t3tools/contracts/auth";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { DesktopBridge } from "@t3tools/contracts/ipc";
import type { PreviewOpenInput } from "@t3tools/contracts/preview";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import { FILE_PREVIEW_SCROLL_SCRIPT } from "@t3tools/shared/htmlRender";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { BrowserPreviewUnavailableError } from "~/browser/openFileInPreview";
import { useOpenLink } from "~/browser/useOpenLink";
import { ComposerFilePreviewDialog } from "~/components/chat/ComposerAttachmentStrip";
import { AttachmentFilePreview } from "~/components/files/AttachmentFilePreview";
import { BrowserDocumentFrame } from "~/components/files/BrowserDocumentFrame";
import type { ComposerFileAttachment } from "~/composerDraftStore";
import { __resetClientSettingsPersistenceForTests, getClientSettings } from "~/hooks/useSettings";
import { useRightPanelStore } from "~/rightPanelStore";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { previewEnvironment } from "~/state/preview";
import { environmentSession } from "~/state/session";
import { render } from "../../../test/render";

const ENV_ID = EnvironmentId.make("file-preview-routing-env");
const THREAD_REF = {
  environmentId: ENV_ID,
  threadId: ThreadId.make("file-preview-routing-thread"),
} as const;

function createHtmlBlobUrl(html: string): {
  readonly url: string;
  readonly [Symbol.dispose]: () => void;
} {
  const url = URL.createObjectURL(new Blob([html], { type: "text/html" }));
  return {
    url,
    [Symbol.dispose]: () => URL.revokeObjectURL(url),
  };
}

function setupRoutingHarness(options?: {
  readonly canOpenInApp?: boolean;
  readonly httpBaseUrl?: string;
  readonly failInAppOpen?: boolean;
}) {
  const canOpenInApp = options?.canOpenInApp ?? true;
  localStorage.clear();
  __resetClientSettingsPersistenceForTests();
  useRightPanelStore.setState({ byThreadKey: {} });
  expect(getClientSettings().browserLinkTarget).toBe("system");

  const openedExternal: string[] = [];
  const openedInApp: Array<{
    readonly environmentId: EnvironmentId;
    readonly input: PreviewOpenInput;
  }> = [];

  const previousBridge = window.desktopBridge;
  Object.defineProperty(window, "desktopBridge", {
    configurable: true,
    writable: true,
    value: {
      getClientSettings: async () => DEFAULT_CLIENT_SETTINGS,
      setClientSettings: async () => undefined,
      getLocalEnvironmentEnabled: () => true,
      getLocalEnvironmentBootstraps: () => [],
      openExternal: async (url: string) => {
        openedExternal.push(url);
        return true;
      },
      ...(canOpenInApp ? { preview: {} } : {}),
    } as unknown as DesktopBridge,
  });

  const sessionAtom = environmentSession.sessionStateAtom(ENV_ID);
  const preparedAtom = environmentSession.preparedConnectionValueAtom(ENV_ID);
  const originalGet = appAtomRegistry.get.bind(appAtomRegistry);
  const registrySpy = vi.spyOn(appAtomRegistry, "get").mockImplementation((atom) => {
    if (atom === sessionAtom) {
      return AsyncResult.success({
        authenticated: true,
        scopes: canOpenInApp ? [AuthPreviewOperateScope] : [],
      }) as never;
    }
    if (atom === preparedAtom && options?.httpBaseUrl !== undefined) {
      return Option.some({
        httpBaseUrl: options.httpBaseUrl,
        target: { _tag: "ManualConnectionTarget" },
      }) as never;
    }
    return originalGet(atom);
  });

  const previewSpy = vi.spyOn(previewEnvironment.open, "run").mockImplementation((_reg, params) => {
    openedInApp.push(params);
    if (options?.failInAppOpen) {
      return Effect.fail(
        new BrowserPreviewUnavailableError({ message: "preview open failed" }),
      ) as never;
    }
    return Effect.succeed({
      threadId: params.input.threadId,
      tabId: `tab-${openedInApp.length}`,
      runtime: "server" as const,
      navStatus: { _tag: "Success" as const, url: params.input.url, title: "Opened" },
      canGoBack: false,
      canGoForward: false,
      updatedAt: "2026-12-22T12:00:00.000Z",
    }) as never;
  });

  return {
    openedExternal,
    openedInApp,
    [Symbol.dispose]() {
      previewSpy.mockRestore();
      registrySpy.mockRestore();
      Object.defineProperty(window, "desktopBridge", {
        configurable: true,
        writable: true,
        value: previousBridge,
      });
    },
  };
}

function DefaultViewerLinkButton() {
  const openLink = useOpenLink(THREAD_REF);
  return (
    <button type="button" onClick={() => void openLink("https://example.com/chat-link")}>
      Chat link
    </button>
  );
}

describe("HTML file preview real link routing", () => {
  it("opens plain clicks in Bottega's built-in browser under fresh default settings without changing other viewers", async () => {
    using harness = setupRoutingHarness({ canOpenInApp: true });
    using htmlAsset = createHtmlBlobUrl(
      `<!doctype html><html><body>
        <a href="https://example.com/brief" target="_blank">Brief link</a>
        <a href="https://example.com/system" target="_blank">System link</a>
      </body></html>${FILE_PREVIEW_SCROLL_SCRIPT}`,
    );

    await using screen = await render(
      <div style={{ height: 320, width: 480, display: "flex", flexDirection: "column" }}>
        <DefaultViewerLinkButton />
        <BrowserDocumentFrame
          src={htmlAsset.url}
          documentKey="default-settings-routing"
          title="brief.html"
          pdf={false}
          threadRef={THREAD_REF}
        />
      </div>,
    );

    const frame = page.frameLocator(screen.getByTitle("brief.html"));
    await frame.getByRole("link", { name: "Brief link" }).click();
    await vi.waitFor(() => {
      expect(harness.openedInApp).toHaveLength(1);
    });
    expect(harness.openedInApp[0]).toMatchObject({
      environmentId: ENV_ID,
      input: {
        threadId: THREAD_REF.threadId,
        url: "https://example.com/brief",
      },
    });
    expect(harness.openedExternal).toEqual([]);

    // Modified clicks (Cmd/Meta and Shift) resolve to the system browser even with HTML preview's in-app default.
    await frame.getByRole("link", { name: "System link" }).click({ modifiers: ["Meta"] });
    await vi.waitFor(() => {
      expect(harness.openedExternal).toEqual(["https://example.com/system"]);
    });
    expect(harness.openedInApp).toHaveLength(1);

    await frame.getByRole("link", { name: "System link" }).click({ modifiers: ["Shift"] });
    await vi.waitFor(() => {
      expect(harness.openedExternal).toEqual([
        "https://example.com/system",
        "https://example.com/system",
      ]);
    });
    expect(harness.openedInApp).toHaveLength(1);

    // Other viewers calling useOpenLink without preference override still honor default "system".
    await userEvent.click(screen.getByRole("button", { name: "Chat link" }));
    await vi.waitFor(() => {
      expect(harness.openedExternal).toEqual([
        "https://example.com/system",
        "https://example.com/system",
        "https://example.com/chat-link",
      ]);
    });
    expect(harness.openedInApp).toHaveLength(1);
  });

  it("falls back to the system browser when built-in preview is unavailable", async () => {
    using harness = setupRoutingHarness({ canOpenInApp: false });
    using htmlAsset = createHtmlBlobUrl(
      `<!doctype html><html><body>
        <a href="https://example.com/fallback" target="_blank">Fallback link</a>
      </body></html>${FILE_PREVIEW_SCROLL_SCRIPT}`,
    );

    await using screen = await render(
      <div style={{ height: 260, width: 420, display: "flex", flexDirection: "column" }}>
        <BrowserDocumentFrame
          src={htmlAsset.url}
          documentKey="fallback-routing"
          title="fallback.html"
          pdf={false}
          threadRef={THREAD_REF}
        />
      </div>,
    );

    const frame = page.frameLocator(screen.getByTitle("fallback.html"));
    await frame.getByRole("link", { name: "Fallback link" }).click();
    await vi.waitFor(() => {
      expect(harness.openedExternal).toEqual(["https://example.com/fallback"]);
    });
    expect(harness.openedInApp).toEqual([]);
  });

  it("routes Cmd/Ctrl+click through useOpenInSystemBrowser so remote loopback links resolve to the host address", async () => {
    using harness = setupRoutingHarness({
      canOpenInApp: true,
      httpBaseUrl: "http://192.168.1.50:3773/",
    });
    using htmlAsset = createHtmlBlobUrl(
      `<!doctype html><html><body>
        <a href="http://localhost:3000/dashboard" target="_blank">Remote app</a>
      </body></html>${FILE_PREVIEW_SCROLL_SCRIPT}`,
    );

    await using screen = await render(
      <div style={{ height: 260, width: 420, display: "flex", flexDirection: "column" }}>
        <BrowserDocumentFrame
          src={htmlAsset.url}
          documentKey="remote-loopback-routing"
          title="remote.html"
          pdf={false}
          threadRef={THREAD_REF}
        />
      </div>,
    );

    const frame = page.frameLocator(screen.getByTitle("remote.html"));
    await frame.getByRole("link", { name: "Remote app" }).click({ modifiers: ["Meta"] });
    await vi.waitFor(() => {
      expect(harness.openedExternal).toEqual(["http://192.168.1.50:3000/dashboard"]);
    });
    expect(harness.openedInApp).toEqual([]);
  });

  it("routes links from a real local draft HTML File preview without manually appending the script and preserves untouched bytes for attach", async () => {
    using harness = setupRoutingHarness({ canOpenInApp: true });
    const rawHtml =
      '<!doctype html><html><body><a href="https://example.com/draft-report" target="_blank">Draft report</a></body></html>';
    const file = new File([rawHtml], "draft.html", { type: "text/html" });
    const attachedContents: string[] = [];

    await using screen = await render(
      <div style={{ height: 320, width: 520, display: "flex", flexDirection: "column" }}>
        <AttachmentFilePreview
          name={file.name}
          mimeType={file.type}
          sizeBytes={file.size}
          file={file}
          threadRef={THREAD_REF}
          onAttachFile={async (readFile) => {
            const attached = await readFile();
            attachedContents.push(await attached.text());
          }}
        />
      </div>,
    );

    const frame = page.frameLocator(screen.getByTitle("draft.html"));
    await frame.getByRole("link", { name: "Draft report" }).click();
    await vi.waitFor(() => {
      expect(harness.openedInApp).toHaveLength(1);
    });
    expect(harness.openedInApp[0]).toMatchObject({
      environmentId: ENV_ID,
      input: {
        threadId: THREAD_REF.threadId,
        url: "https://example.com/draft-report",
      },
    });
    expect(harness.openedExternal).toEqual([]);

    // Attaching the local HTML file preserves its original untouched bytes without the injected script.
    await userEvent.click(screen.getByRole("button", { name: "Add to chat" }));
    await vi.waitFor(() => {
      expect(attachedContents).toEqual([rawHtml]);
    });
  });

  it("closes ComposerFilePreviewDialog on in-app link open and keeps it open on system-browser opens or fallback", async () => {
    const rawHtml =
      '<!doctype html><html><body><a href="https://example.com/modal-in-app" target="_blank">In-app link</a> <a href="https://example.com/modal-external" target="_blank">External link</a></body></html>';
    const makeDraftAttachment = (): ComposerFileAttachment => {
      const file = new File([rawHtml], "modal-draft.html", { type: "text/html" });
      return {
        type: "file",
        id: "draft-html-1",
        name: file.name,
        mimeType: file.type,
        sizeBytes: file.size,
        file,
      };
    };

    // 1. Modified click opens in the system browser and keeps the modal open; plain click opens in-app and closes it.
    {
      using harness = setupRoutingHarness({ canOpenInApp: true });
      const onPreviewFileIdChange = vi.fn();
      await using _screen = await render(
        <ComposerFilePreviewDialog
          file={makeDraftAttachment()}
          threadRef={THREAD_REF}
          onRemove={vi.fn()}
          onPreviewFileIdChange={onPreviewFileIdChange}
        />,
      );

      const dialog = page.getByRole("dialog");
      await expect.element(dialog).toBeVisible();
      const frame = page.frameLocator(dialog.getByTitle("modal-draft.html"));

      await frame.getByRole("link", { name: "External link" }).click({ modifiers: ["Meta"] });
      await vi.waitFor(() => {
        expect(harness.openedExternal).toEqual(["https://example.com/modal-external"]);
      });
      expect(onPreviewFileIdChange).not.toHaveBeenCalled();

      await frame.getByRole("link", { name: "In-app link" }).click();
      await vi.waitFor(() => {
        expect(harness.openedInApp).toHaveLength(1);
        expect(onPreviewFileIdChange).toHaveBeenCalledWith(null);
      });
    }

    // 2. When built-in preview fails and falls back to the system browser, the modal stays open.
    {
      using harness = setupRoutingHarness({ canOpenInApp: true, failInAppOpen: true });
      using _errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
      const onPreviewFileIdChange = vi.fn();
      await using _screen = await render(
        <ComposerFilePreviewDialog
          file={makeDraftAttachment()}
          threadRef={THREAD_REF}
          onRemove={vi.fn()}
          onPreviewFileIdChange={onPreviewFileIdChange}
        />,
      );

      const dialog = page.getByRole("dialog");
      await expect.element(dialog).toBeVisible();
      const frame = page.frameLocator(dialog.getByTitle("modal-draft.html"));

      await frame.getByRole("link", { name: "In-app link" }).click();
      await vi.waitFor(() => {
        expect(harness.openedExternal).toEqual(["https://example.com/modal-in-app"]);
      });
      expect(onPreviewFileIdChange).not.toHaveBeenCalled();
    }
  });
});
