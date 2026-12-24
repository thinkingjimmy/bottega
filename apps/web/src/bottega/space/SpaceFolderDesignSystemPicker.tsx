/**
 * [INPUT]: Active user folder, folder index, Space items, project label, and write permission flag.
 * [OUTPUT]: Optional folder default Design System pill and solid opaque picker menu supporting direct, inherited, and cleared defaults.
 * [POS]: Subfolder hero header control in SpacePage for setting or inheriting a folder's default Design System.
 * [PROTOCOL]: Update this header when making changes.
 */

import { RegistryContext } from "@effect/atom-react";
import type { OpenArtifactId } from "@t3tools/contracts/bottega";
import { T, useGT } from "gt-react";
import { CheckIcon, ChevronDownIcon, PaletteIcon } from "lucide-react";
import { useContext, useState } from "react";
import {
  Menu,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuPopup,
  MenuSeparator,
  MenuTrigger,
} from "~/components/ui/menu";
import { toastManager } from "~/components/ui/toast";
import { cn } from "~/lib/utils";
import { runAppCommand } from "../apps/appRpc";
import type { SpaceItem } from "./spaceFeed.logic";
import { updateSpaceFolder } from "./spaceFolderRpc";
import {
  getCompatibleDesignSystems,
  resolveFolderDefaultDesignSystem,
  type ScopedSpaceFolder,
  type SpaceFolderIndex,
} from "./spaceFolders.logic";

export function SpaceFolderDesignSystemPicker({
  folder,
  folderIndex,
  items,
  projectLabel,
  canMutate,
}: {
  readonly folder: ScopedSpaceFolder;
  readonly folderIndex: SpaceFolderIndex;
  readonly items: ReadonlyArray<SpaceItem>;
  readonly projectLabel: string;
  readonly canMutate: boolean;
}) {
  const gt = useGT();
  const registry = useContext(RegistryContext);
  const [updating, setUpdating] = useState(false);

  const resolved = resolveFolderDefaultDesignSystem(
    folderIndex,
    items,
    folder.environmentId,
    folder.id,
  );
  const parentResolved = folder.parentId
    ? resolveFolderDefaultDesignSystem(folderIndex, items, folder.environmentId, folder.parentId)
    : null;
  const compatibleSystems = getCompatibleDesignSystems(
    items,
    folder.environmentId,
    folder.projectId,
  );

  async function handleSelect(nextDesignSystemId: typeof OpenArtifactId.Type | null) {
    if (!canMutate || updating || folder.defaultDesignSystemId === nextDesignSystemId) return;
    setUpdating(true);
    try {
      await runAppCommand(registry, updateSpaceFolder, {
        environmentId: folder.environmentId,
        input: {
          id: folder.id,
          defaultDesignSystemId: nextDesignSystemId,
        },
      });
    } catch (cause) {
      toastManager.add({
        type: "error",
        title:
          cause instanceof Error && cause.message.trim()
            ? cause.message
            : gt`Could not update the folder design system.`,
      });
    }
    setUpdating(false);
  }

  const pillClassName = cn(
    "inline-flex h-8 max-w-full cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset disabled:cursor-not-allowed disabled:opacity-60",
    resolved?.source === "folder"
      ? "border-warning/32 bg-warning-surface text-warning-foreground hover:bg-warning/16 dark:hover:bg-warning/24"
      : resolved?.source === "inherited"
        ? "border-dashed border-border bg-muted/45 text-foreground hover:bg-muted/75"
        : "border-border bg-background text-muted-foreground hover:bg-muted/60 hover:text-foreground",
  );

  const pillContent =
    resolved === null ? (
      <span className="truncate">
        <T>Set folder design system</T>
      </span>
    ) : resolved.source === "folder" ? (
      <span className="truncate">
        {gt`Default for new designs: ${{ name: resolved.artifact.title }}`}
      </span>
    ) : (
      <span className="truncate">
        {gt`From "${{ parent: resolved.sourceFolder.name }}": ${{ name: resolved.artifact.title }}`}
      </span>
    );

  if (!canMutate) {
    return (
      <span
        data-space-folder-ds-pill=""
        className={cn(pillClassName, "cursor-default hover:bg-inherit")}
      >
        <PaletteIcon aria-hidden className="size-3.5 shrink-0" />
        {pillContent}
      </span>
    );
  }

  return (
    <Menu>
      <MenuTrigger
        disabled={updating}
        render={
          <button
            type="button"
            data-space-folder-ds-pill=""
            className={pillClassName}
            disabled={updating}
          />
        }
      >
        <PaletteIcon aria-hidden className="size-3.5 shrink-0" />
        {pillContent}
        <ChevronDownIcon aria-hidden className="size-3.5 shrink-0 opacity-75" />
      </MenuTrigger>

      <MenuPopup surface="solid" align="end" sideOffset={6} className="w-72">
        <MenuGroup>
          <MenuGroupLabel>
            <T>Optional folder design system</T>
          </MenuGroupLabel>
          {compatibleSystems.length > 0 ? (
            compatibleSystems.map((ds) => {
              const selected = folder.defaultDesignSystemId === ds.artifactId;
              const sourceLabel = ds.projectId === null ? gt`Uncategorized` : projectLabel;
              return (
                <MenuItem key={ds.artifactId} onClick={() => void handleSelect(ds.artifactId)}>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className={cn("truncate leading-tight", selected && "font-medium")}>
                      {ds.title}
                    </span>
                    <span className="truncate text-2xs leading-tight text-muted-foreground">
                      {sourceLabel}
                    </span>
                  </span>
                  {selected ? <CheckIcon aria-hidden className="size-3.5 shrink-0" /> : null}
                </MenuItem>
              );
            })
          ) : (
            <MenuItem disabled>
              <T>No design systems in this project yet</T>
            </MenuItem>
          )}
        </MenuGroup>

        <MenuSeparator />

        <MenuItem onClick={() => void handleSelect(null)}>
          <span className="flex min-w-0 flex-1 flex-col">
            <span
              className={cn(
                "truncate leading-tight",
                folder.defaultDesignSystemId === null && "font-medium",
              )}
            >
              {parentResolved !== null ? <T>Inherit from parent</T> : <T>No folder default</T>}
            </span>
            {parentResolved !== null ? (
              <span className="truncate text-2xs leading-tight text-muted-foreground">
                {parentResolved.artifact.title}
              </span>
            ) : null}
          </span>
          {folder.defaultDesignSystemId === null ? (
            <CheckIcon aria-hidden className="size-3.5 shrink-0" />
          ) : null}
        </MenuItem>
      </MenuPopup>
    </Menu>
  );
}
