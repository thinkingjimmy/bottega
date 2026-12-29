/**
 * [INPUT]: One installation's computer, linked projects and visible project catalog.
 * [OUTPUT]: Keyboard-searchable choices for requesting access to one more project.
 * [POS]: The project selection step of the installed App dialog.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useAtomValue } from "@effect/atom-react";
import { isScratchProject } from "@t3tools/client-runtime/state/projects";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { InstalledProjectSummary } from "@t3tools/contracts/bottega";
import { useLocation } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { ChevronRightIcon, FolderIcon, PlusIcon, SearchIcon } from "lucide-react";
import { useState } from "react";
import { openCommandPalette } from "~/commandPaletteBus";
import { AutocompleteInput } from "~/components/ui/autocomplete";
import { Button } from "~/components/ui/button";
import { Command, CommandItem, CommandList } from "~/components/ui/command";
import { Kbd } from "~/components/ui/kbd";
import { environmentProjects } from "~/state/projects";
import { serverEnvironment } from "~/state/server";
import { isAppWindowPath } from "./routes/appWindowPath";

// The project snapshot can arrive before the computer identifies its scratch workspace.
export function useEligibleProjects(environmentId: EnvironmentId) {
  const config = useAtomValue(serverEnvironment.configValueAtom(environmentId));
  const projects = useAtomValue(environmentProjects.projectsAtom);
  if (!config) return null;
  return projects.filter(
    (project) =>
      project.environmentId === environmentId &&
      project.archivedAt == null &&
      !isScratchProject(project, config.scratchWorkspaceRoot),
  );
}

export function InstalledProjectPicker({
  environmentId,
  bindings,
  busy,
  onSelect,
  onCancel,
  onClose,
}: {
  environmentId: EnvironmentId;
  bindings: InstalledProjectSummary["bindings"];
  busy: boolean;
  onSelect: (project: ProjectId) => void;
  onCancel: () => void;
  onClose: () => void;
}) {
  const gt = useGT();
  const [query, setQuery] = useState("");
  const standalone = useLocation({ select: (location) => isAppWindowPath(location.pathname) });
  const projects = useEligibleProjects(environmentId);
  const linked = new Set(bindings.map((binding) => binding.projectId));
  const term = query.trim().toLowerCase();
  const choices = (projects ?? []).filter(
    (p) => !linked.has(p.id) && p.title.toLowerCase().includes(term),
  );

  const titleCounts = new Map<string, number>();
  for (const { title } of choices) titleCounts.set(title, (titleCounts.get(title) ?? 0) + 1);

  return (
    <div className="flex min-h-0 flex-col gap-3 px-6 pt-1 pb-5">
      <Command mode="none" value={query} onValueChange={setQuery}>
        <AutocompleteInput
          autoFocus
          aria-label={gt`Search projects`}
          placeholder={gt`Search projects`}
          startAddon={<SearchIcon />}
          showClear
          readOnly={busy}
        />
        <CommandList scrollAreaClassName="-mx-2 -my-1 min-h-0 h-49 max-h-[40vh] shrink">
          {choices.length ? (
            choices.map((p) => (
              <CommandItem
                key={p.id}
                value={p.id}
                className="group h-9 cursor-pointer"
                disabled={busy}
                onClick={() => onSelect(p.id)}
              >
                <FolderIcon className="size-4 shrink-0" aria-hidden />
                <span className="min-w-0 flex-1 truncate" dir="auto">
                  {p.title}
                </span>
                {titleCounts.get(p.title) !== 1 ? (
                  <span className="max-w-1/2 truncate text-xs text-muted-foreground" dir="ltr">
                    {p.workspaceRoot}
                  </span>
                ) : null}
                <ChevronRightIcon
                  className="size-3.5 shrink-0 opacity-50 group-data-highlighted:opacity-100"
                  aria-hidden
                />
              </CommandItem>
            ))
          ) : (
            <div role="status" className="px-3 py-8 text-center text-sm text-muted-foreground">
              {!projects ? (
                <T>Loading…</T>
              ) : term ? (
                <T>No matching projects.</T>
              ) : (
                <T>No projects found</T>
              )}
            </div>
          )}
        </CommandList>
      </Command>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {!standalone ? (
          <Button
            size="sm"
            variant="ghost"
            className="-ms-2"
            disabled={busy}
            onClick={() => {
              onClose();
              openCommandPalette({ open: "add-project" });
            }}
          >
            <PlusIcon />
            <T>Add project</T>
          </Button>
        ) : null}
        {bindings.length ? (
          <Button variant="ghost" size="sm" disabled={busy} onClick={onCancel}>
            <T>Cancel</T>
          </Button>
        ) : choices.length ? (
          <span
            className="hidden items-center gap-1 text-xs text-muted-foreground sm:flex"
            aria-hidden
          >
            <Kbd>↑</Kbd>
            <Kbd>↓</Kbd>
            <T>Select</T>
            <Kbd className="ms-1">↵</Kbd>
            <T>Continue</T>
          </span>
        ) : null}
      </div>
    </div>
  );
}
