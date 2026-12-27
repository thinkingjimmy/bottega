/**
 * [INPUT]: Localized composer labels, sample stashed prompts, and shared icons.
 * [OUTPUT]: Interactive side-by-side comparison of T3 Code's external shoulder tab and Bottega's inline auto-hiding Stash button.
 * [POS]: Interactive example in the prompt stash section of Design Details.
 * [PROTOCOL]: Update this header when making changes.
 */

"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { SiteCatalog } from "@/lib/i18n";
import { D, Stroke } from "../icons";

type DemoCopy = SiteCatalog["designNotes"]["promptStash"]["demo"];
type ComposerSide = "t3" | "bottega";

interface StashEntry {
  readonly id: string;
  readonly text: string;
  readonly time: string;
}

function initialEntries(copy: DemoCopy): StashEntry[] {
  return copy.samples.map((sample, index) => ({
    id: `sample-${index}`,
    text: sample.text,
    time: sample.time,
  }));
}

function useStashComposerState(copy: DemoCopy, open: boolean, setOpen: (next: boolean) => void) {
  const [draft, setDraft] = useState("");
  const [entries, setEntries] = useState<StashEntry[]>(() => initialEntries(copy));
  const [pulseKey, setPulseKey] = useState(0);
  const nextId = useRef(0);
  const shellRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const closeMenu = useCallback(() => setOpen(false), [setOpen]);

  const openMenu = useCallback(
    (focusList = false) => {
      setOpen(true);
      requestAnimationFrame(() => {
        const shell = shellRef.current;
        if (!shell) return;
        if (focusList) {
          shell.querySelector<HTMLButtonElement>("[data-stash-restore]")?.focus();
          return;
        }
        // Keep keyboard dismissal scoped to this composer when opened from elsewhere.
        if (!shell.contains(document.activeElement)) {
          (triggerRef.current ?? inputRef.current)?.focus();
        }
      });
    },
    [setOpen],
  );

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !shellRef.current?.contains(event.target)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const inShell =
        event.target instanceof Node && Boolean(shellRef.current?.contains(event.target));
      if (!inShell && event.target !== document.body) return;
      event.preventDefault();
      setOpen(false);
      if (inShell) {
        requestAnimationFrame(() => {
          (triggerRef.current ?? inputRef.current)?.focus();
        });
      }
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open, setOpen]);

  const handleShellBlur = useCallback(
    (event: React.FocusEvent<HTMLDivElement>) => {
      if (!open) return;
      const next = event.relatedTarget;
      if (next instanceof Node && !event.currentTarget.contains(next)) {
        setOpen(false);
      }
    },
    [open, setOpen],
  );

  const restoreEntry = useCallback(
    (entry: StashEntry) => {
      setEntries((current) => current.filter((item) => item.id !== entry.id));
      setDraft((current) =>
        current.trim() ? `${current.trimEnd()}\n\n${entry.text}` : entry.text,
      );
      setOpen(false);
      requestAnimationFrame(() => {
        const editor = inputRef.current;
        if (!editor) return;
        editor.focus();
        editor.setSelectionRange(editor.value.length, editor.value.length);
      });
    },
    [setOpen],
  );

  const deleteEntry = useCallback(
    (id: string) => {
      setEntries((current) => {
        const next = current.filter((item) => item.id !== id);
        if (next.length === 0) setOpen(false);
        return next;
      });
    },
    [setOpen],
  );

  const resetDemo = useCallback(() => {
    setEntries(initialEntries(copy));
    setDraft("");
    setOpen(false);
    setPulseKey((count) => count + 1);
  }, [copy, setOpen]);

  const handleDraftChange = useCallback(
    (value: string) => {
      setDraft(value);
      setOpen(false);
    },
    [setOpen],
  );

  const handleSend = useCallback(() => {
    setDraft("");
    setOpen(false);
    inputRef.current?.focus();
  }, [setOpen]);

  const handleShellKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (event.nativeEvent.isComposing) return;
      if (
        (event.metaKey || event.ctrlKey) &&
        !event.altKey &&
        !event.shiftKey &&
        event.key.toLowerCase() === "s"
      ) {
        event.preventDefault();
        // Leading whitespace can be code indentation, so only trailing whitespace is dropped.
        const stashedText = draft.trimEnd();
        if (stashedText.trim().length > 0) {
          nextId.current += 1;
          setEntries((current) => [
            { id: `user-${nextId.current}`, text: stashedText, time: copy.justNow },
            ...current,
          ]);
          setDraft("");
          setOpen(false);
          setPulseKey((count) => count + 1);
          return;
        }
        if (entries.length === 1) {
          restoreEntry(entries[0]);
        } else if (entries.length > 1) {
          if (open) {
            setOpen(false);
            requestAnimationFrame(() => {
              inputRef.current?.focus();
            });
          } else {
            openMenu(true);
          }
        }
      }
    },
    [copy.justNow, draft, entries, open, openMenu, restoreEntry, setOpen],
  );

  return {
    draft,
    entries,
    open,
    pulseKey,
    shellRef,
    inputRef,
    triggerRef,
    openMenu,
    closeMenu,
    handleShellBlur,
    handleShellKeyDown,
    restoreEntry,
    deleteEntry,
    resetDemo,
    handleDraftChange,
    handleSend,
  };
}

export function PromptStashComparison({ copy }: { copy: DemoCopy }) {
  const [openSide, setOpenSide] = useState<ComposerSide | null>(null);
  const setT3Open = useCallback(
    (next: boolean) => setOpenSide((current) => (next ? "t3" : current === "t3" ? null : current)),
    [],
  );
  const setBottegaOpen = useCallback(
    (next: boolean) =>
      setOpenSide((current) => (next ? "bottega" : current === "bottega" ? null : current)),
    [],
  );
  const t3 = useStashComposerState(copy, openSide === "t3", setT3Open);
  const bottega = useStashComposerState(copy, openSide === "bottega", setBottegaOpen);
  const t3MenuId = useId();
  const bottegaMenuId = useId();

  // Bottega hides the inline trigger while typing so the draft keeps full width.
  const showBottegaBadge = bottega.entries.length > 0 && bottega.draft.length === 0;

  return (
    <div className="stash-comparison" data-markdown-ignore="true">
      <figure>
        <figcaption>T3 Code</figcaption>
        <div className="stash-stage">
          <div
            className="stash-shell"
            ref={t3.shellRef}
            onBlur={t3.handleShellBlur}
            onKeyDown={t3.handleShellKeyDown}
          >
            {t3.entries.length === 0 && (
              <div className="stash-reset-row">
                <button type="button" className="stash-reset" onClick={t3.resetDemo}>
                  <Stroke d={D.rotateCcw} size={12} width={1.9} />
                  <span>{copy.reset}</span>
                </button>
              </div>
            )}

            {t3.entries.length > 0 && !t3.open && (
              <div className="stash-t3-dock">
                <button
                  ref={t3.triggerRef}
                  type="button"
                  className="stash-t3-tab"
                  aria-expanded={false}
                  aria-label={copy.openStash.replace("{count}", String(t3.entries.length))}
                  onPointerDown={(event) => event.preventDefault()}
                  onClick={(event) => t3.openMenu(event.detail === 0)}
                >
                  <Stroke d={D.bookmark} size={12} width={1.9} />
                  <span>{copy.stash}</span>
                  <span
                    key={t3.pulseKey}
                    className="stash-t3-count"
                    data-pulse={t3.pulseKey > 0 || undefined}
                  >
                    {t3.entries.length}
                  </span>
                </button>
              </div>
            )}

            {t3.open && t3.entries.length > 0 && (
              <div id={t3MenuId} className="stash-t3-drawer">
                <button
                  type="button"
                  className="stash-t3-drawer-head"
                  aria-expanded={true}
                  aria-label={copy.closeStash}
                  onPointerDown={(event) => event.preventDefault()}
                  onClick={t3.closeMenu}
                >
                  <Stroke d={D.bookmark} size={12} width={1.9} />
                  <span>{copy.stash}</span>
                  <span className="stash-t3-drawer-meta">
                    <span>{t3.entries.length}</span>
                    <Stroke d={D.chevronDown} size={13} width={1.9} />
                  </span>
                </button>
                <ul className="stash-t3-list" aria-label={copy.stashedPrompts}>
                  {t3.entries.map((entry) => (
                    <li key={entry.id} className="stash-t3-row">
                      <button
                        type="button"
                        data-stash-restore=""
                        className="stash-t3-restore"
                        aria-label={copy.restorePrompt.replace("{prompt}", entry.text)}
                        onPointerDown={(event) => event.preventDefault()}
                        onClick={() => t3.restoreEntry(entry)}
                      >
                        <Stroke d={D.fileText} size={12} width={1.9} />
                        <span className="stash-t3-snippet">{entry.text}</span>
                      </button>
                      <span className="stash-t3-time">{entry.time}</span>
                      <button
                        type="button"
                        className="stash-t3-delete"
                        aria-label={copy.deletePrompt}
                        onPointerDown={(event) => event.preventDefault()}
                        onClick={() => t3.deleteEntry(entry.id)}
                      >
                        <Stroke d={D.x} size={12} width={2} />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="stash-card">
              <div className="stash-body">
                <textarea
                  ref={t3.inputRef}
                  rows={2}
                  className="stash-input"
                  value={t3.draft}
                  placeholder={copy.placeholder}
                  aria-label={copy.t3InputLabel}
                  onChange={(event) => t3.handleDraftChange(event.target.value)}
                />
              </div>
              <div className="stash-footer">
                <span className="stash-attach" aria-hidden="true">
                  <Stroke d={D.plus} size={15} width={1.85} />
                </span>
                <button
                  type="button"
                  className="stash-send"
                  disabled={t3.draft.trim().length === 0}
                  aria-label={copy.sendPrompt}
                  onClick={t3.handleSend}
                >
                  <Stroke d={D.arrowUp} size={14} width={2} />
                </button>
              </div>
            </div>
          </div>
        </div>
      </figure>

      <figure>
        <figcaption>Bottega</figcaption>
        <div className="stash-stage">
          <div
            className="stash-shell"
            ref={bottega.shellRef}
            onBlur={bottega.handleShellBlur}
            onKeyDown={bottega.handleShellKeyDown}
          >
            {bottega.entries.length === 0 && (
              <div className="stash-reset-row">
                <button type="button" className="stash-reset" onClick={bottega.resetDemo}>
                  <Stroke d={D.rotateCcw} size={12} width={1.9} />
                  <span>{copy.reset}</span>
                </button>
              </div>
            )}

            {bottega.open && showBottegaBadge && (
              <div id={bottegaMenuId} className="stash-bottega-popover">
                <ul className="stash-bottega-list" aria-label={copy.stashedPrompts}>
                  {bottega.entries.map((entry) => (
                    <li key={entry.id} className="stash-bottega-row">
                      <button
                        type="button"
                        data-stash-restore=""
                        className="stash-bottega-restore"
                        aria-label={copy.restorePrompt.replace("{prompt}", entry.text)}
                        onPointerDown={(event) => event.preventDefault()}
                        onClick={() => bottega.restoreEntry(entry)}
                      >
                        <span className="stash-bottega-snippet">{entry.text}</span>
                      </button>
                      <span className="stash-bottega-time">{entry.time}</span>
                      <button
                        type="button"
                        className="stash-bottega-delete"
                        aria-label={copy.deletePrompt}
                        onPointerDown={(event) => event.preventDefault()}
                        onClick={() => bottega.deleteEntry(entry.id)}
                      >
                        <Stroke d={D.trash} size={13} width={1.8} />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="stash-card">
              <div className="stash-body stash-body-inline">
                <textarea
                  ref={bottega.inputRef}
                  rows={2}
                  className="stash-input"
                  value={bottega.draft}
                  placeholder={copy.placeholder}
                  aria-label={copy.bottegaInputLabel}
                  onChange={(event) => bottega.handleDraftChange(event.target.value)}
                />
                {showBottegaBadge && (
                  <button
                    ref={bottega.triggerRef}
                    type="button"
                    className="stash-bottega-pill"
                    data-open={bottega.open || undefined}
                    aria-expanded={bottega.open}
                    aria-controls={bottega.open ? bottegaMenuId : undefined}
                    aria-label={
                      bottega.open
                        ? copy.closeStash
                        : copy.openStash.replace("{count}", String(bottega.entries.length))
                    }
                    onPointerDown={(event) => event.preventDefault()}
                    onClick={(event) => {
                      if (bottega.open) {
                        bottega.closeMenu();
                      } else {
                        bottega.openMenu(event.detail === 0);
                      }
                    }}
                  >
                    <Stroke d={D.bottegaBookmark} size={14} width={1.7} />
                    <span>{copy.stash}</span>
                    <span
                      key={bottega.pulseKey}
                      className="stash-bottega-count"
                      data-pulse={bottega.pulseKey > 0 || undefined}
                    >
                      {bottega.entries.length}
                    </span>
                    <Stroke d={bottega.open ? D.chevronUp : D.chevronDown} size={12} width={1.9} />
                  </button>
                )}
              </div>
              <div className="stash-footer">
                <span className="stash-attach" aria-hidden="true">
                  <Stroke d={D.plus} size={15} width={1.85} />
                </span>
                <button
                  type="button"
                  className="stash-send"
                  disabled={bottega.draft.trim().length === 0}
                  aria-label={copy.sendPrompt}
                  onClick={bottega.handleSend}
                >
                  <Stroke d={D.arrowUp} size={14} width={2} />
                </button>
              </div>
            </div>
          </div>
        </div>
      </figure>
    </div>
  );
}
