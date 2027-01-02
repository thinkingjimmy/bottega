/**
 * [INPUT]: Directory listings, tree selection, editor reveals and file-open actions.
 * [OUTPUT]: Shared navigation, folder requests, focus and search behavior across file views.
 * [POS]: Connects the Files panel's tree and folder layouts to one directory cache.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useFileTreeSearch } from "@pierre/trees/react";
import type { ProjectEntry } from "@t3tools/contracts/project";
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { loadFileAncestors } from "~/components/files/loadFileAncestors";
import type { useDirectoryEntries } from "~/components/files/useDirectoryEntries";
import { useStableCallback } from "~/hooks/useStableCallback";
import { requestWorkspaceFocus } from "~/lib/workspaceFocus";
import type { FileTabMode } from "~/rightPanelStore";
import { useFileMotion } from "./useFileMotion";
import { useFileNavigation, useFileView } from "./useFileNavigation";

interface Reveal {
  path: string | null;
  revealId: number;
}

export function useFileBrowser(
  { path, revealId }: Reveal,
  layout: ReturnType<typeof useFileViews>,
  kinds: ReadonlyMap<string, ProjectEntry["kind"]>,
  listing: ReturnType<typeof useDirectoryEntries>,
  onOpen: (path: string, mode: FileTabMode) => void,
) {
  const { fileView, folderView, query } = layout;
  const filtering = Boolean(query.trim());
  const motion = useFileMotion(fileView);
  const navigation = useFileNavigation(path, revealId, kinds, listing.directories);
  const { directory, selected } = navigation;
  const treeSelectionPathRef = useRef<string | null>(null);
  // The tree retains its initial listeners. Always resolve the kind in the latest listing.
  const followTreeSelection = useStableCallback((target: string) => {
    const kind = kinds.get(target);
    if (!kind) return;
    // A filtered selection has no matching reveal in the full tree.
    treeSelectionPathRef.current = filtering ? null : target;
    if (kind === "file") layout.openResult(target);
    navigation.select({ path: target, kind });
  });
  const readFolder = useEffectEvent((directory: string, tree: boolean) => {
    // Changing a search can remove the selected folder from the tree before its parents load.
    if (directory && !kinds.has(directory)) void loadFileAncestors(directory, listing.load);
    if (tree) return;
    const upgrade = listing.needsDetails(directory);
    if (directory || upgrade) void listing.load(directory, upgrade);
    listing.revalidate(directory);
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Connect the active folder to the root after search and request details for folder views.
  useEffect(() => {
    if (!filtering) readFolder(directory, fileView === "tree");
  }, [directory, fileView, filtering]);

  const open = (target: string, mode: FileTabMode = "preview") => {
    const panel = motion.panel.current;
    const owner = panel?.closest<HTMLElement>("[data-workspace-panel-owner]")?.dataset
      .workspacePanelOwner;
    onOpen(target, mode);
    requestWorkspaceFocus(
      { area: owner ? `panel:${owner}` : "panel", selector: "[data-file-content-focus]" },
      panel?.ownerDocument,
    );
  };

  const navigateHistory = (event: KeyboardEvent) => {
    if (!event.altKey || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
    event.preventDefault();
    event.stopPropagation();
    const back = event.key === "ArrowLeft";
    const move = back ? navigation.back : navigation.forward;
    if (!move) return;
    motion.capture(back ? "out" : "in");
    move();
  };
  return {
    motion,
    navigation,
    followTreeSelection,
    treeSelectionPathRef,
    treePath: !folderView && !filtering ? (selected ?? directory) : null,
    folderCount: listing.directories.get(directory)?.length,
    selectedFile: folderView && selected && kinds.get(selected) === "file" ? selected : null,
    open,
    navigateHistory,
    refresh() {
      listing.refresh();
      if (folderView) listing.revalidate(directory);
    },
  };
}

export function useFileViews({ path, revealId }: Reveal) {
  const [fileView, setFileView] = useFileView();
  const [search, setSearch] = useState<(Reveal & { query: string; result?: string }) | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  // Keep a search through refreshes and the editor echo of a clicked result.
  if (search && (search.path !== path || search.revealId !== revealId)) {
    setSearch(search.result === path ? { path, revealId, query: search.query } : null);
  }
  const searching = search !== null;
  const query = search?.query ?? "";
  const focusSearch = () => {
    setSearch((current) => current ?? { path, revealId, query: "" });
    searchInputRef.current?.focus();
    searchInputRef.current?.select();
  };
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- The field must be visible before it accepts focus.
  useLayoutEffect(() => {
    if (searching) searchInputRef.current?.focus();
  }, [searching]);
  return {
    fileView,
    setFileView,
    folderView: fileView === "tree" || query.trim() ? null : fileView,
    searching,
    searchInputRef,
    focusSearch,
    query,
    setQuery: (query: string) =>
      setSearch((current) =>
        current && current.query !== query
          ? { path: current.path, revealId: current.revealId, query }
          : current,
      ),
    closeSearch: () => setSearch(null),
    openResult: (result: string) => setSearch((current) => current && { ...current, result }),
  };
}

export function useTreeFilter(model: Parameters<typeof useFileTreeSearch>[0], searching: boolean) {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Release Pierre's filter when a toolbar action or an external reveal closes search.
  useLayoutEffect(() => {
    if (!searching && model.isSearchOpen()) model.closeSearch();
  }, [model, searching]);
  return useFileTreeSearch(model);
}
