/**
 * [INPUT]: CDP navigation history payloads, Playwright page/CDP handles, and tab loading state.
 * [OUTPUT]: Leading-blank history flags, entry-ID-verified Back navigation with commit tracking, and an initial-commit blank-frame gate for preview viewers.
 * [POS]: Isolates Bottega's headless-tab history and pre-commit blank-frame guards from inherited ServerBrowser.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import type { CDPSession, Frame, Page, Request } from "playwright-core";

export interface NavigationHistoryEntryLike {
  readonly id?: number | undefined;
  readonly url?: string | undefined;
}

export interface NavigationHistoryLike {
  readonly currentIndex: number;
  readonly entries: ReadonlyArray<NavigationHistoryEntryLike>;
}

function isBlankHistoryEntry(entry: NavigationHistoryEntryLike | undefined): boolean {
  return entry?.url === "" || entry?.url === "about:blank";
}

function leadingBlankCount(entries: ReadonlyArray<NavigationHistoryEntryLike>): number {
  let count = 0;
  while (count < entries.length && isBlankHistoryEntry(entries[count])) {
    count += 1;
  }
  return count;
}

/**
 * Computes `canGoBack` / `canGoForward` while excluding only Chromium's leading `about:blank`
 * placeholder entry so freshly opened headless tabs do not advertise a bogus Back button, while
 * intentional intermediate blank entries stay symmetric between Back and Forward.
 */
export function resolveNavigationHistoryFlags(history: NavigationHistoryLike | null | undefined): {
  readonly canGoBack: boolean;
  readonly canGoForward: boolean;
} {
  if (!history || history.entries.length === 0) {
    return { canGoBack: false, canGoForward: false };
  }
  const index = Math.min(Math.max(history.currentIndex, 0), history.entries.length - 1);
  const firstRealIndex = leadingBlankCount(history.entries);
  return {
    canGoBack: index > firstRealIndex,
    canGoForward: index < history.entries.length - 1,
  };
}

/**
 * Returns the verified CDP history entry ID to navigate back to, or `null` when history cannot be
 * read or going back would land on Chromium's leading `about:blank` placeholder.
 */
export function resolveVerifiedBackEntryId(
  history: NavigationHistoryLike | null | undefined,
): number | null {
  if (!history || history.entries.length === 0) return null;
  const index = Math.min(Math.max(history.currentIndex, 0), history.entries.length - 1);
  const firstRealIndex = leadingBlankCount(history.entries);
  if (index <= firstRealIndex) return null;
  const previous = history.entries[index - 1];
  return typeof previous?.id === "number" ? previous.id : null;
}

function isMainFrameNavigationRequest(
  request: Pick<Request, "isNavigationRequest" | "frame">,
  page: Pick<Page, "mainFrame">,
): boolean {
  try {
    return request.isNavigationRequest() && request.frame() === page.mainFrame();
  } catch {
    return false;
  }
}

/**
 * Navigates back to a verified non-blank history entry by CDP `entryId` and awaits commit/settle so
 * concurrent navigations cannot shift Back onto `about:blank` and handoff tracking is preserved.
 */
export async function navigateBackAvoidingBlank(input: {
  readonly page: Pick<Page, "mainFrame" | "on" | "off"> & Partial<Pick<Page, "goBack">>;
  readonly session: Pick<CDPSession, "send">;
  readonly timeoutMs: number;
}): Promise<void> {
  const history = await input.session
    .send("Page.getNavigationHistory")
    .then((result) => result as NavigationHistoryLike)
    .catch(() => null);
  const entryId = resolveVerifiedBackEntryId(history);
  if (entryId === null) {
    if (resolveNavigationHistoryFlags(history).canGoBack && input.page.goBack) {
      await input.page.goBack({ timeout: input.timeoutMs });
    }
    return;
  }

  await Effect.runPromise(
    Effect.callback<void>((resume) => {
      const seenRequests = new WeakSet<Request>();
      const cleanup = () => {
        input.page.off("request", onRequest);
        input.page.off("framenavigated", onFrameNavigated);
        input.page.off("load", onDone);
        input.page.off("requestfailed", onRequestFailed);
        input.page.off("close", onDone);
      };
      const onDone = () => {
        cleanup();
        resume(Effect.void);
      };
      const onRequest = (request: Request) => {
        if (isMainFrameNavigationRequest(request, input.page)) {
          seenRequests.add(request);
        }
      };
      const onFrameNavigated = (frame: Frame) => {
        if (frame === input.page.mainFrame()) onDone();
      };
      const onRequestFailed = (request: Request) => {
        if (seenRequests.has(request) && isMainFrameNavigationRequest(request, input.page)) {
          onDone();
        }
      };

      input.page.on("request", onRequest);
      input.page.on("framenavigated", onFrameNavigated);
      input.page.on("load", onDone);
      input.page.on("requestfailed", onRequestFailed);
      input.page.on("close", onDone);

      void input.session.send("Page.navigateToHistoryEntry", { entryId }).catch(onDone);
      return Effect.sync(cleanup);
    }).pipe(Effect.timeoutOption(Duration.millis(input.timeoutMs)), Effect.asVoid),
  );
}

export interface InitialCommitTabState {
  readonly loading: boolean;
  readonly page: { readonly url: () => string };
}

export interface InitialCommitFrameGate {
  readonly shouldDropLiveFrame: () => boolean;
  readonly onLiveFrameAccepted: () => void;
  readonly shouldCaptureStill: () => boolean;
  readonly onPaused: () => void;
  readonly onNavigationSettled: (input: {
    readonly canPushStill: boolean;
    readonly pushStill: () => void;
  }) => void;
}

function isAwaitingInitialCommit(tab: InitialCommitTabState): boolean {
  const currentUrl = tab.page.url();
  return tab.loading && (currentUrl === "" || currentUrl === "about:blank");
}

/**
 * Per-viewer gate that keeps viewers in their connecting state instead of painting a blank
 * `about:blank` frame while a freshly opened tab is still awaiting its first navigation commit.
 */
export function createInitialCommitFrameGate(tab: InitialCommitTabState): InitialCommitFrameGate {
  let waitingForInitialCommit = false;
  return {
    shouldDropLiveFrame: () => isAwaitingInitialCommit(tab),
    onLiveFrameAccepted: () => {
      waitingForInitialCommit = false;
    },
    shouldCaptureStill: () => {
      if (isAwaitingInitialCommit(tab)) {
        waitingForInitialCommit = true;
        return false;
      }
      return true;
    },
    onPaused: () => {
      waitingForInitialCommit = false;
    },
    onNavigationSettled: ({ canPushStill, pushStill }) => {
      if (!waitingForInitialCommit || isAwaitingInitialCommit(tab)) return;
      waitingForInitialCommit = false;
      if (canPushStill) pushStill();
    },
  };
}

export function notifyTabInitialNavigationSettled(tab: {
  readonly viewers: Iterable<{ readonly notifyInitialNavigationSettled?: () => void }>;
}): void {
  for (const viewer of tab.viewers) {
    viewer.notifyInitialNavigationSettled?.();
  }
}
