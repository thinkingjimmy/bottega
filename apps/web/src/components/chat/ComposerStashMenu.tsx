/**
 * [INPUT]: Saved prompts, their restore and delete actions, and the active composer.
 * [OUTPUT]: The Stash popover and plain-text excerpts for two-line previews.
 * [POS]: ChatComposer mounts this popup and routes Stash keyboard navigation through it.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useAtomValue } from "@effect/atom-react";
import { composerModelMentionsToPlainText } from "@t3tools/client-runtime/composer-model-mentions";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { graphemePrefix } from "@t3tools/shared/graphemes";
import { mSource, msg, T, useGT, useMessages, Var, plural, part } from "gt-react";
import { memo, useEffect, useEffectEvent, useRef, useState, type RefObject } from "react";
import { assistantCitationsToPlainText } from "@t3tools/shared/assistantCitations";
import {
  replaceComposerContextReferences,
  toKindScopedComposerContextId,
} from "@t3tools/shared/composerContextReferences";
import { composerFileLinksToPlainText } from "@t3tools/shared/composerInlineTokens";

import { ComposerStashRow } from "~/bottega/composer/ComposerStashRow";
// bottega: Use the shared scroll fades for clipped previews.
import { ScrollArea } from "~/components/ui/scroll-area";
import type { MessageResolver } from "~/i18n/messages";
import { isElementOfAnyWindow, useOwnerWindow } from "~/lib/ownerWindow";
import { markdownProseDirection, type TextDirection } from "~/textDirection";
import { type PromptStashEntry } from "../../promptStashStore";
import { modelMentionKey, modelMentionKeysAtom } from "./ModelMentionChip";

const SNIPPET_MAX_CHARS = 90;
const STASH_BADGE_SELECTOR = '[data-prompt-stash-badge="true"]';
const COMPOSER_TEXTBOX_SELECTOR = 'textarea, [role="textbox"]';
const NO_MODEL_KEYS: ReadonlySet<string> = new Set();

// The drawer portals out of its composer, so DOM ancestry cannot name the form it serves.
const drawerForms = new WeakMap<Element, RefObject<HTMLFormElement | null>>();

/** Whether an open stash drawer closes on Escape pressed at this target. */
export function stashDrawerTakesEscape(drawer: Element, target: Element) {
  return (
    target === target.ownerDocument.body ||
    !!target.closest('[data-prompt-stash-badge="true"]') ||
    drawer.contains(target) ||
    !!drawerForms.get(drawer)?.current?.contains(target)
  );
}

// A stash action can close the menu before the held key stops repeating.
function suppressHeldKey(key: "Backspace" | "Enter", composerForm: HTMLFormElement | null) {
  const view = composerForm?.ownerDocument.defaultView;
  if (!view || !composerForm) return;
  const heldKey = new AbortController();
  const capture = { capture: true, signal: heldKey.signal };
  const onKey = (event: KeyboardEvent) => {
    if (event.key !== key) return;
    // A fresh press also clears the listener if the browser missed the keyup.
    if (event.type === "keyup" || !event.repeat) {
      heldKey.abort();
      return;
    }
    if (!isElementOfAnyWindow(event.target) || !composerForm.contains(event.target)) return;
    event.preventDefault();
    event.stopPropagation();
  };
  view.addEventListener("keydown", onKey, capture);
  view.addEventListener("keyup", onKey, capture);
  view.addEventListener("blur", () => heldKey.abort(), { signal: heldKey.signal });
}

function missingImageCount(entry: PromptStashEntry): number {
  return entry.droppedImageNames.length + (entry.unreadableImageNames?.length ?? 0);
}

// bottega: Read direction before collapsing whitespace so a tilde fence still starts a line.
export function stashEntrySnippet(
  entry: PromptStashEntry,
  resolve: MessageResolver = mSource,
  modelKeys: ReadonlySet<string> = NO_MODEL_KEYS,
): { readonly text: string; readonly direction: TextDirection | undefined } {
  // bottega: The row already presents its saved images and files below the excerpt.
  const attachmentIds = new Set([
    ...entry.attachments.map((image) => toKindScopedComposerContextId("image", image.id)),
    ...(entry.files?.map((file) => toKindScopedComposerContextId("file", file.id)) ?? []),
  ]);
  // Only a model the composer draws as a chip reads as its slug, as in the thread's title.
  const lines = assistantCitationsToPlainText(
    composerModelMentionsToPlainText(
      composerFileLinksToPlainText(
        replaceComposerContextReferences(entry.prompt, (reference) =>
          attachmentIds.has(reference.contextId) ? " " : reference.label,
        ),
      ),
      (_source, { instanceId, model }) =>
        modelKeys.has(modelMentionKey(instanceId, model)) ? model : undefined,
    ),
  )
    .trim()
    .replace(/\s+/g, (space) => (/[\r\n]/.test(space) ? "\n" : " "));
  if (lines.length > 0) {
    const trimmed = lines.replaceAll("\n", " ");
    if (trimmed.length <= SNIPPET_MAX_CHARS) {
      return { text: trimmed, direction: markdownProseDirection(lines, { flatten: true }) };
    }
    const end = graphemePrefix(trimmed, SNIPPET_MAX_CHARS).length;
    return {
      text: `${trimmed.slice(0, end).trimEnd()}…`,
      direction: markdownProseDirection(lines.slice(0, end), { flatten: true }),
    };
  }
  const text = stashAttachmentSummary(entry, resolve);
  return { text, direction: markdownProseDirection(text) };
}

function stashAttachmentSummary(entry: PromptStashEntry, resolve: MessageResolver): string {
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
  environmentId?: EnvironmentId | null;
  entries: ReadonlyArray<PromptStashEntry>;
  stashShortcutLabel: string | null;
  composerFormRef: RefObject<HTMLFormElement | null>;
  onRestore: (entry: PromptStashEntry) => void;
  onDelete: (entry: PromptStashEntry) => void;
  onClose: () => void;
}) {
  const { id, entries, stashShortcutLabel, composerFormRef, onRestore, onDelete, onClose } = props;
  const modelKeys = useAtomValue(modelMentionKeysAtom(props.environmentId ?? ""));
  const view = useOwnerWindow();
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
    if (!drawer || !isElementOfAnyWindow(target)) return;
    const badge = composerFormRef.current?.querySelector<HTMLButtonElement>(STASH_BADGE_SELECTOR);
    const isBadgeTarget = badge?.contains(target);
    const isDrawerTarget = drawer.contains(target);
    // Escape from any composer control (such as Stop voice input) closes the drawer, because
    // dictation leaves Escape to it; other keys stay with the composer's buttons.
    if (event.key === "Escape") {
      if (!stashDrawerTakesEscape(drawer, target)) return;
      event.preventDefault();
      event.stopPropagation();
      if (isDrawerTarget) badge?.focus({ preventScroll: true });
      onClose();
      const focusBeforeOpen = focusBeforeOpenRef.current;
      if (focusBeforeOpen?.isConnected) focusBeforeOpen.focus({ preventScroll: true });
      return;
    }
    if (
      target !== view.document.body &&
      !isBadgeTarget &&
      !isDrawerTarget &&
      !composerFormRef.current?.querySelector(COMPOSER_TEXTBOX_SELECTOR)?.contains(target)
    ) {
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
      if (isBadgeTarget || drawer.contains(view.document.activeElement)) {
        nextButton?.focus({ preventScroll: true });
      }
      return;
    }
    if (event.key === "Enter") {
      if (isBadgeTarget) return;
      if (event.shiftKey || event.altKey || event.metaKey || event.ctrlKey) {
        // A focused restore button would otherwise fire its native click.
        if (drawer.contains(target) && target.closest("[data-stash-restore]")) {
          event.preventDefault();
        }
        return;
      }
      // Enter on a restore button follows the highlight, which can move without focus.
      if (isDrawerTarget && target.closest("button[aria-label]:not([data-stash-restore])")) {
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
    const active = view.document.activeElement as HTMLElement | null;
    if (!drawer || !active || active === view.document.body || drawer.contains(active)) return;
    // StrictMode replays this effect after focus has moved, so keep the first opener.
    if (typeof active.focus === "function" && !focusBeforeOpenRef.current) {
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
    if (!textbox?.contains(view.document.activeElement)) drawer.focus({ preventScroll: true });
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers the drawer's form, moves initial focus when opened from outside the composer and subscribes capture-phase listeners
  useEffect(() => {
    const drawer = drawerRef.current;
    if (drawer) drawerForms.set(drawer, composerFormRef);
    focusOnOpen();
    const onPointerDown = (event: PointerEvent) => closeOnOutsidePointer(event);
    const onKeyDown = (event: KeyboardEvent) => handleKeyDown(event);
    view.document.addEventListener("pointerdown", onPointerDown, true);
    view.addEventListener("keydown", onKeyDown, true);
    return () => {
      view.document.removeEventListener("pointerdown", onPointerDown, true);
      view.removeEventListener("keydown", onKeyDown, true);
    };
  }, [composerFormRef, view]);

  // bottega: Keep the menu frame fixed and update the scrollbar as previews change height.
  return (
    <div
      id={id}
      ref={drawerRef}
      tabIndex={-1}
      data-composer-stash-drawer="true"
      className="dropdown-solid grid min-h-0 grid-cols-1 grid-rows-1 rounded-xl text-popover-foreground shadow-dropdown focus:outline-none dark:shadow-dropdown-dark [-webkit-app-region:no-drag]"
    >
      <ScrollArea scrollFade observeContent focusRing={false}>
        <ul
          role="list"
          aria-label={gt`Stashed prompts`}
          className="m-0 flex list-none flex-col gap-0.5 p-1.5"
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
            entries.map((entry) => {
              const { text: snippet, direction } = stashEntrySnippet(entry, m, modelKeys);
              return (
                <ComposerStashRow
                  key={entry.id}
                  entry={entry}
                  snippet={snippet}
                  direction={direction}
                  highlighted={highlightedId === entry.id}
                  onHighlight={() => setHighlightedId(entry.id)}
                  onRestore={() => onRestore(entry)}
                  onDelete={() => onDelete(entry)}
                />
              );
            })
          )}
        </ul>
      </ScrollArea>
    </div>
  );
});
