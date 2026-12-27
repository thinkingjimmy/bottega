/**
 * [INPUT]: Active overlay state from `useInlineQuestions.ts`, portal container (`usePortalContainer`), `ChatMarkdown`, Bottega `Menu` primitives, and main-chat / side-chat callbacks.
 * [OUTPUT]: Complete PR 3 Scheme B micro-conversation pod (`InlineQuestionOverlay`) with smart above/below flip clamped to the active card container, `ChatMarkdown` answer rendering, `Source moved` orphaned state, grouped `⋯` more menu (Add to main chat, Move to side chat, Hide/Show underline, in-place 2-click Delete), and pure-text follow-up composer.
 * [POS]: In-place inline-question popover mounted inside the active chat card portal container.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { AssistantCitation } from "@t3tools/contracts/assistantCitations";
import type { InlineQuestionEntryId, InlineQuestionId } from "@t3tools/contracts/bottega";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useGT } from "gt-react";
import {
  ArrowUpIcon,
  ArrowUpRightIcon,
  EyeIcon,
  EyeOffIcon,
  MoreHorizontalIcon,
  PlusIcon,
  QuoteIcon,
  RotateCcwIcon,
  SquareIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import ChatMarkdown from "~/components/ChatMarkdown";
import { Button } from "~/components/ui/button";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "~/components/ui/menu";
import { usePortalContainer } from "~/components/ui/portal-container";
import { useOwnerWindow } from "~/lib/ownerWindow";

import type { InlineQuestionDetailCacheEntry } from "./inlineQuestionStore.logic";
import type {
  ActiveInlineQuestionOverlay,
  InlineQuestionAnchorRect,
  InlineQuestionSubmitError,
} from "./useInlineQuestions";

const OVERLAY_WIDTH = 380;
const OVERLAY_MAX_HEIGHT = 460;
const OVERLAY_MIN_HEIGHT = 160;
const OVERLAY_GAP = 8;
const VIEWPORT_MARGIN = 12;

export interface OverlayPlacementBounds {
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
}

export interface ComputedOverlayPlacement {
  readonly left: number;
  readonly top: number;
  readonly maxHeight: number;
  readonly placement: "above" | "below";
}

/**
 * Pure placement math for Scheme B micro-pod: prefers below the selected line, flips above when
 * room below is insufficient so the highlighted excerpt stays uncovered, and clamps strictly
 * inside the active card / viewport bounds.
 */
export function computeInlineQuestionOverlayPlacement(input: {
  readonly anchorRect: InlineQuestionAnchorRect;
  readonly overlayWidth: number;
  readonly overlayHeight: number;
  readonly bounds: OverlayPlacementBounds;
}): ComputedOverlayPlacement {
  const { anchorRect, overlayWidth, overlayHeight, bounds } = input;
  const maxLeft = Math.max(
    bounds.left + VIEWPORT_MARGIN,
    bounds.right - overlayWidth - VIEWPORT_MARGIN,
  );
  const left = Math.max(bounds.left + VIEWPORT_MARGIN, Math.min(anchorRect.left, maxLeft));

  const spaceBelow = bounds.bottom - anchorRect.bottom - VIEWPORT_MARGIN - OVERLAY_GAP;
  const spaceAbove = anchorRect.top - bounds.top - VIEWPORT_MARGIN - OVERLAY_GAP;

  let placement: "above" | "below";
  if (spaceBelow >= overlayHeight) {
    placement = "below";
  } else if (spaceAbove >= overlayHeight) {
    placement = "above";
  } else {
    placement = spaceBelow >= spaceAbove ? "below" : "above";
  }

  const availableSpace = placement === "below" ? spaceBelow : spaceAbove;
  const maxHeight = Math.max(
    OVERLAY_MIN_HEIGHT,
    Math.min(OVERLAY_MAX_HEIGHT, Math.floor(Math.max(0, availableSpace))),
  );
  const effectiveHeight = Math.min(overlayHeight, maxHeight);

  const rawTop =
    placement === "below"
      ? anchorRect.bottom + OVERLAY_GAP
      : anchorRect.top - effectiveHeight - OVERLAY_GAP;

  const minTop = bounds.top + VIEWPORT_MARGIN;
  const maxTop = Math.max(minTop, bounds.bottom - effectiveHeight - VIEWPORT_MARGIN);
  const top = Math.max(minTop, Math.min(rawTop, maxTop));

  return { left, top, maxHeight, placement };
}

interface InlineQuestionOverlayPodProps {
  readonly overlay: ActiveInlineQuestionOverlay;
  readonly detail: InlineQuestionDetailCacheEntry | null;
  readonly isOrphaned: boolean;
  readonly markdownCwd: string | undefined;
  readonly threadRef?: ScopedThreadRef | undefined;
  readonly submitting: boolean;
  readonly promoting: boolean;
  readonly canPromoteToSideChat: boolean;
  readonly submitError: InlineQuestionSubmitError | null;
  readonly onSubmit: (text: string) => Promise<boolean>;
  readonly onCancelEntry: (entryId: InlineQuestionEntryId) => Promise<void>;
  readonly onRetryEntry: (entryId: InlineQuestionEntryId) => Promise<void>;
  readonly onSetResolved: (questionId: InlineQuestionId, resolved: boolean) => Promise<void>;
  readonly onDeleteQuestion: (questionId: InlineQuestionId) => Promise<void>;
  readonly onAddToMainChat?:
    | ((citation: AssistantCitation, latestAnswer: string) => void)
    | undefined;
  readonly onPromoteToSideChat?: ((questionId: InlineQuestionId) => Promise<boolean>) | undefined;
  readonly onLocateAnchor?: ((questionId: InlineQuestionId) => void) | undefined;
  readonly onFallbackCite?: ((citation: AssistantCitation) => void) | undefined;
  readonly onClose: () => void;
}

function InlineQuestionOverlayPod({
  overlay,
  detail,
  isOrphaned,
  markdownCwd,
  threadRef,
  submitting,
  promoting,
  canPromoteToSideChat,
  submitError,
  onSubmit,
  onCancelEntry,
  onRetryEntry,
  onSetResolved,
  onDeleteQuestion,
  onAddToMainChat,
  onPromoteToSideChat,
  onLocateAnchor,
  onFallbackCite,
  onClose,
}: InlineQuestionOverlayPodProps) {
  const gt = useGT();
  const view = useOwnerWindow();
  const portalContainer = usePortalContainer();
  const popoverRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [draftText, setDraftText] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Focus the composer on mount (parent remounts via key when switching anchors).
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- moves browser focus into the newly mounted popover textarea
  useEffect(() => {
    const timer = view.setTimeout(() => {
      inputRef.current?.focus();
    }, 0);
    return () => view.clearTimeout(timer);
  }, [view]);

  // Dismiss on Escape or outside pointer click (ignoring clicks inside portaled `⋯` menus).
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers global Escape and outside-click dismissal while mounted
  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape" && !event.isComposing && !event.defaultPrevented) {
        event.preventDefault();
        onClose();
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (popoverRef.current?.contains(target)) return;
      if (
        target instanceof Element &&
        target.closest('[data-slot="menu-popup"], [data-slot="menu-positioner"]')
      ) {
        return;
      }
      onClose();
    };
    view.document.addEventListener("keydown", onKeyDown);
    view.document.addEventListener("pointerdown", onPointerDown);
    return () => {
      view.document.removeEventListener("keydown", onKeyDown);
      view.document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [onClose, view]);

  // Place below the highlighted line when room allows, flipping above so the selection stays uncovered,
  // and clamp strictly inside the active card container (multi-column safe).
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- measures rendered popover DOM dimensions and updates inline coordinates before paint
  useLayoutEffect(() => {
    const node = popoverRef.current;
    if (!node) return;
    const measuredWidth = node.offsetWidth || OVERLAY_WIDTH;
    const measuredHeight = node.offsetHeight || 220;

    let bounds: OverlayPlacementBounds = {
      top: 0,
      bottom: view.innerHeight,
      left: 0,
      right: view.innerWidth,
    };
    if (portalContainer && portalContainer !== view.document.body) {
      const containerRect = portalContainer.getBoundingClientRect();
      if (containerRect.width > 0 && containerRect.height > 0) {
        bounds = {
          top: Math.max(0, containerRect.top),
          bottom: Math.min(view.innerHeight, containerRect.bottom),
          left: Math.max(0, containerRect.left),
          right: Math.min(view.innerWidth, containerRect.right),
        };
      }
    }

    const placed = computeInlineQuestionOverlayPlacement({
      anchorRect: overlay.anchorRect,
      overlayWidth: measuredWidth,
      overlayHeight: measuredHeight,
      bounds,
    });

    node.style.left = `${placed.left}px`;
    node.style.top = `${placed.top}px`;
    node.style.maxHeight = `${placed.maxHeight}px`;
    node.dataset.placement = placed.placement;
  });

  const excerptText =
    overlay.mode === "draft"
      ? overlay.citation.text
      : (detail?.question.anchorText ?? overlay.fallbackCitation?.text ?? "");
  const entries = overlay.mode === "question" ? (detail?.entries ?? []) : [];
  const fallbackCitation = overlay.mode === "draft" ? overlay.citation : overlay.fallbackCitation;
  const isResolved =
    overlay.mode === "question" && detail?.question.resolvedAt !== null && detail !== null;

  const latestCompletedAnswer =
    [...entries]
      .reverse()
      .find((entry) => entry.status === "completed" && entry.assistantText.trim().length > 0)
      ?.assistantText ?? "";

  const handleSubmit = async () => {
    const trimmed = draftText.trim();
    if (trimmed.length === 0 || submitting) return;
    const ok = await onSubmit(trimmed);
    if (ok) {
      setDraftText("");
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void handleSubmit();
    }
  };

  return createPortal(
    <div
      ref={popoverRef}
      role="dialog"
      aria-label={gt`Inline question`}
      data-testid="inline-question-overlay"
      style={{
        left: `${VIEWPORT_MARGIN}px`,
        top: `${VIEWPORT_MARGIN}px`,
        width: `min(${OVERLAY_WIDTH}px, calc(100vw - ${VIEWPORT_MARGIN * 2}px))`,
        maxHeight: `${OVERLAY_MAX_HEIGHT}px`,
      }}
      className="fixed z-50 flex flex-col overflow-hidden rounded-2xl border border-border/80 bg-popover text-popover-foreground shadow-xl"
    >
      {/* Top quote header: soft blue quote icon + single-line excerpt + ⋯ & ✕ */}
      <div className="flex items-center gap-2 border-b border-border/60 px-3.5 py-2.5">
        <QuoteIcon className="size-3.5 shrink-0 text-info" aria-hidden="true" />
        {overlay.mode === "question" && onLocateAnchor ? (
          <button
            type="button"
            className="min-w-0 flex-1 cursor-pointer truncate text-start text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none"
            onClick={() => onLocateAnchor(overlay.questionId)}
          >
            {excerptText}
          </button>
        ) : (
          <p className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{excerptText}</p>
        )}

        {overlay.mode === "question" && isOrphaned ? (
          <span
            data-testid="inline-question-orphaned-badge"
            className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-2xs text-muted-foreground"
          >
            {gt`Source moved`}
          </span>
        ) : null}

        {overlay.mode === "question" ? (
          <Menu
            onOpenChange={(open) => {
              if (!open) setConfirmDelete(false);
            }}
          >
            <MenuTrigger
              render={
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  aria-label={gt`More actions`}
                  data-testid="inline-question-more-trigger"
                >
                  <MoreHorizontalIcon className="size-3.5" aria-hidden="true" />
                </Button>
              }
            />
            <MenuPopup align="end" side="bottom" sideOffset={6} width="content">
              {fallbackCitation && onAddToMainChat ? (
                <MenuItem
                  data-testid="inline-question-action-add-main"
                  onClick={() => {
                    onAddToMainChat(fallbackCitation, latestCompletedAnswer);
                    onClose();
                  }}
                >
                  <PlusIcon className="size-3.5" aria-hidden="true" />
                  <span>{gt`Add to main chat`}</span>
                </MenuItem>
              ) : null}
              {canPromoteToSideChat && onPromoteToSideChat ? (
                <MenuItem
                  data-testid="inline-question-action-side-chat"
                  disabled={promoting}
                  onClick={() => {
                    void onPromoteToSideChat(overlay.questionId);
                  }}
                >
                  <ArrowUpRightIcon className="size-3.5" aria-hidden="true" />
                  <span>{gt`Move to side chat`}</span>
                </MenuItem>
              ) : null}

              {(fallbackCitation && onAddToMainChat) ||
              (canPromoteToSideChat && onPromoteToSideChat) ? (
                <MenuSeparator />
              ) : null}

              <MenuItem
                data-testid="inline-question-action-toggle-underline"
                onClick={() => {
                  void onSetResolved(overlay.questionId, !isResolved);
                }}
              >
                {isResolved ? (
                  <>
                    <EyeIcon className="size-3.5" aria-hidden="true" />
                    <span>{gt`Show underline`}</span>
                  </>
                ) : (
                  <>
                    <EyeOffIcon className="size-3.5" aria-hidden="true" />
                    <span>{gt`Hide underline`}</span>
                  </>
                )}
              </MenuItem>

              <MenuItem
                data-testid="inline-question-action-delete"
                closeOnClick={confirmDelete}
                variant={confirmDelete ? "destructive" : "default"}
                onClick={() => {
                  if (!confirmDelete) {
                    setConfirmDelete(true);
                    return;
                  }
                  setConfirmDelete(false);
                  void onDeleteQuestion(overlay.questionId);
                }}
              >
                <Trash2Icon className="size-3.5" aria-hidden="true" />
                <span>{confirmDelete ? gt`Confirm delete` : gt`Delete`}</span>
              </MenuItem>
            </MenuPopup>
          </Menu>
        ) : null}

        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          aria-label={gt`Close`}
          onClick={onClose}
        >
          <XIcon className="size-3.5" aria-hidden="true" />
        </Button>
      </div>

      {/* Micro-conversation body */}
      {entries.length > 0 ? (
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3.5 py-3 text-sm">
          {entries.map((entry) => {
            const isActive =
              entry.status === "queued" ||
              entry.status === "running" ||
              entry.status === "streaming";
            const isRetryable = entry.status === "failed" || entry.status === "cancelled";
            const snapshotMissing =
              entry.errorCode === "snapshot_unavailable" ||
              entry.errorCode === "snapshot_unrecoverable";

            return (
              <div key={entry.id} className="flex flex-col gap-2">
                {/* User follow-up bubble */}
                <div className="flex justify-end">
                  <div className="max-w-[85%] rounded-2xl bg-muted px-3 py-1.5 text-sm leading-relaxed text-foreground">
                    {entry.userText}
                  </div>
                </div>

                {/* Assistant response */}
                <div className="flex flex-col gap-1.5 text-sm leading-relaxed text-foreground">
                  {entry.assistantText.length > 0 ? (
                    <div className="min-w-0 break-words">
                      <ChatMarkdown
                        text={entry.assistantText}
                        cwd={markdownCwd}
                        threadRef={threadRef}
                        isStreaming={entry.status === "streaming"}
                        streamingId={entry.id}
                      />
                    </div>
                  ) : isActive ? (
                    <span className="text-xs text-muted-foreground">
                      {entry.status === "queued" ? gt`Queued…` : gt`Thinking…`}
                    </span>
                  ) : null}

                  {entry.omittedContextNotice ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/60 px-2.5 py-1.5 text-2xs text-muted-foreground">
                      <span className="min-w-0 flex-1">{entry.omittedContextNotice}</span>
                      {fallbackCitation && onFallbackCite ? (
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          onClick={() => {
                            onFallbackCite(fallbackCitation);
                            onClose();
                          }}
                        >
                          {gt`Cite in main chat`}
                        </Button>
                      ) : null}
                    </div>
                  ) : null}

                  {entry.errorMessage && entry.status === "failed" ? (
                    <p className="text-xs text-destructive">{entry.errorMessage}</p>
                  ) : null}

                  {isActive ? (
                    <div className="flex items-center gap-1.5 pt-0.5">
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        onClick={() => void onCancelEntry(entry.id)}
                      >
                        <SquareIcon className="size-3" aria-hidden="true" />
                        {gt`Cancel`}
                      </Button>
                    </div>
                  ) : isRetryable ? (
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      {!snapshotMissing ? (
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          onClick={() => void onRetryEntry(entry.id)}
                        >
                          <RotateCcwIcon className="size-3" aria-hidden="true" />
                          {gt`Retry`}
                        </Button>
                      ) : null}
                      {snapshotMissing && fallbackCitation && onFallbackCite ? (
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          onClick={() => {
                            onFallbackCite(fallbackCitation);
                            onClose();
                          }}
                        >
                          {gt`Cite in main chat`}
                        </Button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      ) : null}

      {/* Submission error banner */}
      {submitError ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 bg-destructive/5 px-3.5 py-2 text-xs text-destructive">
          <span className="min-w-0 flex-1">{submitError.message}</span>
          {submitError.canFallbackToCite && fallbackCitation && onFallbackCite ? (
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={() => {
                onFallbackCite(fallbackCitation);
                onClose();
              }}
            >
              {gt`Cite in main chat`}
            </Button>
          ) : null}
        </div>
      ) : null}

      {/* Bottom pure-text capsule composer */}
      <div className="border-t border-border/60 p-2.5">
        <div className="flex items-end gap-1.5 rounded-2xl border border-border/80 bg-background/80 py-1.5 ps-3 pe-1.5 focus-within:ring-1 focus-within:ring-inset focus-within:ring-ring">
          <textarea
            ref={inputRef}
            rows={1}
            value={draftText}
            onChange={(event) => setDraftText(event.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={overlay.mode === "draft" ? gt`Ask about this excerpt…` : gt`Follow up…`}
            disabled={submitting}
            className="max-h-24 min-h-6 flex-1 resize-none bg-transparent text-sm leading-6 text-foreground placeholder:text-muted-foreground focus:outline-none"
          />
          <Button
            type="button"
            size="icon-xs"
            variant="default"
            disabled={submitting || draftText.trim().length === 0}
            aria-label={gt`Send`}
            onClick={() => void handleSubmit()}
          >
            <ArrowUpIcon className="size-3.5" aria-hidden="true" />
          </Button>
        </div>
      </div>
    </div>,
    portalContainer ?? view.document.body,
  );
}

export interface InlineQuestionOverlayProps {
  readonly overlay: ActiveInlineQuestionOverlay | null;
  readonly detail: InlineQuestionDetailCacheEntry | null;
  readonly isOrphaned?: boolean | undefined;
  readonly markdownCwd?: string | undefined;
  readonly threadRef?: ScopedThreadRef | undefined;
  readonly submitting: boolean;
  readonly promoting?: boolean | undefined;
  readonly canPromoteToSideChat?: boolean | undefined;
  readonly submitError: InlineQuestionSubmitError | null;
  readonly onSubmit: (text: string) => Promise<boolean>;
  readonly onCancelEntry: (entryId: InlineQuestionEntryId) => Promise<void>;
  readonly onRetryEntry: (entryId: InlineQuestionEntryId) => Promise<void>;
  readonly onSetResolved: (questionId: InlineQuestionId, resolved: boolean) => Promise<void>;
  readonly onDeleteQuestion: (questionId: InlineQuestionId) => Promise<void>;
  readonly onAddToMainChat?:
    | ((citation: AssistantCitation, latestAnswer: string) => void)
    | undefined;
  readonly onPromoteToSideChat?: ((questionId: InlineQuestionId) => Promise<boolean>) | undefined;
  readonly onLocateAnchor?: ((questionId: InlineQuestionId) => void) | undefined;
  readonly onFallbackCite?: ((citation: AssistantCitation) => void) | undefined;
  readonly onClose: () => void;
}

export function InlineQuestionOverlay({ overlay, ...rest }: InlineQuestionOverlayProps) {
  if (overlay === null) return null;
  const overlayKey =
    overlay.mode === "draft"
      ? `draft:${overlay.citation.messageId}:${overlay.citation.start}:${overlay.citation.end}`
      : `question:${overlay.questionId}`;
  return (
    <InlineQuestionOverlayPod
      key={overlayKey}
      overlay={overlay}
      detail={rest.detail}
      isOrphaned={rest.isOrphaned ?? false}
      markdownCwd={rest.markdownCwd}
      threadRef={rest.threadRef}
      submitting={rest.submitting}
      promoting={rest.promoting ?? false}
      canPromoteToSideChat={rest.canPromoteToSideChat ?? false}
      submitError={rest.submitError}
      onSubmit={rest.onSubmit}
      onCancelEntry={rest.onCancelEntry}
      onRetryEntry={rest.onRetryEntry}
      onSetResolved={rest.onSetResolved}
      onDeleteQuestion={rest.onDeleteQuestion}
      onAddToMainChat={rest.onAddToMainChat}
      onPromoteToSideChat={rest.onPromoteToSideChat}
      onLocateAnchor={rest.onLocateAnchor}
      onFallbackCite={rest.onFallbackCite}
      onClose={rest.onClose}
    />
  );
}
