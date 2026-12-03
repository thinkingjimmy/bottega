/**
 * [INPUT]: lucide-react's plus icon, gt-react and the add-project action from the thread sidebar.
 * [OUTPUT]: Provides SidebarAddProjectPrompt, the "No projects yet" note with its Add project button.
 * [POS]: apps/web/src/bottega/home's project prompt; the thread sidebar shows it while its list is empty and no real project exists.
 * [PROTOCOL]: Update this header when making changes.
 */
import { T } from "gt-react";
import { PlusIcon } from "lucide-react";

import { cn } from "~/lib/utils";

export function SidebarAddProjectPrompt({
  onAddProject,
  className,
}: {
  onAddProject: () => void;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center gap-2 px-2 text-center text-xs text-muted-foreground/60",
        className,
      )}
    >
      <span>
        <T>No projects yet</T>
      </span>
      <button
        type="button"
        onClick={onAddProject}
        className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-sidebar-border px-2.5 py-1 text-2xs font-medium text-sidebar-muted-foreground transition-colors hover:bg-sidebar-row-hover hover:text-sidebar-foreground"
      >
        <PlusIcon className="-mx-0.5 size-3" />
        <T>Add project</T>
      </button>
    </div>
  );
}
