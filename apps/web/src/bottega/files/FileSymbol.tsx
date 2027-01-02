/**
 * [INPUT]: A listed entry and the environment authorized to read it.
 * [OUTPUT]: A folder, file type, or lazy workspace image at row, tile or preview size.
 * [POS]: Visual identity shared across the three folder layouts.
 * [PROTOCOL]: Update this header when making changes.
 */
import { projectPanelPath } from "@t3tools/client-runtime/project-entry-path";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { isWorkspaceImagePreviewPath } from "@t3tools/shared/filePreview";
import { useId, useState, type ReactNode } from "react";
import { useAssetUrlState } from "~/assets/assetUrls";
import { PierreEntryIcon } from "~/components/chat/PierreEntryIcon";
import type { FileBreadcrumbChild } from "~/components/files/filePath";
import { observeIntersection } from "~/lib/observeIntersection";
import { cn } from "~/lib/utils";

export interface FileSource {
  cwd: string;
  environmentId: EnvironmentId;
  workspaceMutationId: string | null;
  theme: "light" | "dark";
}

interface SymbolProps extends FileSource {
  entry: FileBreadcrumbChild;
  size: "row" | "tile" | "preview";
}

function Folder() {
  const id = useId();
  return (
    <svg viewBox="0 0 64 52" className="h-[90%] max-w-full drop-shadow-xs" aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="var(--color-sky-200)" />
          <stop offset="1" stopColor="var(--color-blue-400)" />
        </linearGradient>
      </defs>
      <path
        fill="var(--color-blue-500)"
        d="M0 5a5 5 0 0 1 5-5h14c2 0 3 .4 4.5 1.7L28 6h32a4 4 0 0 1 4 4v35H0Z"
      />
      <path fill="var(--color-sky-300)" d="M0 5a5 5 0 0 1 5-5h14c2 0 3 .4 4.5 1.7L28 6H3L0 9Z" />
      <rect x="4" y="9" width="56" height="35" rx="3" fill="var(--color-white)" />
      <rect y="13" width="64" height="39" rx="4" fill={`url(#${id})`} />
    </svg>
  );
}

function DocumentIcon({ entry, theme, size }: SymbolProps) {
  const icon = (
    <PierreEntryIcon
      pathValue={entry.path}
      kind="file"
      theme={theme}
      className={size === "row" ? "size-4" : "size-5"}
    />
  );
  if (size === "row") return icon;
  return (
    <span className="relative flex aspect-[4/5] h-14 flex-col gap-1 rounded-sm border border-foreground/20 bg-linear-to-b from-background to-muted p-1.5 pt-5 shadow-xs">
      <span className="absolute -top-px -right-px size-3 rounded-bl-sm bg-foreground/20" />
      <span className="h-0.5 rounded bg-foreground/20" />
      <span className="h-0.5 rounded bg-foreground/20" />
      <span className="h-0.5 w-2/3 rounded bg-foreground/20" />
      <span className="absolute bottom-1 -left-1 rounded-sm bg-background shadow-xs">{icon}</span>
    </span>
  );
}

function Thumbnail({
  entry,
  cwd,
  environmentId,
  size,
  fallback,
}: SymbolProps & { fallback: ReactNode }) {
  const [visible, setVisible] = useState(false);
  const [loaded, setLoaded] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const state = useAssetUrlState(
    environmentId,
    visible ? { _tag: "draft-workspace-file", cwd, path: projectPanelPath(entry.path) } : null,
    entry.modifiedAtMs?.toString(),
  );
  const url = state._tag === "Success" ? state.url : null;
  return (
    <span
      className="relative flex size-full items-center justify-center"
      ref={
        visible
          ? undefined
          : (node) => {
              if (!node) return;
              return observeIntersection(node, (record) => {
                if (record.isIntersecting) setVisible(true);
              });
            }
      }
    >
      {!url || loaded !== url ? fallback : null}
      {url && failed !== url && (
        <img
          alt=""
          draggable={false}
          decoding="async"
          loading="lazy"
          className={cn(
            "absolute max-h-full max-w-full rounded-xs object-contain",
            size === "row"
              ? "size-full object-cover"
              : "rounded-sm bg-background shadow-sm ring-1 ring-border/60",
            size === "preview" && "rounded-md",
            loaded !== url && "opacity-0",
          )}
          src={url}
          onLoad={() => setLoaded(url)}
          onError={() => setFailed(url)}
        />
      )}
    </span>
  );
}

export function FileSymbol(props: SymbolProps) {
  const { entry, size } = props;
  const fallback = <DocumentIcon {...props} />;
  // Inline thumbnails use the original asset. Leave heavy files for an explicit preview.
  const image =
    isWorkspaceImagePreviewPath(entry.path) &&
    (size === "preview" || (entry.byteLength !== undefined && entry.byteLength <= 4 * 1024 * 1024));
  return (
    <span
      aria-hidden
      data-file-symbol={size === "preview" ? undefined : entry.path}
      className={cn("flex shrink-0 items-center justify-center", {
        "size-[18px]": size === "row",
        "h-14 w-[72px]": size === "tile",
        "aspect-[3/2] w-full": size === "preview",
      })}
    >
      {entry.kind === "directory" ? (
        <Folder />
      ) : image ? (
        <Thumbnail {...props} fallback={fallback} />
      ) : (
        fallback
      )}
    </span>
  );
}
