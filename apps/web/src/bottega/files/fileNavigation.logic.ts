/**
 * [INPUT]: Workspace-relative paths, explicit folder visits and selection changes.
 * [OUTPUT]: Folder history shared by all file browser layouts.
 * [POS]: Navigation within one Files panel. Opening a file does not add a history step.
 * [PROTOCOL]: Update this header when making changes.
 */
import { fileBreadcrumbParent } from "~/components/files/filePath";

interface Location {
  directory: string;
  selected: string | null;
}

interface History {
  locations: readonly Location[];
  index: number;
}

const HISTORY_LIMIT = 100;

export const initialHistory: History = {
  locations: [{ directory: "", selected: null }],
  index: 0,
};

export function visit(history: History, directory: string, selected?: string | null): History {
  const { locations, index } = history;
  const current = locations[index]!;
  if (current.directory === directory) {
    if (selected === undefined || current.selected === selected) return history;
    return { locations: locations.with(index, { directory, selected }), index };
  }
  // Going up brings the folder we just left back into view.
  const prefix = directory ? directory + "/" : "";
  const child = current.directory.startsWith(prefix)
    ? prefix + current.directory.slice(prefix.length).split("/")[0]
    : null;
  const next = locations.slice(Math.max(0, index + 2 - HISTORY_LIMIT), index + 1);
  next.push({ directory, selected: selected === undefined ? child : selected });
  return { locations: next, index: next.length - 1 };
}

export function selectEntry(history: History, path: string, folder: boolean) {
  return folder
    ? visit(history, path, null)
    : visit(history, fileBreadcrumbParent(path) ?? "", path);
}

/** A refresh can remove the current folder and any number of its ancestors. */
export function reachableDirectory(
  path: string,
  listings: ReadonlyMap<string, readonly { path: string; kind: string }[]>,
) {
  if (!path) return "";
  let parent = "";
  for (const name of path.split("/")) {
    const entries = listings.get(parent);
    if (!entries) return path;
    const child = parent ? parent + "/" + name : name;
    if (!entries.some((entry) => entry.path === child && entry.kind === "directory")) return parent;
    parent = child;
  }
  return parent;
}
