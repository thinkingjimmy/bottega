/**
 * [INPUT]: The explorer's lazy directory listings, selection and existing file actions.
 * [OUTPUT]: Finder-style columns, sortable list and icon grid with a shared preview action.
 * [POS]: Folder layouts of FileBrowserPanel, beside Pierre's tree and search results.
 * [PROTOCOL]: Update this header when making changes.
 */
import { projectPanelPath } from "@t3tools/client-runtime/project-entry-path";
import type { ProjectEntry } from "@t3tools/contracts/project";
import { useGT } from "gt-react";
import { EyeIcon, XIcon } from "lucide-react";
import { fileBreadcrumbChildren, type FileBreadcrumbChild } from "~/components/files/filePath";
import { useProjectFileQuery } from "~/components/files/projectFilesQueryState";
import { Button } from "~/components/ui/button";
import { useClientSettings } from "~/hooks/useSettings";
import { formatBytes } from "~/lib/formatBytes";
import type { FileTabMode } from "~/rightPanelStore";
import { formatDateTimeTimestamp } from "~/timestampFormat";
import { FileRows, type FileActions } from "./FileRows";
import { FileSymbol, type FileSource } from "./FileSymbol";
import type { FileNavigation, FileView } from "./useFileNavigation";
import type { CaptureFileMotion } from "./useFileMotion";

function TextSample({ source, entry }: { source: FileSource; entry: FileBreadcrumbChild }) {
  const { data, error } = useProjectFileQuery(
    source.environmentId,
    source.cwd,
    projectPanelPath(entry.path),
    true,
    undefined,
    { mutationId: source.workspaceMutationId, detail: `${entry.modifiedAtMs}:${entry.byteLength}` },
  );
  if (error) return <FileSymbol {...source} entry={entry} size="preview" />;
  return (
    <pre
      dir="ltr"
      className="aspect-[3/2] overflow-hidden rounded-md border border-border/60 bg-muted/25 p-2 font-mono text-3xs leading-relaxed break-all whitespace-pre-wrap text-muted-foreground"
    >
      {data?.contents.slice(0, 1000)}
    </pre>
  );
}

function FileDetails({
  source,
  entry,
  open,
  close,
}: {
  source: FileSource;
  entry: FileBreadcrumbChild;
  open: () => void;
  close: () => void;
}) {
  const gt = useGT();
  const timestamp = useClientSettings((settings) => settings.timestampFormat);
  const smallText =
    entry.byteLength !== undefined &&
    entry.byteLength < 65536 &&
    /\.(?:[cm]?[tj]sx?|mdx?|txt|json|toml|css|html|py|go|rs|yaml|yml)$/i.test(entry.path);
  return (
    <div
      data-file-column={entry.path}
      className="hidden w-[42%] max-w-80 shrink-0 flex-col gap-3 overflow-auto border-l border-border/60 px-3 py-2 @min-[436px]/files:flex @min-[620px]/files:w-[39%]"
    >
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        {gt`Preview`}
        <Button size="icon-xs" variant="ghost" aria-label={gt`Close preview`} onClick={close}>
          <XIcon />
        </Button>
      </div>
      {smallText ? (
        <TextSample source={source} entry={entry} />
      ) : (
        <FileSymbol {...source} entry={entry} size="preview" />
      )}
      <div>
        <div className="text-sm font-semibold wrap-anywhere" dir="auto">
          {entry.label}
        </div>
        <div className="mt-1 text-xs text-muted-foreground">
          {entry.byteLength !== undefined && <div>{formatBytes(entry.byteLength)}</div>}
          {entry.modifiedAtMs !== undefined && (
            <div>
              {formatDateTimeTimestamp(new Date(entry.modifiedAtMs).toISOString(), timestamp)}
            </div>
          )}
        </div>
      </div>
      <Button variant="secondary" size="sm" onClick={open}>
        <EyeIcon />
        {gt`Open file`}
      </Button>
    </div>
  );
}

export function FolderView(props: {
  source: FileSource;
  projectName: string;
  view: Exclude<FileView, "tree">;
  listings: ReadonlyMap<string, readonly ProjectEntry[]>;
  navigation: FileNavigation;
  capture: CaptureFileMotion;
  previewOpen: boolean;
  loading: boolean;
  panelWidth: () => number;
  onOpen: (path: string, mode: FileTabMode) => void;
  onContextMenu: FileActions["onContextMenu"];
}) {
  const { navigation, view, source, listings, capture } = props;
  const { directory, parent, selected } = navigation;
  const items = fileBreadcrumbChildren(listings.get(directory) ?? [], directory);
  const file = items.find((entry) => entry.path === selected && entry.kind === "file");
  const detail = view === "columns" && !props.previewOpen && file;
  const actions: FileActions = {
    activate(entry, mode) {
      if (entry.kind === "directory") {
        if (entry.path === directory) navigation.clear();
        else {
          capture("in");
          navigation.select(entry);
        }
        return;
      }
      const inspect =
        mode === "select" &&
        view === "columns" &&
        !props.previewOpen &&
        selected !== entry.path &&
        props.panelWidth() >= 436;
      if (inspect) capture("in");
      navigation.select(entry);
      if (!inspect) props.onOpen(entry.path, mode === "kept" ? "kept" : "preview");
    },
    up:
      navigation.up &&
      (() => {
        capture("out");
        navigation.up?.();
      }),
    onContextMenu: props.onContextMenu,
  };
  return (
    <div
      className="flex min-h-0 flex-1 overflow-hidden"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !detail) return;
        event.preventDefault();
        event.stopPropagation();
        capture("out");
        navigation.clear();
      }}
    >
      {view === "columns" && parent !== null && (
        <FileRows
          {...actions}
          parent
          besidePreview={Boolean(detail)}
          view={view}
          source={source}
          label={parent || props.projectName}
          directory={parent}
          selected={directory}
          loaded={listings.has(parent)}
          items={fileBreadcrumbChildren(listings.get(parent) ?? [], parent)}
        />
      )}
      <FileRows
        {...actions}
        view={view}
        source={source}
        directory={directory}
        selected={selected}
        revealId={navigation.revealId}
        items={items}
        label={directory || props.projectName}
        loaded={listings.has(directory)}
        loading={props.loading}
      />
      {detail && (
        <FileDetails
          source={source}
          entry={detail}
          open={() => props.onOpen(detail.path, "preview")}
          close={() => {
            capture("out");
            navigation.clear();
          }}
        />
      )}
    </div>
  );
}
