/**
 * [INPUT]: The panel's revealed path, directory listings and view preference.
 * [OUTPUT]: One selection and back/forward history for the four file views.
 * [POS]: Bridges controlled editor reveals and local folder navigation.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ProjectEntry } from "@t3tools/contracts/project";
import * as Schema from "effect/Schema";
import { useState } from "react";
import { fileBreadcrumbParent } from "~/components/files/filePath";
import { useLocalStorage, writeLocalStorageValue } from "~/hooks/useLocalStorage";
import { initialHistory, reachableDirectory, selectEntry, visit } from "./fileNavigation.logic";

export const FILE_VIEW_KEY = "bottega.fileBrowser.view";
export const fileViews = ["columns", "list", "icons", "tree"] as const;
const FileView = Schema.Literals(fileViews);
export type FileView = typeof FileView.Type;

export function useFileView() {
  const [view] = useLocalStorage(FILE_VIEW_KEY, "columns", FileView);
  // Keep switching usable for this session even if the browser refuses persistence.
  const choose = (value: FileView) =>
    writeLocalStorageValue(FILE_VIEW_KEY, value, "columns", FileView, { keepRejected: true });
  return [view, choose] as const;
}

export function useFileNavigation(
  path: string | null,
  revealId: number,
  kinds: ReadonlyMap<string, ProjectEntry["kind"]>,
  listings: ReadonlyMap<string, readonly ProjectEntry[]>,
) {
  const [history, setHistory] = useState(initialHistory);
  const [handled, setHandled] = useState<{ path: string | null; id: number } | null>(null);
  const current = history.locations[history.index]!;
  const directory = reachableDirectory(current.directory, listings);
  const kind = path ? kinds.get(path) : undefined;
  // Wait for ancestors to load before deciding if a link points at a folder or a file.
  if ((handled?.path !== path || handled.id !== revealId) && (!path || kind)) {
    setHandled({ path, id: revealId });
    setHistory(selectEntry(history, path ?? "", !path || kind === "directory"));
  } else if (directory !== current.directory) {
    setHistory(visit(history, directory, null));
  }

  const parent = fileBreadcrumbParent(directory);
  const navigate = (target: string) => setHistory(visit(history, target));
  const step = (delta: -1 | 1) => {
    const index = history.index + delta;
    const location = history.locations[index];
    if (!location) return;
    const target = reachableDirectory(location.directory, listings);
    setHistory({
      index,
      locations:
        target === location.directory
          ? history.locations
          : history.locations.with(index, { directory: target, selected: null }),
    });
  };

  return {
    revealId,
    directory,
    parent,
    selected: current.selected && kinds.has(current.selected) ? current.selected : null,
    back: history.index > 0 ? () => step(-1) : undefined,
    forward: history.index < history.locations.length - 1 ? () => step(1) : undefined,
    up: parent === null ? undefined : () => navigate(parent),
    navigate,
    select: (entry: Pick<ProjectEntry, "path" | "kind">) =>
      setHistory((previous) => selectEntry(previous, entry.path, entry.kind === "directory")),
    clear: () => setHistory(visit(history, directory, null)),
  };
}
export type FileNavigation = ReturnType<typeof useFileNavigation>;
