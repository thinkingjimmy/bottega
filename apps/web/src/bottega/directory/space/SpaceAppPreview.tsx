/**
 * [INPUT]: Space creation icons, App listing frames, and localized example data.
 * [OUTPUT]: Previews of the Space workspace and a pinned Base table.
 * [POS]: Preview section of the Space app listing.
 * [PROTOCOL]: Update this header when making changes.
 */

import { msg, T, useMessages } from "gt-react";
import { cn } from "~/lib/utils";
import {
  SPACE_TYPE_META,
  SpaceGlyph,
  SpaceTypeIcon,
  type SpaceCreationTypeId,
} from "../../space/spaceTypes";
import { AppListingPreviews, AppPreviewFrame } from "../AppListing";

const previewTypes: readonly SpaceCreationTypeId[] = ["base", "docs", "slides", "design"];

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
            {previewTypes.map((typeId) => {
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
