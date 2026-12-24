/**
 * [INPUT]: A SpaceItem (Base table or Open Artifact) and its environment HTTP base URL.
 * [OUTPUT]: A Figma-style 16:10 neutral-canvas thumbnail well with a crisp bottom divider and type-aware fallback wireframes.
 * [POS]: Visual preview surface for every card in the Space (/apps/space) gallery grid.
 * [PROTOCOL]: Update this header when making changes.
 */

import { resolveAssetUrl } from "@t3tools/client-runtime/state/assets";
import type { OpenArtifactTypeId } from "@t3tools/contracts/bottega";
import { useState } from "react";
import { observeIntersection } from "~/lib/observeIntersection";
import { cn } from "~/lib/utils";
import { useEnvironmentHttpBaseUrl } from "~/state/environments";
import type { SpaceItem } from "./spaceFeed.logic";
import {
  forgetFailedSpaceThumbnail,
  getLastLoadedSpaceThumbnail,
  isSpaceThumbnailLoaded,
  recordLoadedSpaceThumbnail,
  resolveSpaceThumbnailPresentation,
} from "./spaceThumbnailCache.logic";
import { SPACE_TYPE_META, SpaceTypeIcon, type SpaceCreationTypeId } from "./spaceTypes";

function thumbnailImageFitClass(type: OpenArtifactTypeId): string {
  switch (type) {
    case "design":
    case "slides":
    case "motion":
      return "object-contain object-center";
    case "whiteboard":
      return "object-cover object-center";
    case "sheets":
      return "object-cover object-left-top";
    case "docs":
    case "data":
    case "design-system":
      return "object-cover object-top";
  }
}

function SpaceThumbnailFallback({ type }: { type: SpaceCreationTypeId }) {
  const meta = SPACE_TYPE_META[type];
  const sheetClass =
    "border border-foreground/8 bg-card shadow-xs dark:border-foreground/11 dark:shadow-none";

  switch (type) {
    case "base":
    case "sheets":
      return (
        <div className="flex size-full items-center justify-center p-3.5">
          <div className={cn("flex size-full flex-col overflow-hidden rounded-md", sheetClass)}>
            <div className="grid grid-cols-[1.2fr_1fr_0.8fr] items-center gap-2 border-b border-foreground/7 bg-muted/45 px-2.5 py-2 dark:border-foreground/8">
              <span
                className="h-1.5 w-4/5 rounded-full"
                style={{ backgroundColor: meta.barStrong }}
              />
              <span className="h-1.5 w-3/5 rounded-full bg-foreground/15" />
              <span className="h-1.5 w-2/3 rounded-full bg-foreground/12" />
            </div>
            <div className="grid flex-1 grid-rows-3 divide-y divide-foreground/5 dark:divide-foreground/7">
              <div className="grid grid-cols-[1.2fr_1fr_0.8fr] items-center gap-2 px-2.5">
                <span className="h-1.5 w-3/4 rounded-full bg-foreground/14" />
                <span
                  className="h-2 w-10 rounded-full opacity-75"
                  style={{ backgroundColor: meta.barSoft }}
                />
                <span className="h-1.5 w-1/2 rounded-full bg-foreground/10" />
              </div>
              <div className="grid grid-cols-[1.2fr_1fr_0.8fr] items-center gap-2 px-2.5">
                <span className="h-1.5 w-2/3 rounded-full bg-foreground/12" />
                <span className="h-1.5 w-3/5 rounded-full bg-foreground/10" />
                <span className="h-1.5 w-2/3 rounded-full bg-foreground/10" />
              </div>
              <div className="grid grid-cols-[1.2fr_1fr_0.8fr] items-center gap-2 px-2.5">
                <span className="h-1.5 w-4/5 rounded-full bg-foreground/12" />
                <span
                  className="h-2 w-8 rounded-full opacity-60"
                  style={{ backgroundColor: meta.barSoft }}
                />
                <span className="h-1.5 w-2/5 rounded-full bg-foreground/10" />
              </div>
            </div>
          </div>
        </div>
      );

    case "design":
      return (
        <div className="flex size-full items-center justify-center gap-3 p-4">
          <div className="flex h-[78%] w-[52%] flex-col gap-1.5">
            <span className="h-1 w-9 rounded-full bg-foreground/18" />
            <div className={cn("flex flex-1 flex-col gap-2 rounded-md p-2.5", sheetClass)}>
              <span
                className="h-5 w-full rounded-xs opacity-85"
                style={{ backgroundColor: meta.barSoft }}
              />
              <span className="h-1.5 w-3/4 rounded-full bg-foreground/14" />
              <span className="h-1.5 w-1/2 rounded-full bg-foreground/10" />
            </div>
          </div>
          <div className="flex h-[78%] w-[32%] flex-col gap-1.5">
            <span className="h-1 w-6 rounded-full bg-foreground/15" />
            <div className={cn("flex flex-1 flex-col gap-1.5 rounded-md p-2", sheetClass)}>
              <span
                className="h-2 w-2/3 rounded-full"
                style={{ backgroundColor: meta.barStrong }}
              />
              <span className="h-1.5 w-full rounded-full bg-foreground/10" />
              <span className="mt-auto h-6 w-full rounded-xs bg-muted" />
            </div>
          </div>
        </div>
      );

    case "slides":
      return (
        <div className="flex size-full items-center justify-center p-4">
          <div
            className={cn(
              "flex aspect-video w-[86%] items-center gap-3 rounded-md p-3.5",
              sheetClass,
            )}
          >
            <div className="flex flex-1 flex-col gap-2">
              <span
                className="h-2 w-4/5 rounded-full"
                style={{ backgroundColor: meta.barStrong }}
              />
              <span className="h-1.5 w-full rounded-full bg-foreground/14" />
              <span className="h-1.5 w-2/3 rounded-full bg-foreground/10" />
            </div>
            <span
              className="h-full w-[38%] rounded-sm opacity-75"
              style={{ backgroundColor: meta.barSoft }}
            />
          </div>
        </div>
      );

    case "docs":
      return (
        <div className="flex size-full items-end justify-center px-6 pt-3.5">
          <div
            className={cn(
              "flex h-full w-[70%] flex-col gap-2 rounded-t-md border-b-0 px-3.5 pt-3.5",
              sheetClass,
            )}
          >
            <span className="h-2 w-3/5 rounded-full" style={{ backgroundColor: meta.barStrong }} />
            <div className="mt-1 flex flex-col gap-1.5">
              <span className="h-1.5 w-full rounded-full bg-foreground/14" />
              <span className="h-1.5 w-11/12 rounded-full bg-foreground/11" />
              <span className="h-1.5 w-4/5 rounded-full bg-foreground/10" />
            </div>
            <div className="mt-1.5 flex flex-col gap-1.5">
              <span className="h-1.5 w-full rounded-full bg-foreground/10" />
              <span className="h-1.5 w-3/4 rounded-full bg-foreground/9" />
            </div>
          </div>
        </div>
      );

    case "whiteboard":
      return (
        <div className="relative flex size-full items-center justify-center p-4">
          <svg
            aria-hidden="true"
            viewBox="0 0 220 120"
            fill="none"
            className="size-full max-w-[88%] text-foreground/20"
          >
            <path
              d="M74 44h28c6 0 10 4 10 10v12c0 6 4 10 10 10h24"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
            <path
              d="M74 44h28c6 0 10-4 10-10v-2c0-6 4-10 10-10h24"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeDasharray="3 3"
            />
          </svg>
          <div
            className={cn("absolute left-[14%] top-[28%] h-8 w-16 rounded-md p-1.5", sheetClass)}
          >
            <span
              className="block h-1.5 w-9 rounded-full"
              style={{ backgroundColor: meta.barStrong }}
            />
            <span className="mt-1.5 block h-1 w-6 rounded-full bg-foreground/14" />
          </div>
          <div
            className={cn("absolute right-[14%] top-[16%] h-7 w-16 rounded-md p-1.5", sheetClass)}
          >
            <span className="block h-1.5 w-10 rounded-full bg-foreground/16" />
          </div>
          <div
            className={cn(
              "absolute right-[14%] bottom-[22%] h-8 w-16 rounded-md p-1.5",
              sheetClass,
            )}
          >
            <span
              className="block h-1.5 w-8 rounded-full opacity-85"
              style={{ backgroundColor: meta.barSoft }}
            />
            <span className="mt-1.5 block h-1 w-10 rounded-full bg-foreground/12" />
          </div>
        </div>
      );

    case "data":
      return (
        <div className="flex size-full items-center justify-center p-3.5">
          <div className={cn("flex size-full flex-col gap-2.5 rounded-md p-3", sheetClass)}>
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-sm bg-muted/65 p-1.5">
                <span className="block h-1 w-8 rounded-full bg-foreground/15" />
                <span
                  className="mt-1.5 block h-2 w-12 rounded-full"
                  style={{ backgroundColor: meta.barStrong }}
                />
              </div>
              <div className="rounded-sm bg-muted/65 p-1.5">
                <span className="block h-1 w-7 rounded-full bg-foreground/15" />
                <span className="mt-1.5 block h-2 w-10 rounded-full bg-foreground/22" />
              </div>
            </div>
            <div className="mt-auto flex flex-1 items-end gap-2 px-1 pt-1">
              <span className="h-[42%] flex-1 rounded-t-xs bg-foreground/12" />
              <span className="h-[64%] flex-1 rounded-t-xs bg-foreground/16" />
              <span
                className="h-[52%] flex-1 rounded-t-xs opacity-80"
                style={{ backgroundColor: meta.barSoft }}
              />
              <span
                className="h-[88%] flex-1 rounded-t-xs"
                style={{ backgroundColor: meta.barStrong }}
              />
              <span className="h-[70%] flex-1 rounded-t-xs bg-foreground/18" />
            </div>
          </div>
        </div>
      );

    case "design-system":
      return (
        <div className="flex size-full items-center justify-center p-3.5">
          <div className={cn("flex size-full flex-col gap-2.5 rounded-md p-3", sheetClass)}>
            <div className="grid grid-cols-4 gap-1.5">
              <span
                className="aspect-square rounded-sm"
                style={{ backgroundColor: meta.barStrong }}
              />
              <span
                className="aspect-square rounded-sm"
                style={{ backgroundColor: meta.barSoft }}
              />
              <span className="aspect-square rounded-sm bg-foreground/80" />
              <span className="aspect-square rounded-sm border border-foreground/8 bg-muted dark:border-foreground/12" />
            </div>
            <div className="mt-auto flex flex-col gap-1.5">
              <span className="h-2 w-1/2 rounded-full bg-foreground/22" />
              <span className="h-1.5 w-4/5 rounded-full bg-foreground/12" />
            </div>
          </div>
        </div>
      );

    case "motion":
      return (
        <div className="flex size-full items-center justify-center p-4">
          <div
            className={cn(
              "flex aspect-video w-[86%] flex-col justify-between rounded-md p-2.5",
              sheetClass,
            )}
          >
            <div className="flex flex-1 items-center justify-center">
              <span
                className="grid size-7 place-items-center rounded-full opacity-90"
                style={{ backgroundColor: meta.barSoft, color: meta.barStrong }}
              >
                <svg aria-hidden="true" viewBox="0 0 12 12" className="ml-0.5 size-3">
                  <path d="M3 2l7 4-7 4V2Z" fill="currentColor" />
                </svg>
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <span
                className="h-1 w-2/5 rounded-full"
                style={{ backgroundColor: meta.barStrong }}
              />
              <span className="h-1 flex-1 rounded-full bg-foreground/12" />
            </div>
          </div>
        </div>
      );
  }
}

export function SpaceCardThumbnail({ item }: { item: SpaceItem }) {
  const httpBaseUrl = useEnvironmentHttpBaseUrl(item.environmentId);
  const [inView, setInView] = useState(() => typeof IntersectionObserver === "undefined");
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const [failedStaleUrl, setFailedStaleUrl] = useState<string | null>(null);

  const artifactType = item.kind === "artifact" ? item.type : null;
  const typeId: SpaceCreationTypeId = artifactType ?? "base";
  const url =
    item.kind === "artifact" && item.thumbnailUrl && httpBaseUrl
      ? resolveAssetUrl(httpBaseUrl, item.thumbnailUrl)
      : null;
  const cachedLoaded = isSpaceThumbnailLoaded(url);
  const previousLoadedUrl = getLastLoadedSpaceThumbnail(item.id);
  const { displayUrl, ready, stalePreviewUrl, showLoading, showFallback, needsIntersection } =
    resolveSpaceThumbnailPresentation({
      url,
      loadedUrl,
      failedUrl,
      cachedLoaded,
      previousLoadedUrl,
      failedStaleUrl,
    });
  const shouldLoadImage =
    (inView || !needsIntersection) &&
    displayUrl !== null &&
    artifactType !== null &&
    failedUrl !== displayUrl;

  return (
    <div
      aria-hidden="true"
      ref={
        typeof IntersectionObserver === "undefined"
          ? undefined
          : (node) => {
              if (!node) return;
              return observeIntersection(
                node,
                (entry) => {
                  setInView(entry.isIntersecting);
                },
                { rootMargin: "200px" },
              );
            }
      }
      className="relative aspect-[16/10] w-full overflow-hidden border-b border-border/80 bg-muted"
    >
      {stalePreviewUrl && artifactType ? (
        <img
          src={stalePreviewUrl}
          alt=""
          decoding="sync"
          referrerPolicy="no-referrer"
          onError={() => {
            forgetFailedSpaceThumbnail(item.id, stalePreviewUrl);
            setFailedStaleUrl(stalePreviewUrl);
          }}
          className={cn("absolute inset-0 size-full", thumbnailImageFitClass(artifactType))}
        />
      ) : null}

      {shouldLoadImage ? (
        <img
          ref={(node) => {
            if (node && node.complete && node.naturalWidth > 0 && loadedUrl !== displayUrl) {
              recordLoadedSpaceThumbnail(item.id, displayUrl);
              setLoadedUrl(displayUrl);
            }
          }}
          src={displayUrl}
          alt=""
          decoding={ready ? "sync" : "async"}
          referrerPolicy="no-referrer"
          onLoad={() => {
            recordLoadedSpaceThumbnail(item.id, displayUrl);
            setLoadedUrl(displayUrl);
          }}
          onError={() => {
            forgetFailedSpaceThumbnail(item.id, displayUrl);
            if (displayUrl === url) {
              setFailedUrl(displayUrl);
            } else {
              setFailedStaleUrl(displayUrl);
            }
          }}
          className={cn(
            "absolute inset-0 size-full",
            thumbnailImageFitClass(artifactType),
            !ready && "invisible",
          )}
        />
      ) : null}

      {showLoading ? (
        <div className="grid size-full place-items-center text-muted-foreground/30">
          <SpaceTypeIcon type={typeId} className="size-6 animate-pulse" strokeWidth={1.5} />
        </div>
      ) : showFallback ? (
        <SpaceThumbnailFallback type={typeId} />
      ) : null}
    </div>
  );
}
