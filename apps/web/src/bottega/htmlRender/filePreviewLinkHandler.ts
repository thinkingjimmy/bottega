/**
 * [INPUT]: Active preview iframe, owner window, incoming MessageEvent, threadRef, local HTML Blob, and postMessage helper.
 * [OUTPUT]: useOpenDocumentFrameLink, handleFilePreviewLinkMessage, handleFilePreviewLinksReady, enableFilePreviewLinks, and prepareLocalHtmlPreviewBlob.
 * [POS]: Routes trusted external http(s) clicks from FileDocument iframes to Bottega's built-in browser by default, handles parent-child link-bridge handshakes, and prepares local HTML preview blobs.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import {
  filePreviewEnableLinksMessage,
  isFilePreviewLinksReady,
} from "@t3tools/shared/bottega/filePreviewLinks";
import {
  FILE_PREVIEW_SCROLL_SCRIPT,
  htmlRenderResult,
  readHtmlRenderLinkRequest,
} from "@t3tools/shared/htmlRender";

import { useOpenLink } from "~/browser/useOpenLink";
import { isWebUrl } from "@t3tools/shared/url";
import { useOpenIssueLink } from "~/lib/openIssueLink";
import { useOpenChangeRequestLink } from "~/lib/openPullRequestLink";

export interface DocumentFrameLinkModifiers {
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
}

function readShiftKey(data: unknown): boolean {
  if (typeof data !== "object" || data === null) return false;
  const params = (data as { readonly params?: unknown }).params;
  return (
    typeof params === "object" &&
    params !== null &&
    (params as { readonly shiftKey?: unknown }).shiftKey === true
  );
}

export function useOpenDocumentFrameLink(
  threadRef: ScopedThreadRef | undefined,
  options?: {
    readonly onInAppOpen?: (() => void) | undefined;
  },
): (url: string, modifiers: DocumentFrameLinkModifiers) => void {
  const openChangeRequestLink = useOpenChangeRequestLink(threadRef);
  const openIssueLink = useOpenIssueLink(threadRef);
  const openLink = useOpenLink(threadRef);
  const onInAppOpen = options?.onInAppOpen;

  return (url, modifiers) => {
    if (
      !modifiers.metaKey &&
      !modifiers.ctrlKey &&
      !modifiers.shiftKey &&
      threadRef !== undefined
    ) {
      const event = {
        ...modifiers,
        preventDefault: () => undefined,
        stopPropagation: () => undefined,
      };
      if (
        openChangeRequestLink(event, url, undefined, threadRef.environmentId) ||
        openIssueLink(event, url, threadRef.environmentId)
      ) {
        onInAppOpen?.();
        return;
      }
    }
    // Plain clicks prefer Bottega's built-in browser even under fresh default settings;
    // Cmd/Ctrl+click and unavailable preview runtimes still route through useOpenInSystemBrowser.
    void openLink(url, {
      event: modifiers,
      preference: "app",
      ...(onInAppOpen ? { onInAppOpen } : {}),
    }).catch((cause: unknown) => console.error(cause));
  };
}

export function enableFilePreviewLinks(
  view: Window,
  frame: HTMLIFrameElement,
  reply: (ownerView: Window, target: Window, message: unknown) => void,
): void {
  const page = frame.contentWindow;
  if (page === null) return;
  reply(frame.ownerDocument.defaultView ?? view, page, filePreviewEnableLinksMessage());
}

export function handleFilePreviewLinksReady(input: {
  readonly shownFrame: HTMLIFrameElement | null;
  readonly nextFrame: HTMLIFrameElement | null;
  readonly view: Window;
  readonly event: MessageEvent;
  readonly reply: (ownerView: Window, target: Window, message: unknown) => void;
}): boolean {
  if (!isFilePreviewLinksReady(input.event.data)) return false;
  const targetFrame =
    input.event.source === input.shownFrame?.contentWindow
      ? input.shownFrame
      : input.event.source === input.nextFrame?.contentWindow
        ? input.nextFrame
        : null;
  if (targetFrame === null) return false;
  enableFilePreviewLinks(input.view, targetFrame, input.reply);
  return true;
}

export function handleFilePreviewLinkMessage(input: {
  readonly frame: HTMLIFrameElement | null;
  readonly view: Window;
  readonly event: MessageEvent;
  readonly open: (url: string, modifiers: DocumentFrameLinkModifiers) => void;
  readonly reply: (ownerView: Window, target: Window, message: unknown) => void;
}): void {
  const { frame, view, event, open, reply } = input;
  if (frame === null || event.source !== frame.contentWindow) return;
  if (frame.ownerDocument.activeElement !== frame) return;
  const frameView = frame.ownerDocument.defaultView ?? view;
  if (frameView.navigator.userActivation?.isActive === false) return;
  const linkRequest = readHtmlRenderLinkRequest(event.data);
  if (linkRequest === undefined || !isWebUrl(linkRequest.url)) return;
  open(linkRequest.url, { ...linkRequest, shiftKey: readShiftKey(event.data) });
  const page = frame.contentWindow;
  if (page !== null) {
    reply(frameView, page, htmlRenderResult(linkRequest.id));
  }
}

export function prepareLocalHtmlPreviewBlob(file: Blob, isHtmlPreview: boolean): Blob {
  if (!isHtmlPreview) return file;
  return new Blob([file, FILE_PREVIEW_SCROLL_SCRIPT], { type: file.type || "text/html" });
}
