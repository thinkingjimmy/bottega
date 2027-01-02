/**
 * [INPUT]: One directory listing, the current selection and file actions.
 * [OUTPUT]: Windowed file rows or icon tiles with spatial keyboard navigation.
 * [POS]: The same scroll surface is used for both columns, list and icon view.
 * [PROTOCOL]: Update this header when making changes.
 */
import { T, useGT } from "gt-react";
import { ChevronDownIcon, ChevronRightIcon } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import type { FileBreadcrumbChild } from "~/components/files/filePath";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { Spinner } from "~/components/ui/spinner";
import { useClientSettings } from "~/hooks/useSettings";
import { formatBytes } from "~/lib/formatBytes";
import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";
import { formatDayAwareTimestamp } from "~/timestampFormat";
import { FileSymbol, type FileSource } from "./FileSymbol";
import type { FileView } from "./useFileNavigation";

export interface FileActions {
  activate: (entry: FileBreadcrumbChild, mode: "select" | "preview" | "kept") => void;
  onContextMenu: (entry: FileBreadcrumbChild, event: MouseEvent<HTMLElement>) => void;
  up: (() => void) | undefined;
}

interface RowsProps extends FileActions {
  source: FileSource;
  directory: string;
  label: string;
  items: readonly FileBreadcrumbChild[];
  selected: string | null;
  revealId?: number;
  view: Exclude<FileView, "tree">;
  parent?: boolean;
  besidePreview?: boolean;
  loaded: boolean;
  loading?: boolean;
}

const dateColumn = "hidden w-36 shrink-0 truncate @min-[408px]/files:block";
const sizeColumn = "hidden w-20 shrink-0 truncate text-right @min-[270px]/files:block";
type SortKey = "label" | "modifiedAtMs" | "byteLength";

function order(items: readonly FileBreadcrumbChild[], key: SortKey, descending: boolean) {
  // The listing already uses the workspace's numeric, folder-first name order.
  if (key === "label" && !descending) return items;
  const names = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
  return items.toSorted((a, b) => {
    if (a.kind !== b.kind) return a.kind === "directory" ? -1 : 1;
    if (a[key] === undefined || b[key] === undefined)
      return Number(b[key] !== undefined) - Number(a[key] !== undefined);
    const comparison = key === "label" ? names.compare(a.label, b.label) : a[key]! - b[key]!;
    return descending ? -comparison : comparison;
  });
}

export function FileRows(props: RowsProps) {
  const gt = useGT();
  const timestamp = useClientSettings((settings) => settings.timestampFormat);
  const grid = props.view === "icons";
  const list = props.view === "list";
  const [sort, setSort] = useState<{ key: SortKey; descending: boolean }>({
    key: "label",
    descending: false,
  });
  const details = list && props.items.some((item) => item.modifiedAtMs !== undefined);
  const entries = list ? order(props.items, sort.key, sort.descending) : props.items;
  const id = useId();
  const scroller = useRef<HTMLDivElement>(null);
  const lastReveal = useRef({ directory: props.directory, id: props.revealId });
  const [size, setSize] = useState({ width: 0, height: 600, rowHeight: 32 });
  const [first, setFirst] = useState(0);
  const [cursor, setCursor] = useState<{ path: string; revealId: number | undefined } | null>(null);
  const selectedIndex = entries.findIndex((item) => item.path === props.selected);
  const cursorIndex =
    cursor && cursor.revealId === props.revealId
      ? entries.findIndex((item) => item.path === cursor.path)
      : -1;
  const active = cursorIndex < 0 ? Math.max(0, selectedIndex) : cursorIndex;
  const columns = grid ? Math.max(1, Math.floor((size.width - 12) / 98)) : 1;
  const rowHeight = grid ? 100 : size.rowHeight;
  const count = Math.ceil(entries.length / columns);
  const start = Math.min(Math.max(0, first - 4), Math.max(0, count - 1));
  const end = Math.min(count, first + Math.ceil(size.height / rowHeight) + 5);
  const visible = entries.slice(start * columns, end * columns);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- The viewport determines the virtual row window and the icon grid's stride.
  useLayoutEffect(() => {
    const node = scroller.current;
    if (!node) return;
    const measure = () => {
      const width = node.clientWidth;
      const height = node.clientHeight;
      // Rows scale with the interface font. The DOM and the scroll window share this height.
      const rowHeight =
        2 * parseFloat(getComputedStyle(node.ownerDocument.documentElement).fontSize);
      setSize((previous) =>
        previous.width === width && previous.height === height && previous.rowHeight === rowHeight
          ? previous
          : { width, height, rowHeight },
      );
    };
    measure();
    return observeResize(node, measure);
  }, []);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Bring the selection back into view after a reveal, folder change or layout switch.
  useLayoutEffect(() => {
    const node = scroller.current;
    if (!node) return;
    if (
      lastReveal.current.directory !== props.directory ||
      lastReveal.current.id !== props.revealId
    ) {
      lastReveal.current = { directory: props.directory, id: props.revealId };
      node.scrollTop = 0;
    }
    const top = Math.floor(active / columns) * rowHeight;
    if (top < node.scrollTop || top + rowHeight + 12 > node.scrollTop + node.clientHeight) {
      node.scrollTop = Math.max(0, top - Math.floor((node.clientHeight - rowHeight) / 2));
    }
    setFirst(Math.floor(node.scrollTop / rowHeight));
  }, [active, columns, props.directory, props.revealId, rowHeight]);

  const heading = (key: SortKey, label: string, className: string) => (
    <button
      type="button"
      className={cn("cursor-pointer rounded hover:text-foreground", className)}
      onClick={() =>
        setSort({ key, descending: sort.key === key ? !sort.descending : key !== "label" })
      }
    >
      {label}
      {sort.key === key && (
        <ChevronDownIcon
          className={cn(
            "ms-1 inline size-3 transition-transform motion-reduce:transition-none",
            !sort.descending && "rotate-180",
          )}
        />
      )}
    </button>
  );

  return (
    <div
      data-file-column={props.directory}
      className={cn(
        "flex min-h-0 min-w-0 flex-col",
        props.parent ? "hidden max-w-64 shrink-0 border-r border-border/60 bg-muted/20" : "flex-1",
        props.parent &&
          (props.besidePreview
            ? "w-[28%] @min-[620px]/files:flex"
            : "w-[44%] @min-[345px]/files:flex"),
      )}
    >
      {list && (
        <div className="flex h-7 shrink-0 items-center gap-2 border-b border-border/50 px-4 text-xs text-muted-foreground">
          {heading("label", gt`Name`, "min-w-0 flex-1 truncate text-left")}
          {details &&
            heading(
              "modifiedAtMs",
              gt({ context: "column header, last modified date" })`Modified`,
              dateColumn + " text-left",
            )}
          {details && heading("byteLength", gt`Size`, sizeColumn)}
        </div>
      )}
      <div
        ref={scroller}
        role="listbox"
        tabIndex={0}
        aria-label={props.label}
        data-workspace-focus-default={props.parent ? undefined : ""}
        aria-activedescendant={
          active >= start * columns && active < end * columns ? id + "-" + active : undefined
        }
        className="group/rows min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain p-1.5 outline-none"
        onScroll={(event) => setFirst(Math.floor(event.currentTarget.scrollTop / rowHeight))}
        onBlur={() => setCursor(null)}
        onKeyDown={(event) => {
          if (event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing)
            return;
          const entry = entries[active];
          const key = event.key;
          if (key === "ArrowLeft" && !grid) props.up?.();
          else if (entry && (key === "Enter" || key === " " || (key === "ArrowRight" && !grid))) {
            props.activate(entry, key === "Enter" ? "kept" : "preview");
          } else {
            const positions: Record<string, number> = {
              Home: 0,
              End: entries.length - 1,
              ArrowUp: active - columns,
              ArrowDown: active + columns,
              ArrowLeft: active - 1,
              ArrowRight: active + 1,
            };
            const next = positions[key];
            if (next === undefined) return;
            const target = entries[Math.max(0, Math.min(next, entries.length - 1))];
            if (target) setCursor({ path: target.path, revealId: props.revealId });
          }
          event.preventDefault();
          event.stopPropagation();
        }}
      >
        {!entries.length && (props.loaded || props.loading) && (
          <div className="flex justify-center py-6 text-xs text-muted-foreground" role="status">
            {props.loaded ? <T>Empty folder</T> : <Spinner size="sm" />}
          </div>
        )}
        <div
          className="grid"
          style={{
            gridAutoRows: rowHeight,
            gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
            paddingTop: start * rowHeight,
            paddingBottom: (count - end) * rowHeight,
          }}
        >
          {visible.map((entry, offset) => {
            const index = start * columns + offset;
            const folder = entry.kind === "directory";
            const selected = props.selected === entry.path;
            return (
              <div
                role="option"
                id={id + "-" + index}
                key={entry.path}
                aria-selected={selected}
                aria-posinset={index + 1}
                aria-setsize={entries.length}
                aria-label={entry.label}
                data-item-path={folder ? entry.path + "/" : entry.path}
                draggable
                onContextMenu={(event) => props.onContextMenu(entry, event)}
                onClick={(event) => {
                  if (
                    event.button !== 0 ||
                    event.ctrlKey ||
                    event.metaKey ||
                    event.altKey ||
                    event.shiftKey
                  )
                    return;
                  setCursor(null);
                  props.activate(entry, event.detail >= 2 ? "kept" : "select");
                }}
                className={cn(
                  "flex min-w-0 cursor-pointer items-center gap-2 rounded-md text-sm select-none",
                  grid
                    ? "mx-0.5 flex-col justify-center rounded-lg px-1 text-center text-xs"
                    : "px-2",
                  selected
                    ? props.parent
                      ? "bg-foreground/8"
                      : "bg-info/15 dark:bg-info/25"
                    : "hover:bg-foreground/6",
                  !selected && list && index % 2 === 1 && "bg-muted/55",
                  entry.ignored && !selected && "text-muted-foreground",
                  active === index &&
                    "group-focus-visible/rows:ring-1 group-focus-visible/rows:ring-ring group-focus-visible/rows:ring-inset",
                )}
              >
                <FileSymbol {...props.source} entry={entry} size={grid ? "tile" : "row"} />
                <SharedTooltipTrigger
                  label={entry.path}
                  render={
                    <span
                      data-file-label
                      dir="auto"
                      className={cn("min-w-0 truncate", grid ? "max-w-full" : "flex-1")}
                    />
                  }
                >
                  {entry.label}
                </SharedTooltipTrigger>
                {folder && !grid && (
                  <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground/70" />
                )}
                {details && (
                  <>
                    <span className={cn(dateColumn, "text-xs text-muted-foreground tabular-nums")}>
                      {entry.modifiedAtMs !== undefined
                        ? formatDayAwareTimestamp(
                            new Date(entry.modifiedAtMs).toISOString(),
                            timestamp,
                          )
                        : "–"}
                    </span>
                    <span className={cn(sizeColumn, "text-xs text-muted-foreground tabular-nums")}>
                      {entry.byteLength !== undefined ? formatBytes(entry.byteLength) : "–"}
                    </span>
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
