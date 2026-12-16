/**
 * [INPUT]: Shared Space creation icons, chalk doodles, AppListing preview frames, and localized example data.
 * [OUTPUT]: High-craft Space miniature preview for the /apps cover and dual contrasting preview frames for /apps/catalog/space.
 * [POS]: Visual preview components shared by SpaceDirectoryCover and SpaceAppListing.
 * [PROTOCOL]: Update this header when making changes.
 */

import { msg, T, useMessages } from "gt-react";
import { cn } from "~/lib/utils";
import {
  SPACE_TYPE_META,
  SpaceGlyph,
  SpaceTileDoodle,
  SpaceTypeIcon,
  type SpaceCreationTypeId,
} from "../../space/spaceTypes";
import { AppListingPreviews, AppPreviewFrame } from "../AppListing";

const coverTileTypes: readonly SpaceCreationTypeId[] = ["base", "docs", "slides", "design"];

const exampleCreations = [
  { title: msg("Roadmap tracker"), type: "base" as const },
  { title: msg("Q4 product review"), type: "slides" as const },
  { title: msg("Interface redesign"), type: "design" as const },
] as const;

const exampleTableRows = [
  { task: msg("Launch Space"), status: msg("In progress"), version: "0.1.9", done: false },
  { task: msg("Base trash & undo"), status: msg("In progress"), version: "0.1.9", done: false },
  { task: msg("Unified toolbar"), status: msg("Done"), version: "0.1.8", done: true },
] as const;

export function SpaceCoverPreview() {
  const translate = useMessages();
  return (
    <div className="flex flex-col text-foreground">
      <div className="flex items-center justify-between border-b border-border px-3.5 py-2.5">
        <span className="text-xs font-semibold">
          <T>Space</T>
        </span>
        <span className="text-3xs text-muted-foreground">
          <T>Example data</T>
        </span>
      </div>
      <div className="flex flex-col gap-3 p-3">
        <div className="grid grid-cols-4 gap-2">
          {coverTileTypes.map((typeId) => {
            const meta = SPACE_TYPE_META[typeId];
            return (
              <div key={typeId} className="flex flex-col gap-1">
                <div
                  className={cn(
                    "relative flex aspect-[10/7] items-center justify-center overflow-hidden rounded-lg",
                    meta.washClass,
                  )}
                >
                  <SpaceTileDoodle type={typeId} />
                  <SpaceTypeIcon type={typeId} className="relative size-5.5" strokeWidth={1.65} />
                </div>
                <span className="truncate pl-0.5 text-3xs text-muted-foreground">
                  {translate(meta.label)}
                </span>
              </div>
            );
          })}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="overflow-hidden rounded-lg border border-border bg-card">
            <div className="h-13.5 overflow-hidden border-b border-border/80 bg-muted p-2">
              <div className="flex h-full flex-col gap-1.5 rounded-sm border border-border/80 bg-background px-2 py-1.5">
                <div className="flex gap-1">
                  <span className="h-1 flex-[1.4] rounded-xs bg-space-accent" />
                  <span className="h-1 flex-[0.7] rounded-xs bg-border" />
                </div>
                <div className="flex gap-1">
                  <span className="h-1 flex-1 rounded-xs bg-border" />
                  <span className="h-1 flex-[0.9] rounded-xs bg-border" />
                </div>
              </div>
            </div>
            <div className="flex flex-col gap-0.5 px-2.5 py-1.5">
              <span className="truncate text-2xs font-medium">
                <T>Roadmap tracker</T>
              </span>
              <span className="truncate text-3xs text-muted-foreground">
                <T>Base · 32 records</T>
              </span>
            </div>
          </div>

          <div className="overflow-hidden rounded-lg border border-border bg-card">
            <div className="flex h-13.5 items-stretch gap-1.5 overflow-hidden border-b border-border/80 bg-muted p-2">
              <span className="flex-[1.2] rounded-sm border border-border/80 bg-background p-1">
                <span className="block h-2.5 w-full rounded-xs bg-space-design-accent" />
              </span>
              <span className="flex-[0.8] rounded-sm border border-border/80 bg-background" />
            </div>
            <div className="flex flex-col gap-0.5 px-2.5 py-1.5">
              <span className="truncate text-2xs font-medium">
                <T>Product prototype</T>
              </span>
              <span className="truncate text-3xs text-muted-foreground">
                <T>Design · 3 artboards</T>
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function SpaceAppPreview() {
  const translate = useMessages();
  return (
    <AppListingPreviews>
      <AppPreviewFrame
        icon={<SpaceGlyph />}
        title={<T>Space</T>}
        caption={<T>Create across projects</T>}
        description={
          <T>
            Create Base tables and 8 artifact types in one workspace, filtered by project and type.
          </T>
        }
        tone="bg-[#e7eefc] text-[#1b2c4e] dark:bg-[#1d2842] dark:text-[#eef4ff]"
      >
        <div className="flex flex-col gap-2.5 p-3">
          <div className="grid grid-cols-4 gap-1.5">
            {coverTileTypes.map((typeId) => {
              const meta = SPACE_TYPE_META[typeId];
              return (
                <div
                  key={typeId}
                  className={cn(
                    "flex aspect-[10/7] items-center justify-center rounded-lg",
                    meta.washClass,
                  )}
                >
                  <SpaceTypeIcon type={typeId} className="size-4.5" strokeWidth={1.65} />
                </div>
              );
            })}
          </div>
          <div className="flex flex-col gap-1.5">
            {exampleCreations.map((entry) => {
              const meta = SPACE_TYPE_META[entry.type];
              return (
                <div
                  key={entry.title}
                  className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/30 px-2.5 py-2 text-xs"
                >
                  <span className="truncate font-medium">{translate(entry.title)}</span>
                  <span
                    className={cn(
                      "shrink-0 rounded px-1.5 py-0.5 text-3xs font-semibold",
                      meta.washClass,
                    )}
                  >
                    {translate(meta.label)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </AppPreviewFrame>

      <AppPreviewFrame
        icon={<SpaceGlyph />}
        title={<T>Roadmap tracker</T>}
        caption={<T>Pin favorites for direct access</T>}
        description={
          <T>Pin your frequent Base tables or creations to the sidebar and jump straight in.</T>
        }
        tone="bg-[#203152] text-[#f0f5ff] dark:bg-[#2b3a5c]"
      >
        <div className="flex flex-col gap-1.5 px-3 py-2.5 text-2xs">
          <div className="grid grid-cols-[1.5fr_72px_48px] border-b border-border pb-1 text-muted-foreground">
            <span>
              <T>Item</T>
            </span>
            <span>
              <T>Status</T>
            </span>
            <span className="text-right">
              <T>Version</T>
            </span>
          </div>
          {exampleTableRows.map((row) => (
            <div
              key={row.task}
              className="grid grid-cols-[1.5fr_72px_48px] items-center border-b border-border/60 py-1 last:border-b-0"
            >
              <span className="truncate font-medium">{translate(row.task)}</span>
              <span>
                <span
                  className={cn(
                    "inline-block rounded px-1.5 py-0.5 text-3xs",
                    row.done ? SPACE_TYPE_META.sheets.washClass : SPACE_TYPE_META.base.washClass,
                  )}
                >
                  {translate(row.status)}
                </span>
              </span>
              <span className="text-right text-muted-foreground">{row.version}</span>
            </div>
          ))}
        </div>
      </AppPreviewFrame>
    </AppListingPreviews>
  );
}
