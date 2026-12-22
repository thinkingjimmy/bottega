/**
 * [INPUT]: A SQL cell value holding a project-relative file path and display options.
 * [OUTPUT]: A file-type icon chip showing the filename with full-path tooltip, capability-gated click-to-open, and non-clickable degradation.
 * [POS]: Shared display component for Project File cells across Table, List, Gallery, Kanban, and RowDetails.
 * [PROTOCOL]: Update this header when making changes.
 */

import { parseProjectFilePath, splitProjectFilePath } from "@t3tools/contracts/baseRoutes";
import { File, FileCode2, FileImage, FileJson, FileSpreadsheet, FileText } from "lucide-react";
import type { ReactNode } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "../../components/overlays/tooltip";
import { projectFilePathValue, type SqlValue } from "../../core/model/base-values";
import { useBaseText } from "../i18n/translate";
import { useProjectFileActions } from "./ProjectFileContext";
import "./project-file.css";

const CODE_EXTENSIONS = new Set([
  "c",
  "cc",
  "cpp",
  "cs",
  "css",
  "go",
  "h",
  "hpp",
  "html",
  "java",
  "js",
  "jsx",
  "kt",
  "lua",
  "mjs",
  "cjs",
  "php",
  "py",
  "rb",
  "rs",
  "scss",
  "sh",
  "sql",
  "svelte",
  "swift",
  "ts",
  "tsx",
  "vue",
  "xml",
  "zsh",
]);
const DATA_EXTENSIONS = new Set(["json", "jsonc", "toml", "yaml", "yml"]);
const TEXT_EXTENSIONS = new Set(["md", "mdx", "markdown", "txt", "rst", "pdf", "rtf"]);
const TABLE_EXTENSIONS = new Set(["csv", "tsv"]);
const IMAGE_EXTENSIONS = new Set([
  "avif",
  "bmp",
  "gif",
  "ico",
  "jpeg",
  "jpg",
  "png",
  "svg",
  "webp",
]);

export function ProjectFileIcon({
  name,
  size,
  className,
}: {
  readonly name: string;
  readonly size: number;
  readonly className?: string;
}) {
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
  if (CODE_EXTENSIONS.has(ext)) {
    return <FileCode2 size={size} className={className} aria-hidden />;
  }
  if (DATA_EXTENSIONS.has(ext)) {
    return <FileJson size={size} className={className} aria-hidden />;
  }
  if (TABLE_EXTENSIONS.has(ext)) {
    return <FileSpreadsheet size={size} className={className} aria-hidden />;
  }
  if (IMAGE_EXTENSIONS.has(ext)) {
    return <FileImage size={size} className={className} aria-hidden />;
  }
  if (TEXT_EXTENSIONS.has(ext)) {
    return <FileText size={size} className={className} aria-hidden />;
  }
  return <File size={size} className={className} aria-hidden />;
}

export function ProjectFileChip({
  value,
  emptyFallback = null,
  compact = false,
  showDirectory = false,
  interactive = true,
}: {
  readonly value: SqlValue | undefined;
  readonly emptyFallback?: ReactNode;
  readonly compact?: boolean;
  readonly showDirectory?: boolean;
  readonly interactive?: boolean;
}) {
  const t = useBaseText();
  const actions = useProjectFileActions();
  const raw = projectFilePathValue(value);
  if (!raw) return <>{emptyFallback}</>;

  const parsed = parseProjectFilePath(raw);
  const displayPath = parsed.ok ? parsed.path : raw;
  const { name } = splitProjectFilePath(displayPath);
  const clickable = interactive && actions.canOpen;
  const opening = actions.openingPath === displayPath;
  const chipLabel = name || displayPath;
  const iconSize = compact ? 12 : 13;

  const chipElement = clickable ? (
    <button
      type="button"
      className="project-file-chip"
      data-project-file-chip=""
      data-file-path={displayPath}
      data-compact={compact ? "true" : undefined}
      data-invalid={!parsed.ok ? "true" : undefined}
      aria-label={t("openProjectFile", { path: displayPath })}
      aria-busy={opening || undefined}
      disabled={opening}
      onPointerDown={(event) => event.stopPropagation()}
      onMouseDown={(event) => event.stopPropagation()}
      onTouchStart={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation();
        void actions.openFile(displayPath);
      }}
    >
      <ProjectFileIcon name={name} size={iconSize} className="project-file-chip-icon" />
      <span className="project-file-chip-name">{chipLabel}</span>
    </button>
  ) : (
    <span
      className="project-file-chip"
      data-project-file-chip=""
      data-file-path={displayPath}
      data-interactive="false"
      data-compact={compact ? "true" : undefined}
      data-invalid={!parsed.ok ? "true" : undefined}
    >
      <ProjectFileIcon name={name} size={iconSize} className="project-file-chip-icon" />
      <span className="project-file-chip-name">{chipLabel}</span>
    </span>
  );

  const chip = (
    <Tooltip>
      <TooltipTrigger asChild>{chipElement}</TooltipTrigger>
      <TooltipContent>{displayPath}</TooltipContent>
    </Tooltip>
  );

  if (!showDirectory) return chip;
  return (
    <span className="project-file-chip-wrap">
      {chip}
      <span className="project-file-chip-path">{displayPath}</span>
    </span>
  );
}
