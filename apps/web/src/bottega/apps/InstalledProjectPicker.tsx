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
import { T, useGT } from "gt-react";
import { ChevronRightIcon, FolderIcon, PlusIcon, SearchIcon } from "lucide-react";
import { useState } from "react";
import { openCommandPalette } from "~/commandPaletteBus";
import { AutocompleteInput } from "~/components/ui/autocomplete";
import { Button } from "~/components/ui/button";
import { Command, CommandItem, CommandList } from "~/components/ui/command";
import { Kbd } from "~/components/ui/kbd";
import { environmentProjects } from "~/state/projects";
import { environmentServerConfigsAtom } from "~/state/server";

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
  const scratch = useAtomValue(
    environmentServerConfigsAtom,
    (configs) => configs.get(environmentId)?.scratchWorkspaceRoot,
  );
  const projects = useAtomValue(environmentProjects.projectsAtom);
  const linked = new Set(bindings.map((binding) => binding.projectId));
  const term = query.trim().toLowerCase();
  const choices = projects.filter(
    (p) =>
      p.environmentId === environmentId &&
      p.archivedAt == null &&
      !linked.has(p.id) &&
      !isScratchProject(p, scratch) &&
      p.title.toLowerCase().includes(term),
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
              {term ? <T>No matching projects.</T> : <T>No projects found</T>}
            </div>
          )}
        </CommandList>
      </Command>
      <div className="flex flex-wrap items-center justify-between gap-2">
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
