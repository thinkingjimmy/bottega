/**
 * [INPUT]: Current project-relative file path draft, input ID, and optional SDK file search capability.
 * [OUTPUT]: A path input with clear control, inline workspace-boundary feedback, and live project file picker suggestions.
 * [POS]: Shared editor control for Project File columns in TableCell popovers and RowEditor forms.
 * [PROTOCOL]: Update this header when making changes.
 */

import { parseProjectFilePath, splitProjectFilePath } from "@t3tools/contracts/baseRoutes";
import { X } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Input } from "../../components/controls/input";
import { liveSdkUi, type ProjectFileSearchEntry } from "../../data/sdk";
import { useBaseText } from "../i18n/translate";
import { ProjectFileIcon } from "./ProjectFileChip";
import { useProjectFileActions } from "./ProjectFileContext";
import "./project-file.css";

const FILE_SEARCH_LIMIT = 20;

export function ProjectFileInput({
  id,
  value,
  onChange,
}: {
  readonly id: string;
  readonly value: string;
  readonly onChange: (next: string | null) => void;
}) {
  const t = useBaseText();
  const { canSearch: searchable } = useProjectFileActions();
  const [open, setOpen] = useState(false);
  const [searchState, setSearchState] = useState<{
    readonly query: string;
    readonly entries: readonly ProjectFileSearchEntry[];
  } | null>(null);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const requestSeq = useRef(0);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onDocumentClick(event: MouseEvent) {
      const target = event.target;
      if (target instanceof Node && wrapRef.current?.contains(target)) return;
      setOpen(false);
    }
    document.addEventListener("click", onDocumentClick);
    return () => document.removeEventListener("click", onDocumentClick);
  }, [open]);

  const trimmed = value.trim();
  const hasCurrentResults = searchState?.query === trimmed;
  const entries = hasCurrentResults ? searchState.entries : [];
  const loading = searchable && open && !hasCurrentResults;
  const validation = trimmed ? parseProjectFilePath(trimmed) : null;
  const inlineError =
    validation && !validation.ok
      ? validation.reason === "outside_workspace"
        ? t("projectFileOutsideWorkspace")
        : t("projectFileInvalidPath")
      : undefined;

  useEffect(() => {
    if (!searchable || !open) return;
    const searcher = liveSdkUi()?.searchProjectFiles;
    if (!searcher) return;
    const seq = ++requestSeq.current;
    let cancelled = false;
    const query = trimmed;
    const timer = window.setTimeout(() => {
      void searcher({ query, limit: FILE_SEARCH_LIMIT })
        .then((result) => {
          if (cancelled || requestSeq.current !== seq) return;
          setSearchState({ query, entries: result.entries });
          setActiveIndex(query.length > 0 && result.entries.length > 0 ? 0 : null);
        })
        .catch(() => {
          if (cancelled || requestSeq.current !== seq) return;
          setSearchState({ query, entries: [] });
          setActiveIndex(null);
        });
    }, 60);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, searchable, trimmed]);

  function pick(path: string) {
    onChange(path);
    setOpen(false);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (!open || !searchable) return;
    if (event.key === "ArrowDown") {
      if (entries.length === 0) return;
      event.preventDefault();
      setActiveIndex((index) => (index === null ? 0 : (index + 1) % entries.length));
    } else if (event.key === "ArrowUp") {
      if (entries.length === 0) return;
      event.preventDefault();
      setActiveIndex((index) =>
        index === null ? entries.length - 1 : (index - 1 + entries.length) % entries.length,
      );
    } else if (event.key === "Enter" && activeIndex !== null && entries[activeIndex]) {
      const selected = entries[activeIndex];
      if (selected && selected.path !== trimmed) {
        event.preventDefault();
        pick(selected.path);
      }
    } else if (event.key === "Escape") {
      event.stopPropagation();
      setOpen(false);
    } else if (event.key === "Tab") {
      setOpen(false);
    }
  }

  return (
    <div ref={wrapRef} className="project-file-input-wrap">
      <div className="project-file-input-row">
        <Input
          id={id}
          className="project-file-input-field"
          value={value}
          placeholder={t("projectFilePlaceholder")}
          spellCheck={false}
          autoCapitalize="none"
          autoCorrect="off"
          aria-invalid={inlineError ? true : undefined}
          aria-describedby={inlineError ? `${id}-error` : undefined}
          aria-expanded={searchable && open ? true : undefined}
          aria-autocomplete={searchable ? "list" : undefined}
          onFocus={() => {
            if (searchable) setOpen(true);
          }}
          onKeyDown={handleKeyDown}
          onChange={(event) => {
            setActiveIndex(null);
            onChange(event.target.value);
            if (searchable) setOpen(true);
          }}
        />
        {value ? (
          <button
            type="button"
            className="project-file-input-clear"
            aria-label={t("clearFilePath")}
            onPointerDown={(event) => event.preventDefault()}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              setActiveIndex(null);
              onChange(null);
            }}
          >
            <X size={13} aria-hidden />
          </button>
        ) : null}
      </div>

      {inlineError ? (
        <small id={`${id}-error`} className="error">
          {inlineError}
        </small>
      ) : null}

      {searchable && open ? (
        <div
          role="listbox"
          aria-label={t("searchProjectFiles")}
          className="project-file-suggestions"
        >
          {entries.length > 0 ? (
            entries.map((entry, index) => {
              const { name, directory } = splitProjectFilePath(entry.path);
              return (
                <button
                  key={entry.path}
                  type="button"
                  role="option"
                  aria-selected={index === activeIndex}
                  data-active={index === activeIndex ? "true" : undefined}
                  className="project-file-suggestion"
                  onPointerDown={(event) => event.preventDefault()}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => pick(entry.path)}
                >
                  <ProjectFileIcon name={name} size={13} className="project-file-chip-icon" />
                  <span className="project-file-suggestion-text">
                    <span className="project-file-suggestion-name">{name}</span>
                    {directory ? (
                      <span className="project-file-suggestion-dir">{directory}</span>
                    ) : null}
                  </span>
                </button>
              );
            })
          ) : (
            <span className="project-file-suggestions-empty">
              {loading ? t("loadingShort") : t("noMatchingProjectFiles")}
            </span>
          )}
        </div>
      ) : null}
    </div>
  );
}
