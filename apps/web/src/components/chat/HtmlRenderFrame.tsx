import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import {
  clampHtmlRenderFitHeight,
  HTML_RENDER_COLUMN_WIDTH,
  HTML_RENDER_MAX_FIT_HEIGHT,
  HTML_RENDER_SELECTION_PARAM,
  htmlRenderFileName,
  htmlRenderFitHeight,
  type HtmlRenderReference,
} from "@t3tools/shared/htmlRender";
import { T, useGT, Var } from "gt-react";
import { Maximize2Icon } from "lucide-react";
import { useEffect, useState } from "react";

import { useAssetUrlRefresh } from "~/assets/assetUrls";
// bottega: Serve inline HTML renders from WS + IndexedDB cache via sandboxed srcDoc with a delayed loading skeleton.
import {
  type HtmlRenderDialogSource,
  useCachedHtmlRender,
} from "~/bottega/htmlRender/htmlRenderLoader";
import {
  HtmlRenderLoadingSkeleton,
  useFrameReadiness,
} from "~/bottega/htmlRender/HtmlRenderLoadingSkeleton";
import { cn } from "~/lib/utils";

import { HtmlRenderDocument } from "../files/BrowserDocumentFrame";
import { Button } from "../ui/button";
import { toastManager } from "../ui/toast";
import { readRenderHeights, rememberRenderHeight, renderHeightKey } from "./htmlRenderHeights";
import { HtmlRenderDialog } from "./HtmlRenderDialog";
import type { AssistantCitationSourceAnchor } from "~/lib/assistantTextSelection";
import { observeResize } from "~/lib/observeResize";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

function previewRemoteSrc(url: string) {
  const src = new URL(url, window.location.href);
  src.searchParams.set(HTML_RENDER_SELECTION_PARAM, "");
  return src.href;
}

export function HtmlRenderFrame(props: {
  readonly onAskInSideChat?: ((text: string) => boolean) | undefined;
  readonly onCite?:
    | ((text: string, sourceAnchor?: AssistantCitationSourceAnchor) => boolean)
    | undefined;
  readonly environmentId: EnvironmentId;
  readonly htmlRender: HtmlRenderReference;
  readonly threadRef: ScopedThreadRef | undefined;
  readonly onFullscreenChange?: (fullscreen: boolean) => void;
}) {
  const gt = useGT();
  const { attachmentId, title } = props.htmlRender;
  const [width, setWidth] = useState(HTML_RENDER_COLUMN_WIDTH);
  const observeBox = (box: HTMLDivElement) => {
    setWidth(box.clientWidth);
    return observeResize(box, ([entry]) => {
      if (entry) setWidth(entry.contentRect.width);
    });
  };
  const [contentHeight, setContentHeight] = useState<number>();
  const [remembered] = useState(readRenderHeights);
  const knownHeight =
    contentHeight ?? remembered.get(renderHeightKey(props.environmentId, attachmentId, width));
  const height = htmlRenderFitHeight(props.htmlRender, width, knownHeight);
  const fileName = htmlRenderFileName(title);
  const resource = {
    _tag: "attachment" as const,
    attachmentId,
    fileName,
    mimeType: "text/html",
    disposition: "inline" as const,
  };
  const refresh = useAssetUrlRefresh(props.environmentId, resource);
  // bottega: Resolve from memory/IndexedDB cache or single-RTT WS RPC instead of cold signed-URL fetches.
  const cached = useCachedHtmlRender(props.environmentId, props.htmlRender, refresh);
  const { isLoaded: frameLoaded, markLoaded: markFrameLoaded } = useFrameReadiness(
    cached.documentKey,
  );
  const [expandedSource, setExpandedSource] = useState<HtmlRenderDialogSource | null>(null);
  const { onFullscreenChange } = props;
  // Tied to the viewer's lifetime: unmounting while expanded must still release
  // the timeline's follow pin, which a close handler alone never reaches.
  const expanded = expandedSource !== null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- holds the parent's fullscreen pin while expanded and releases it on collapse or unmount
  useEffect(() => {
    if (!expanded) return;
    onFullscreenChange?.(true);
    return () => onFullscreenChange?.(false);
  }, [expanded, onFullscreenChange]);

  return (
    <div ref={observeBox} className="group/html-render relative" style={{ height }}>
      {cached.resolved !== null ? (
        <>
          <HtmlRenderDocument
            src={
              cached.resolved.kind === "remote" ? previewRemoteSrc(cached.resolved.url) : undefined
            }
            srcDoc={cached.resolved.kind === "html" ? cached.resolved.html : undefined}
            title={title}
            threadRef={props.threadRef}
            onAskInSideChat={props.onAskInSideChat}
            onCite={props.onCite}
            className={cn("block size-full", !frameLoaded && "opacity-0")}
            containScroll
            awaitingHeight={knownHeight === undefined}
            // bottega: MessagesTimeline already virtualizes rows; load eagerly and clear the skeleton on load/height.
            eager
            onLoad={markFrameLoaded}
            onContentHeight={(displayHeight, measured) => {
              markFrameLoaded();
              // A held page asks for more than it gets, so its height would reopen it taller.
              const held = displayHeight < clampHtmlRenderFitHeight(measured.height);
              // Older published pages only send a height.
              rememberRenderHeight(
                renderHeightKey(props.environmentId, attachmentId, measured.width ?? width),
                held ? HTML_RENDER_MAX_FIT_HEIGHT : measured.height,
              );
              setContentHeight(displayHeight);
            }}
            onFullscreenChange={onFullscreenChange}
          />
          <div className="absolute end-2 top-2 flex gap-1 opacity-0 transition-opacity duration-150 focus-within:opacity-100 group-hover/html-render:opacity-100 pointer-coarse:opacity-100">
            <SharedTooltipTrigger
              render={
                <Button
                  aria-label={gt`Open full screen`}
                  size="icon-xs"
                  variant="glass"
                  onClick={async () => {
                    const source = await cached.resolveFullscreenSource();
                    if (source !== null) setExpandedSource(source);
                    else
                      toastManager.add({
                        type: "error",
                        title: gt`Page unavailable`,
                        description: gt`Reconnect to the environment and try again.`,
                      });
                  }}
                />
              }
              label={
                <>
                  <T>Open full screen</T>
                </>
              }
              side="left"
            >
              <Maximize2Icon className="size-3.5" />
            </SharedTooltipTrigger>
          </div>
          {expandedSource !== null ? (
            <HtmlRenderDialog
              src={expandedSource.kind === "remote" ? expandedSource.url : undefined}
              srcDoc={expandedSource.kind === "html" ? expandedSource.html : undefined}
              htmlRender={props.htmlRender}
              threadRef={props.threadRef}
              onAskInSideChat={props.onAskInSideChat}
              onCite={props.onCite}
              onClose={() => setExpandedSource(null)}
            />
          ) : null}
        </>
      ) : cached.failed ? (
        // bottega: A failed page offers another try instead of a dead end.
        <div className="flex size-full flex-col items-center justify-center gap-2 text-muted-foreground text-xs">
          <p>
            <T>
              Unable to load <Var>{title}</Var>
            </T>
          </p>
          <Button size="xs" variant="outline" disabled={!cached.canRetry} onClick={cached.retry}>
            <T>Retry</T>
          </Button>
        </div>
      ) : null}
      {/* bottega: Delayed skeleton prevents blank remote gaps without flashing on fast local/cached renders. */}
      <HtmlRenderLoadingSkeleton
        loading={!cached.failed && !frameLoaded}
        title={title}
        height={height}
      />
    </div>
  );
}
