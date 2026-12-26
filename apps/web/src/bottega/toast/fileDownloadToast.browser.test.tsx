/**
 * [INPUT]: useFileDownload, ToastProvider, real session/host atoms, and an isolated iframe pop-out window.
 * [OUTPUT]: Browser tests proving immediate 0ms remote/web bottom-right loading toast, in-place error replacement, 300ms local host deferral, and live pop-out window resize placement.
 * [POS]: Bottega toast browser coverage for file downloads and pop-out toast placement.
 * [PROTOCOL]: Update this header when making changes.
 */
import { RegistryProvider } from "@effect/atom-react";
import { AuthFilesystemReadScope, type AuthSessionState } from "@t3tools/contracts/auth";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import * as Context from "effect/Context";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { useFileDownload } from "~/components/files/useFileDownload";
import { ToastProvider, toastManager } from "~/components/ui/toast";
import { connectionAtomRuntime } from "~/connection/runtime";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { hostEnvironmentIdAtom } from "~/state/primaryEnvironment";
import { environmentSession } from "~/state/session";
import { useThreadPopoutStore, type ThreadPopout } from "~/threadPopoutStore";
import { act, fakeTimers, render } from "../../../test/render";

const localEnv = EnvironmentId.make("env-local");
const remoteEnv = EnvironmentId.make("env-remote");

const READ_SESSION_STATE: AuthSessionState = {
  authenticated: true,
  auth: {
    policy: "loopback-browser",
    bootstrapMethods: ["one-time-token"],
    sessionMethods: ["browser-session-cookie"],
    sessionCookieName: "t3_session",
  },
  scopes: [AuthFilesystemReadScope],
  permissions: [AuthFilesystemReadScope],
};

function sessionInitialValues(environmentId: EnvironmentId) {
  const skip = { skipInitialRun: true } as const;
  return [
    [connectionAtomRuntime, AsyncResult.success(Context.empty()) as never, skip],
    [
      environmentSession.preparedConnectionAtom(environmentId),
      AsyncResult.success(Option.none()),
      skip,
    ],
    [
      environmentSession.transportSessionAtom(environmentId),
      AsyncResult.success(Option.none()),
      skip,
    ],
    [
      environmentSession.sessionStateAtom(environmentId),
      AsyncResult.success(READ_SESSION_STATE),
      skip,
    ],
  ] as const;
}

function withHostEnvironment(hostEnvironmentId: string | null): Disposable {
  const previous = appAtomRegistry.get(hostEnvironmentIdAtom);
  appAtomRegistry.set(hostEnvironmentIdAtom, hostEnvironmentId);
  return { [Symbol.dispose]: () => appAtomRegistry.set(hostEnvironmentIdAtom, previous) };
}

async function withViewport(width: number, height: number): Promise<AsyncDisposable> {
  const initial = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(width, height);
  return { [Symbol.asyncDispose]: () => page.viewport(initial.width, initial.height) };
}

function DownloadTrigger({
  environmentId,
  nextFilePath,
}: {
  readonly environmentId: EnvironmentId;
  readonly nextFilePath: () => Promise<string>;
}) {
  const downloadFile = useFileDownload(environmentId);
  return (
    <button type="button" onClick={() => downloadFile?.("/repo", nextFilePath())}>
      Download file
    </button>
  );
}

describe("file download and pop-out toast placement", () => {
  it("shows a bottom-right Bottega toast immediately at 0ms for non-local downloads and reuses it on failure", async () => {
    const pendingPath = Promise.withResolvers<string>();
    using _host = withHostEnvironment(localEnv);

    await using _viewport = await withViewport(1280, 800);
    await using screen = await render(
      <RegistryProvider initialValues={sessionInitialValues(remoteEnv)}>
        <ToastProvider>
          <DownloadTrigger environmentId={remoteEnv} nextFilePath={() => pendingPath.promise} />
        </ToastProvider>
      </RegistryProvider>,
    );

    const downloadButton = screen
      .getByRole("button", { name: "Download file" })
      .element() as HTMLButtonElement;

    {
      using _timers = fakeTimers();

      // Dispatch synchronously while fake timers are frozen: userEvent.click advances fake timers
      // in 50ms ticks while Playwright waits for IPC, which would mask a 300ms delay under load.
      await act(() => downloadButton.click());

      // Assert before advancing any timer: a reintroduced 300ms delay would fail here.
      const viewport = document.querySelector("[data-slot=toast-viewport]");
      expect(viewport).toHaveAttribute("data-position", "bottom-right");
      const toastCard = viewport?.querySelector(".toast-solid");
      expect(toastCard).not.toBeNull();
      expect(toastCard?.querySelector("[data-slot=toast-title]")?.textContent).toBe(
        "Downloading file…",
      );
      expect(toastCard?.querySelector('[role="status"]')).not.toBeNull();
      expect(toastCard?.querySelector("[data-slot=toast-close]")).not.toBeNull();

      pendingPath.reject(new Error("Connection reset"));
      await act(() => vi.advanceTimersByTimeAsync(0));

      const titles = document.querySelectorAll("[data-slot=toast-title]");
      expect(titles).toHaveLength(1);
      expect(titles[0]?.textContent).toBe("Could not download file");
      expect(document.querySelector("[data-slot=toast-description]")?.textContent).toBe(
        "Connection reset",
      );
      expect(viewport).toHaveAttribute("data-position", "bottom-right");
    }

    await userEvent.click(page.getByRole("button", { name: "Dismiss notification" }));
    await expect.element(page.getByText("Could not download file")).not.toBeInTheDocument();
  });

  it("defers the progress toast by 300ms for downloads on this computer", async () => {
    const fastPath = Promise.withResolvers<string>();
    const slowPath = Promise.withResolvers<string>();
    const queue = [fastPath.promise, slowPath.promise];
    using _host = withHostEnvironment(localEnv);

    await using _viewport = await withViewport(1280, 800);
    await using screen = await render(
      <RegistryProvider initialValues={sessionInitialValues(localEnv)}>
        <ToastProvider>
          <DownloadTrigger environmentId={localEnv} nextFilePath={() => queue.shift()!} />
        </ToastProvider>
      </RegistryProvider>,
    );

    const downloadButton = screen
      .getByRole("button", { name: "Download file" })
      .element() as HTMLButtonElement;

    {
      using _timers = fakeTimers();

      // Failing before 300ms cancels the loading timer so no stale loading toast appears later.
      await act(() => downloadButton.click());
      expect(document.querySelector("[data-slot=toast-title]")).toBeNull();

      fastPath.reject(new Error("Missing file"));
      await act(() => vi.advanceTimersByTimeAsync(0));
      await act(() => vi.advanceTimersByTime(300));
      const errorTitles = document.querySelectorAll("[data-slot=toast-title]");
      expect(errorTitles).toHaveLength(1);
      expect(errorTitles[0]?.textContent).toBe("Could not download file");
    }

    await userEvent.click(page.getByRole("button", { name: "Dismiss notification" }));
    await expect.element(page.getByText("Could not download file")).not.toBeInTheDocument();

    {
      using _timers = fakeTimers();

      // A slow local download stays quiet until 300ms, then shows the bottom-right progress toast.
      await act(() => downloadButton.click());
      await act(() => vi.advanceTimersByTime(299));
      expect(document.querySelector("[data-slot=toast-title]")).toBeNull();

      await act(() => vi.advanceTimersByTime(1));
      expect(document.querySelector("[data-slot=toast-title]")?.textContent).toBe(
        "Downloading file…",
      );
      expect(document.querySelector("[data-slot=toast-viewport]")).toHaveAttribute(
        "data-position",
        "bottom-right",
      );
    }

    await userEvent.click(page.getByRole("button", { name: "Dismiss notification" }));
    await expect.element(page.getByText("Downloading file…")).not.toBeInTheDocument();
  });

  it("updates toast placement dynamically from the active pop-out window's own width across resizes", async () => {
    const iframe = document.createElement("iframe");
    iframe.style.position = "fixed";
    iframe.style.top = "0";
    iframe.style.left = "0";
    iframe.style.width = "800px";
    iframe.style.height = "600px";
    iframe.style.border = "0";
    document.body.append(iframe);

    const popoutWindow = iframe.contentWindow!;
    const popoutDocument = iframe.contentDocument!;
    const popups = popoutDocument.createElement("div");
    popoutDocument.body.append(popups);

    const popout: ThreadPopout = {
      key: "env-popout:thread-popout",
      name: "t3-thread-popout:test",
      threadRef: {
        environmentId: EnvironmentId.make("env-popout"),
        threadId: ThreadId.make("thread-popout"),
      },
      window: popoutWindow,
      chat: popoutDocument.createElement("div"),
      popups,
      ChatView: (() => null) as unknown as ThreadPopout["ChatView"],
      stopMirroringStyles: () => {},
    };

    await using _viewport = await withViewport(390, 844);
    try {
      useThreadPopoutStore.setState({ popouts: [popout], workingKey: popout.key });
      await using _screen = await render(<ToastProvider>{null}</ToastProvider>);

      const toastId = toastManager.add({ type: "loading", title: "Downloading file…" });
      try {
        await vi.waitFor(() => {
          const viewport = popups.querySelector("[data-slot=toast-viewport]");
          expect(viewport).not.toBeNull();
          expect(viewport?.ownerDocument).toBe(popoutDocument);
          expect(viewport).toHaveAttribute("data-position", "bottom-right");
          expect(popups.textContent).toContain("Downloading file…");
        });

        iframe.style.width = "400px";
        await vi.waitFor(() => {
          expect(popups.querySelector("[data-slot=toast-viewport]")).toHaveAttribute(
            "data-position",
            "top-right",
          );
        });

        iframe.style.width = "800px";
        await vi.waitFor(() => {
          expect(popups.querySelector("[data-slot=toast-viewport]")).toHaveAttribute(
            "data-position",
            "bottom-right",
          );
        });
      } finally {
        toastManager.close(toastId);
      }
    } finally {
      useThreadPopoutStore.setState({ popouts: [], workingKey: null });
      iframe.remove();
    }
  });
});
