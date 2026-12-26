/**
 * [INPUT]: Logical Space projects, device labels, machine kinds, and navigation callbacks.
 * [OUTPUT]: Project shelf, bounded empty-project picker and detail device switcher.
 * [POS]: Project navigation for the desktop and web Space page.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { SpaceProject, SpaceProjects } from "./spaceProjectCatalog";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { EnvironmentMachineKind } from "@t3tools/contracts/environment";
import { part, plural, T, useGT } from "gt-react";
import { ChevronDownIcon } from "lucide-react";
import { EnvironmentMachineIcon } from "~/components/EnvironmentMachineIcon";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "~/components/ui/menu";
import { cn } from "~/lib/utils";
import { SpaceFolderIcon, SpaceProjectIcon } from "./SpaceProjectIcon";

// Extend the hit area into the gutter so the icon and text start at the preview edge.
const tileClass =
  "group/tile -ms-1 flex min-w-0 cursor-pointer flex-col items-start rounded-2xl px-1 py-3 text-start transition-colors outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset @min-[480px]:py-4 @min-[522px]:-ms-3 @min-[522px]:px-3 @min-[860px]:py-4.5";
const iconClass =
  "motion-safe:transition-transform motion-safe:duration-150 motion-safe:group-hover/tile:-translate-y-0.5 motion-safe:group-active/tile:scale-95";
const titleClass =
  "mt-2.5 line-clamp-2 max-w-full text-xs leading-snug font-medium text-balance wrap-anywhere text-foreground @min-[480px]:text-sm";
const countClass =
  "mt-0.5 flex items-center gap-1 text-xs leading-4 text-muted-foreground tabular-nums";

function ProjectCount({
  project,
  device,
}: {
  readonly project: SpaceProject;
  readonly device?: EnvironmentId;
}) {
  const gt = useGT();
  const count = device
    ? (project.devices.find((entry) => entry.environmentId === device)?.itemCount ?? 0)
    : project.itemCount;
  if (!device && count === 0 && project.folderCount > 0) {
    return gt`${plural(
      { count: project.folderCount },
      {
        one: part`${{ count: project.folderCount }} folder`,
        other: part`${{ count: project.folderCount }} folders`,
      },
    )}`;
  }
  return gt`${plural(
    { count },
    {
      one: part`${{ count }} item`,
      other: part`${{ count }} items`,
    },
  )}`;
}

function ProjectIcon({
  entry,
  small = false,
}: {
  readonly entry: SpaceProject;
  readonly small?: boolean;
}) {
  return (
    <SpaceProjectIcon
      project={entry.project}
      projectId={entry.projectId}
      environmentId={entry.environmentId}
      fallbackTitle={entry.title}
      size={small ? "sm" : "tile"}
      className={small ? "size-6" : iconClass}
    />
  );
}

export function SpaceProjectShelf({
  projects,
  onOpen,
}: {
  readonly projects: SpaceProjects;
  readonly onOpen: (project: SpaceProject) => void;
}) {
  const gt = useGT();
  const count = projects.empty.length;
  return (
    <section aria-labelledby="space-projects-heading" className="@container flex flex-col gap-2.5">
      <div className="flex items-center gap-2">
        <h2 id="space-projects-heading" className="text-xs font-medium text-muted-foreground">
          <T>Projects</T>
        </h2>
        <span className="text-xs text-muted-foreground/80 tabular-nums">
          {projects.projectCount}
        </span>
      </div>
      {/* Each two-track repeat occupies one preview column, including the inner gap. */}
      <div className="grid grid-cols-3 gap-x-1 gap-y-1.5 [--tile-min:calc((var(--preview-min)-var(--preview-gap))/2)] @max-[270px]:grid-cols-2 @min-[522px]:grid-cols-[repeat(auto-fill,minmax(var(--tile-min),1fr)_minmax(var(--tile-min),1fr))] @min-[522px]:gap-x-(--preview-gap)">
        {projects.populated.map((entry) => (
          <button
            key={entry.key}
            type="button"
            data-space-project-card={entry.projectId ?? "personal"}
            onClick={() => onOpen(entry)}
            className={tileClass}
          >
            <ProjectIcon entry={entry} />
            <span className={titleClass}>{entry.title ?? gt`Uncategorized`}</span>
            <span className={countClass}>
              <ProjectCount project={entry} />
            </span>
          </button>
        ))}
        {count > 0 ? (
          <Menu>
            <MenuTrigger render={<button type="button" className={tileClass} />}>
              <SpaceFolderIcon
                kind="empty"
                className={cn(
                  "size-[42px] @min-[480px]:size-12 @min-[860px]:size-[50px]",
                  iconClass,
                )}
              />
              <span className={titleClass}>
                <T>Empty projects</T>
              </span>
              <span className={countClass}>
                {gt`${plural(
                  { count },
                  {
                    one: part`${{ count }} project`,
                    other: part`${{ count }} projects`,
                  },
                )}`}
                <ChevronDownIcon
                  aria-hidden
                  className="size-3 transition-transform group-aria-expanded/tile:rotate-180"
                />
              </span>
            </MenuTrigger>
            <MenuPopup
              align="start"
              surface="solid"
              sideOffset={2}
              className="w-58 min-w-0 [&>div]:max-h-[min(212px,var(--available-height))] [&>div]:overscroll-contain"
            >
              {projects.empty.map((entry) => (
                <MenuItem key={entry.key} onClick={() => onOpen(entry)} className="min-h-10">
                  <ProjectIcon entry={entry} small />
                  <span className="truncate">{entry.title}</span>
                </MenuItem>
              ))}
            </MenuPopup>
          </Menu>
        ) : null}
      </div>
    </section>
  );
}

export function SpaceProjectHeader({
  project,
  device,
  labels,
  fullLabels,
  machines,
  onDeviceChange,
}: {
  readonly project: SpaceProject;
  readonly device: EnvironmentId | null;
  readonly labels: ReadonlyMap<EnvironmentId, string>;
  readonly fullLabels: ReadonlyMap<EnvironmentId, string>;
  readonly machines: ReadonlyMap<EnvironmentId, EnvironmentMachineKind>;
  readonly onDeviceChange: (environmentId: EnvironmentId | null) => void;
}) {
  const gt = useGT();
  const title = project.title ?? gt`Uncategorized`;
  const count = project.devices.length;
  return (
    <section data-space-project-hero="" className="flex flex-col gap-3 border-b border-border">
      <div className={cn("flex items-center gap-3.5", count < 2 && "pb-4")}>
        <SpaceProjectIcon
          project={project.project}
          projectId={project.projectId}
          environmentId={project.environmentId}
          fallbackTitle={title}
          size="lg"
        />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-xl font-semibold tracking-tight text-foreground">{title}</h1>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {project.projectId === null ? (
              <T>Creations made here or in chats without a project.</T>
            ) : device ? (
              <>
                {fullLabels.get(device)} · <ProjectCount project={project} device={device} />
              </>
            ) : (
              <>
                <ProjectCount project={project} />
                {count > 1 ? (
                  <>
                    {" "}
                    ·{" "}
                    {gt`${plural(
                      { count },
                      {
                        one: part`${{ count }} device`,
                        other: part`${{ count }} devices`,
                      },
                    )}`}
                  </>
                ) : null}
              </>
            )}
          </p>
        </div>
      </div>
      {count > 1 ? (
        <div
          role="group"
          aria-label={gt`View by device`}
          className="-mb-px flex gap-4 overflow-x-auto sm:gap-5"
        >
          {[{ environmentId: null, itemCount: project.itemCount }, ...project.devices].map(
            ({ environmentId, itemCount }) => {
              const label = environmentId ? (labels.get(environmentId) ?? environmentId) : gt`All`;
              const machine = environmentId ? (machines.get(environmentId) ?? "server") : null;
              return (
                <button
                  type="button"
                  key={environmentId ?? "all"}
                  aria-pressed={environmentId === device}
                  className="flex min-h-10 shrink-0 cursor-pointer items-center gap-1.5 border-b-2 border-transparent text-xs sm:text-sm whitespace-nowrap text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset aria-pressed:border-foreground aria-pressed:font-medium aria-pressed:text-foreground"
                  onClick={() => onDeviceChange(environmentId)}
                >
                  {machine ? (
                    <EnvironmentMachineIcon
                      aria-hidden
                      kind={machine}
                      className="size-3.5 shrink-0"
                    />
                  ) : null}
                  {label}
                  <span className="text-xs font-normal text-muted-foreground tabular-nums">
                    {itemCount}
                  </span>
                </button>
              );
            },
          )}
        </div>
      ) : null}
    </section>
  );
}
