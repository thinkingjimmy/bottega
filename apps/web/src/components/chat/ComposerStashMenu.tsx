/**
 * [INPUT]: Saved prompts, their restore and delete actions, and the active composer.
 * [OUTPUT]: The divided Stash popover and plain-text excerpts for stored prompts.
 * [POS]: ChatComposer mounts this popup and routes Stash keyboard navigation through it.
 * [PROTOCOL]: Update this header when making changes.
 */
import { msg, T, useGT, useMessages, Var, plural, part } from "gt-react";
import { memo, useEffect, useEffectEvent, useRef, useState, type RefObject } from "react";
import { assistantCitationsToPlainText } from "@t3tools/shared/assistantCitations";
import {
  replaceComposerContextReferences,
  toKindScopedComposerContextId,
} from "@t3tools/shared/composerContextReferences";
import { composerFileLinksToPlainText } from "@t3tools/shared/composerInlineTokens";

import { ComposerStashRow } from "~/bottega/composer/ComposerStashRow";
import { m, type MessageResolver } from "~/i18n/messages";
import { type PromptStashEntry } from "../../promptStashStore";

const SNIPPET_MAX_CHARS = 90;
const STASH_BADGE_SELECTOR = '[data-prompt-stash-badge="true"]';
const COMPOSER_TEXTBOX_SELECTOR = 'textarea, [role="textbox"]';
const snippetGraphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

// A stash action can close the menu before the held key stops repeating.
function suppressHeldKey(key: "Backspace" | "Enter", composerForm: HTMLFormElement | null) {
  const heldKey = new AbortController();
  const capture = { capture: true, signal: heldKey.signal };
  const onKey = (event: KeyboardEvent) => {
    if (event.key !== key) return;
    // A fresh press also clears the listener if the browser missed the keyup.
    if (event.type === "keyup" || !event.repeat) {
      heldKey.abort();
      return;
    }
    if (!(event.target instanceof Node && composerForm?.contains(event.target))) return;
    event.preventDefault();
    event.stopPropagation();
  };
  window.addEventListener("keydown", onKey, capture);
  window.addEventListener("keyup", onKey, capture);
  window.addEventListener("blur", () => heldKey.abort(), { signal: heldKey.signal });
}

function missingImageCount(entry: PromptStashEntry): number {
  return entry.droppedImageNames.length + (entry.unreadableImageNames?.length ?? 0);
}

function stashEntrySnippet(entry: PromptStashEntry, resolve: MessageResolver = m): string {
  // bottega: The row already presents its saved images and files below the excerpt.
  const attachmentIds = new Set([
    ...entry.attachments.map((image) => toKindScopedComposerContextId("image", image.id)),
    ...(entry.files?.map((file) => toKindScopedComposerContextId("file", file.id)) ?? []),
  ]);
  const trimmed = assistantCitationsToPlainText(
    composerFileLinksToPlainText(
      replaceComposerContextReferences(entry.prompt, (reference) =>
        attachmentIds.has(reference.contextId) ? " " : reference.label,
      ),
    ),
  )
    .trim()
    .replace(/\s+/g, " ");
  if (trimmed.length > 0) {
    if (trimmed.length <= SNIPPET_MAX_CHARS) return trimmed;
    const end =
      snippetGraphemes.segment(trimmed).containing(SNIPPET_MAX_CHARS)?.index ?? SNIPPET_MAX_CHARS;
    return `${trimmed.slice(0, end).trimEnd()}…`;
  }
  const imageCount =
    entry.attachments.length + missingImageCount(entry) + (entry.pendingImageCount ?? 0);
  const fileCount = entry.files?.length ?? 0;
  const attachmentCount = imageCount + fileCount;
  if (attachmentCount === 0) {
    return resolve(msg("(empty)"));
  }
  if (imageCount > 0 && fileCount > 0) {
    return resolve(
      msg`${plural({ count: attachmentCount }, { one: part`(${{ count: attachmentCount }} attachment)`, other: part`(${{ count: attachmentCount }} attachments)` })}`,
    );
  }
  return fileCount > 0
    ? resolve(
        msg`${plural({ count: attachmentCount }, { one: part`(${{ count: attachmentCount }} file)`, other: part`(${{ count: attachmentCount }} files)` })}`,
      )
    : resolve(
        msg`${plural({ count: attachmentCount }, { one: part`(${{ count: attachmentCount }} image)`, other: part`(${{ count: attachmentCount }} images)` })}`,
      );
}

/** Window capture gives the open menu priority over composer key handlers. */
export const ComposerStashMenu = memo(function ComposerStashMenu(props: {
  id?: string;
  entries: ReadonlyArray<PromptStashEntry>;
  stashShortcutLabel: string | null;
  composerFormRef: RefObject<HTMLFormElement | null>;
  onRestore: (entry: PromptStashEntry) => void;
  onDelete: (entry: PromptStashEntry) => void;
  onClose: () => void;
}) {
  const { id, entries, stashShortcutLabel, composerFormRef, onRestore, onDelete, onClose } = props;
  const gt = useGT();
  const m = useMessages();
  const [highlightedId, setHighlightedId] = useState<string | null>(null);

  const highlightedEntry = entries.find((entry) => entry.id === highlightedId) ?? entries[0];
  const drawerRef = useRef<HTMLDivElement>(null);
  const focusBeforeOpenRef = useRef<HTMLElement | null>(null);

  // bottega: The popover is portaled, so its trigger is scoped to the current composer form.
  const closeOnOutsidePointer = useEffectEvent((event: PointerEvent) => {
    const path = event.composedPath();
    const badge = composerFormRef.current?.querySelector(STASH_BADGE_SELECTOR);
    if (drawerRef.current && path.includes(drawerRef.current)) return;
    if (badge && path.includes(badge)) return;
    onClose();
  });

  const handleKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.isComposing || event.keyCode === 229) return;
    const drawer = drawerRef.current;
    const target = event.target;
    if (!drawer || !(target instanceof Node) || event.isComposing) return;
    const badge = composerFormRef.current?.querySelector<HTMLButtonElement>(STASH_BADGE_SELECTOR);
    const isBadgeTarget = badge?.contains(target);
    const isDrawerTarget = drawer.contains(target);
    if (
      target !== document.body &&
      !isBadgeTarget &&
      !isDrawerTarget &&
      !composerFormRef.current?.querySelector(COMPOSER_TEXTBOX_SELECTOR)?.contains(target)
    ) {
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (isDrawerTarget) badge?.focus({ preventScroll: true });
      onClose();
      const focusBeforeOpen = focusBeforeOpenRef.current;
      if (focusBeforeOpen?.isConnected) focusBeforeOpen.focus({ preventScroll: true });
      return;
    }
    if (isBadgeTarget && event.key === "Tab" && !event.shiftKey) {
      const firstRow = drawer.querySelector<HTMLButtonElement>("[data-stash-restore]");
      if (!firstRow) return;
      event.preventDefault();
      firstRow.focus();
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (entries.length === 0) return;
      if (event.shiftKey || event.altKey || event.metaKey || event.ctrlKey) return;
      event.preventDefault();
      event.stopPropagation();
      const currentIndex = isBadgeTarget
        ? -1
        : entries.findIndex((entry) => entry.id === highlightedEntry?.id);
      const offset = event.key === "ArrowDown" ? 1 : -1;
      const normalizedIndex = currentIndex >= 0 ? currentIndex : offset === 1 ? -1 : 0;
      const nextIndex = (normalizedIndex + offset + entries.length) % entries.length;
      setHighlightedId(entries[nextIndex]?.id ?? null);
      const nextButton =
        drawer.querySelectorAll<HTMLButtonElement>("[data-stash-restore]")[nextIndex];
      nextButton?.scrollIntoView({ block: "nearest" });
      if (isBadgeTarget || isDrawerTarget) {
        nextButton?.focus({ preventScroll: true });
      }
      return;
    }
    if (event.key === "Enter") {
      if (isBadgeTarget) return;
      if (event.shiftKey || event.altKey || event.metaKey || event.ctrlKey) {
        // A focused restore button would otherwise fire its native click.
        if (
          target instanceof Element &&
          drawer.contains(target) &&
          target.closest("[data-stash-restore]")
        ) {
          event.preventDefault();
        }
        return;
      }
      // Enter on a restore button follows the highlight, which can move without focus.
      if (
        isDrawerTarget &&
        target instanceof Element &&
        target.closest("button[aria-label]:not([data-stash-restore])")
      ) {
        return;
      }
      if (!highlightedEntry) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;
      suppressHeldKey("Enter", composerFormRef.current);
      onRestore(highlightedEntry);
      return;
    }
    if (
      event.key === "Backspace" &&
      (event.metaKey || event.ctrlKey) &&
      !event.shiftKey &&
      !event.altKey
    ) {
      if (!highlightedEntry) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;
      suppressHeldKey("Backspace", composerFormRef.current);
      onDelete(highlightedEntry);
    }
  });

  const focusOnOpen = useEffectEvent(() => {
    const drawer = drawerRef.current;
    const active = document.activeElement;
    if (!drawer || !active || active === document.body || drawer.contains(active)) return;
    // StrictMode replays this effect after focus has moved, so keep the first opener.
    if (active instanceof HTMLElement && !focusBeforeOpenRef.current) {
      focusBeforeOpenRef.current = active;
    }
    if (active.closest('[data-prompt-stash-badge="true"], [role="dialog"], [role="alertdialog"]')) {
      return;
    }
    const textbox = composerFormRef.current?.querySelector<HTMLElement>(COMPOSER_TEXTBOX_SELECTOR);
    if (textbox?.contains(active)) return;
    const disabledSelector =
      ':disabled, [aria-disabled="true"], [aria-readonly="true"], [contenteditable="false"]';
    if (textbox && !textbox.matches(disabledSelector)) textbox.focus({ preventScroll: true });
    if (!textbox?.contains(document.activeElement)) drawer.focus({ preventScroll: true });
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- moves initial focus when opened from outside the composer and subscribes capture-phase listeners
  useEffect(() => {
    focusOnOpen();
    const onPointerDown = (event: PointerEvent) => closeOnOutsidePointer(event);
    const onKeyDown = (event: KeyboardEvent) => handleKeyDown(event);
    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, []);

  return (
    <div
      id={id}
      ref={drawerRef}
      tabIndex={-1}
      data-composer-stash-drawer="true"
      className="@container/stash app-scrollbar-thin min-h-0 overflow-y-auto overscroll-contain rounded-xl border border-border bg-popover p-1 text-popover-foreground focus:outline-none [-webkit-app-region:no-drag]"
    >
      <ul
        role="list"
        aria-label={gt`Stashed prompts`}
        className="m-0 flex list-none flex-col gap-0.5 p-0"
      >
        {entries.length === 0 ? (
          <li className="px-2 py-2 text-sm text-muted-foreground">
            <T>Nothing stashed yet.</T>
            {stashShortcutLabel ? (
              <>
                {" "}
                <T>
                  Press <Var>{stashShortcutLabel}</Var> with a prompt in the composer to stash it.
                </T>
              </>
            ) : null}
          </li>
        ) : (
          entries.map((entry) => (
            <ComposerStashRow
              key={entry.id}
              entry={entry}
              snippet={stashEntrySnippet(entry, m)}
              highlighted={highlightedId === entry.id}
              onHighlight={() => setHighlightedId(entry.id)}
              onRestore={() => onRestore(entry)}
              onDelete={() => onDelete(entry)}
            />
          ))
        )}
      </ul>
    </div>
  );
});
