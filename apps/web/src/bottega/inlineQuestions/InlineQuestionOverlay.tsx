/**
 * [INPUT]: Active overlay state from `useInlineQuestions.ts`, portal container (`usePortalContainer`), `ChatMarkdown`, Bottega `Menu` primitives, and main-chat / side-chat callbacks.
 * [OUTPUT]: Anchored inline questions with Markdown replies, source and conversation actions, and a composer that grows to four lines.
 * [POS]: In-place inline-question popover mounted inside the active chat card portal container.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { AssistantCitation } from "@t3tools/contracts/assistantCitations";
import type {
  InlineQuestionEntryId,
  InlineQuestionEntryView,
  InlineQuestionId,
} from "@t3tools/contracts/bottega";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useGT } from "gt-react";
import {
  ArrowUpIcon,
  ArrowUpRightIcon,
  BookOpenIcon,
  CircleAlertIcon,
  CircleStopIcon,
  ClockIcon,
  CornerDownLeftIcon,
  EyeIcon,
  EyeOffIcon,
  InfoIcon,
  LightbulbIcon,
  MessageCircleIcon,
  MoreHorizontalIcon,
  PlusIcon,
  QuoteIcon,
  RefreshCwIcon,
  ReplyIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { ComposerNoticeStrips } from "~/bottega/composer/ComposerNoticeStrips";
import type { ComposerBannerStackItem } from "~/components/chat/ComposerBannerStack";
import { Button } from "~/components/ui/button";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "~/components/ui/menu";
import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import { usePortalContainer } from "~/components/ui/portal-container";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { useOwnerWindow } from "~/lib/ownerWindow";
import { cn } from "~/lib/utils";

import { InlineQuestionConversation, quoteReply } from "./InlineQuestionConversation";
import { highlightInlineQuestionDraft } from "./InlineQuestionHighlights";
import { trackInlineQuestionPlacement } from "./inlineQuestionPlacement";
import type { InlineQuestionDetailCacheEntry } from "./inlineQuestionStore.logic";
import type { ActiveInlineQuestionOverlay, InlineQuestionSubmitError } from "./useInlineQuestions";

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
}: Omit<InlineQuestionOverlayProps, "overlay"> & {
  readonly overlay: ActiveInlineQuestionOverlay;
}) {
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
      if (
        event.key === "Escape" &&
        !event.isComposing &&
        !event.defaultPrevented &&
        !popoverRef.current?.querySelector('[aria-expanded="true"]')
      ) {
        event.preventDefault();
        onClose();
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (popoverRef.current?.contains(target) || overlay.anchorRect.trigger?.contains(target))
        return;
      if (
        target instanceof Element &&
        target.closest(
          '[data-slot="menu-popup"], [data-slot="menu-positioner"], [data-slot="popover-popup"]',
        )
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
  }, [onClose, view, overlay.anchorRect.trigger]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- place the portal relative to the live source before paint
  useLayoutEffect(() => {
    const node = popoverRef.current;
    if (!node) return;
    const clear =
      overlay.mode === "draft" && overlay.anchorRect.range
        ? highlightInlineQuestionDraft(overlay.anchorRect.range)
        : undefined;
    const stop = trackInlineQuestionPlacement(
      node,
      overlay.anchorRect,
      overlay.mode,
      portalContainer,
      view,
    );
    return () => {
      stop();
      clear?.();
    };
  }, [overlay.anchorRect, overlay.mode, portalContainer, view]);

  const excerptText =
    overlay.mode === "draft"
      ? overlay.citation.text
      : (detail?.question.anchorText ?? overlay.fallbackCitation?.text ?? "");
  const entries = overlay.mode === "question" ? (detail?.entries ?? []) : [];
  const fallbackCitation = overlay.mode === "draft" ? overlay.citation : overlay.fallbackCitation;
  const isResolved =
    overlay.mode === "question" && detail?.question.resolvedAt !== null && detail !== null;

  const latestCompletedAnswer =
    entries.findLast((entry) => entry.status === "completed" && entry.assistantText.trim())
      ?.assistantText ?? "";
  const first = overlay.mode === "draft";
  const latest = entries.at(-1);
  const [reply, setReply] = useState<InlineQuestionEntryView | null>(null);
  const [dismissed, setDismissed] = useState<
    InlineQuestionEntryView | InlineQuestionSubmitError | null
  >(null);
  const [retrying, setRetrying] = useState<InlineQuestionEntryId | null>(null);
  const shortcuts =
    first && !draftText
      ? [
          { icon: BookOpenIcon, label: gt`Explain this sentence` },
          { icon: LightbulbIcon, label: gt`Give an example` },
          { icon: RefreshCwIcon, label: gt`Rephrase this` },
        ]
      : [];
  const prompt = first ? gt`What would you like to know?` : gt`Follow up…`;
  const prefix = reply ? quoteReply(reply.assistantText) : "";
  const tooLong = prefix.length + draftText.trim().length > 16_000;
  const cite =
    fallbackCitation && onFallbackCite ? (
      <Button
        type="button"
        size="xs"
        variant="ghost"
        onClick={() => {
          onFallbackCite(fallbackCitation);
          onClose();
        }}
      >{gt`Cite in main chat`}</Button>
    ) : null;

  const entryNotice = (entry: InlineQuestionEntryView): ComposerBannerStackItem | null => {
    if (entry.status !== "failed" && entry.status !== "cancelled") return null;
    const interrupted = entry.errorCode === "interrupted" || entry.errorCode === "server_restarted";
    const stopped = entry.status === "cancelled" && !interrupted;
    const error = [entry.errorCode, entry.errorMessage].join(" ");
    const timeout = !stopped && /timed?[_ -]?out/i.test(error);
    const missing =
      entry.errorCode === "snapshot_unavailable" ||
      entry.errorCode === "snapshot_unrecoverable" ||
      entry.snapshotInvalidatedAt !== null;
    const busy = retrying === entry.id;
    return {
      id: entry.id,
      variant: stopped ? "default" : timeout ? "warning" : "error",
      icon: stopped ? <CircleStopIcon /> : timeout ? <ClockIcon /> : <CircleAlertIcon />,
      title: stopped
        ? gt`Reply stopped`
        : timeout
          ? gt`Reply timed out`
          : interrupted
            ? gt`Reply interrupted`
            : gt`Reply failed`,
      actions: (
        <>
          {entry.errorMessage ? (
            <Popover>
              <PopoverTrigger
                render={
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost-muted"
                    aria-label={gt`Show details`}
                  />
                }
              >
                <InfoIcon className="size-3.5" aria-hidden="true" />
              </PopoverTrigger>
              <PopoverPopup
                side="top"
                align="end"
                width="sm"
                padding="compact"
                className="max-h-48 whitespace-pre-wrap wrap-anywhere"
              >
                {entry.errorMessage}
              </PopoverPopup>
            </Popover>
          ) : null}
          {missing ? (
            cite
          ) : (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              disabled={busy}
              onClick={() => {
                setRetrying(entry.id);
                void onRetryEntry(entry.id).finally(() => setRetrying(null));
              }}
            >
              {busy ? gt`Retrying…` : gt`Retry`}
            </Button>
          )}
        </>
      ),
      onDismiss: () => setDismissed(entry),
    };
  };
  const issue = submitError !== dismissed ? submitError : null;
  const composerNotice: ComposerBannerStackItem | null =
    tooLong || issue
      ? {
          id: "submit",
          variant: issue?.canFallbackToCite ? "warning" : "error",
          icon: <CircleAlertIcon />,
          title: tooLong ? gt`Shorten your question or remove the quote.` : issue?.message,
          actions: issue?.canFallbackToCite ? cite : null,
          ...(tooLong ? {} : { onDismiss: () => setDismissed(issue) }),
        }
      : latest && latest !== dismissed
        ? entryNotice(latest)
        : null;

  const reveal = (entry: InlineQuestionEntryView) => {
    popoverRef.current
      ?.querySelector(`[data-inline-answer="${CSS.escape(entry.id)}"]`)
      ?.scrollIntoView({ block: "center" });
  };

  const handleSubmit = async (text = draftText) => {
    const trimmed = text.trim();
    if (!trimmed || submitting || tooLong) return;
    setDraftText(text);
    const ok = await onSubmit(prefix + trimmed);
    if (ok) {
      setDraftText("");
      setReply(null);
      const log = popoverRef.current?.querySelector('[role="log"]');
      if (log) log.scrollTop = log.scrollHeight;
    }
    inputRef.current?.focus({ preventScroll: true });
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      if (!event.repeat) void handleSubmit();
    } else if (event.key === "ArrowDown" && shortcuts.length) {
      event.preventDefault();
      popoverRef.current?.querySelector<HTMLButtonElement>("[data-inline-shortcut]")?.focus();
    }
  };

  return createPortal(
    <div
      ref={popoverRef}
      role="dialog"
      aria-label={gt`Inline question`}
      data-testid="inline-question-overlay"
      className="fixed z-50 flex max-h-(--inline-question-height) flex-col overflow-hidden rounded-xl bg-popover text-popover-foreground shadow-lg ring-1 ring-border/80"
    >
      {!first ? (
        <div className="flex shrink-0 items-center gap-0.5 border-b border-border/60 px-2 py-1.5 text-muted-foreground">
          <SharedTooltipTrigger
            label={excerptText}
            render={
              <button
                type="button"
                className="flex h-7 min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded-md px-1 text-start text-xs enabled:hover:bg-muted enabled:hover:text-foreground disabled:cursor-default"
                disabled={isOrphaned || !onLocateAnchor}
                onClick={() => onLocateAnchor?.(overlay.questionId)}
              />
            }
          >
            <QuoteIcon className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{excerptText}</span>
          </SharedTooltipTrigger>
          {canPromoteToSideChat && onPromoteToSideChat ? (
            <Button
              type="button"
              size="xs"
              variant="ghost-muted"
              disabled={promoting}
              data-testid="inline-question-action-side-chat"
              onClick={() => void onPromoteToSideChat(overlay.questionId)}
            >
              {gt`Move to side chat`}
              <ArrowUpRightIcon className="size-3.5" aria-hidden="true" />
            </Button>
          ) : null}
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
                  variant="ghost-muted"
                  aria-label={gt`More actions`}
                  data-testid="inline-question-more-trigger"
                >
                  <MoreHorizontalIcon className="size-4" aria-hidden="true" />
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
              {fallbackCitation && onAddToMainChat ? <MenuSeparator /> : null}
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
          <Button
            type="button"
            size="icon-xs"
            variant="ghost-muted"
            aria-label={gt`Close`}
            onClick={onClose}
          >
            <XIcon className="size-4" aria-hidden="true" />
          </Button>
        </div>
      ) : null}
      {isOrphaned && !first ? (
        <div
          data-testid="inline-question-orphaned-badge"
          className="flex items-center gap-1.5 px-3 pt-2 text-xs text-muted-foreground"
        >
          <CircleAlertIcon className="size-3.5" aria-hidden="true" />
          {gt`Source moved`}
        </div>
      ) : null}
      {entries.length ? (
        <InlineQuestionConversation
          entries={entries}
          markdownCwd={markdownCwd}
          threadRef={threadRef}
          onCancelEntry={onCancelEntry}
          cite={cite}
          onReveal={reveal}
          onReply={(entry) => {
            setReply(entry);
            inputRef.current?.focus({ preventScroll: true });
          }}
          historyNotice={(entry) => (entry.id === composerNotice?.id ? null : entryNotice(entry))}
        />
      ) : null}

      <div
        className={cn(
          "shrink-0 [--chat-composer-outline:var(--border)] [--chat-composer-radius:var(--radius-xl)]",
          !first &&
            "mx-2.5 mt-1.5 mb-2.5 rounded-xl border border-border shadow-xs focus-within:border-muted-foreground/40 has-[>[data-composer-notice-severity=error]]:border-error/45 has-[>[data-composer-notice-severity=warning]]:border-warning/45",
        )}
      >
        <ComposerNoticeStrips items={composerNotice ? [composerNotice] : []} />
        {reply ? (
          <div className="mx-2 mt-2 flex items-center gap-1 rounded-md bg-message ps-1.5 text-xs text-muted-foreground">
            <button
              type="button"
              className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-start hover:text-foreground"
              onClick={() => reveal(reply)}
            >
              <ReplyIcon className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{reply.assistantText}</span>
            </button>
            <Button
              type="button"
              size="icon-xs"
              variant="ghost-muted"
              aria-label={gt`Cancel reply`}
              onClick={() => {
                setReply(null);
                inputRef.current?.focus();
              }}
            >
              <XIcon className="size-3.5" aria-hidden="true" />
            </Button>
          </div>
        ) : null}
        <div
          className={cn(
            "flex items-end gap-2",
            first ? "py-2.5 ps-3.5 pe-2.5" : "py-1.5 ps-3 pe-1.5",
          )}
        >
          {first ? (
            <MessageCircleIcon
              className="mt-1.5 size-4 shrink-0 self-start text-muted-foreground"
              aria-hidden="true"
            />
          ) : null}
          <textarea
            ref={inputRef}
            rows={1}
            value={draftText}
            onChange={(event) => setDraftText(event.target.value)}
            onKeyDown={handleKeyDown}
            aria-label={first ? gt`Ask about this excerpt…` : prompt}
            placeholder={prompt}
            readOnly={submitting}
            className={cn(
              "field-sizing-content max-h-24 min-h-6 min-w-0 flex-1 resize-none self-center overflow-y-auto overscroll-contain bg-transparent text-sm leading-6 wrap-anywhere text-foreground placeholder:text-muted-foreground focus:outline-none pointer-coarse:text-base",
              // Leave the last line of the answer and its actions visible above the composer.
              !first &&
                (composerNotice || reply) &&
                (composerNotice && reply
                  ? "max-h-[clamp(1.5rem,var(--inline-question-height)_-_13rem,6rem)]"
                  : "max-h-[clamp(3rem,var(--inline-question-height)_-_11rem,6rem)]"),
            )}
          />
          <button
            type="button"
            className={cn(
              "flex shrink-0 cursor-pointer items-center justify-center rounded-full bg-foreground text-background transition-colors enabled:hover:bg-foreground/85 disabled:cursor-default disabled:bg-muted disabled:text-muted-foreground/60",
              first ? "size-7" : "size-8",
            )}
            disabled={submitting || !draftText.trim() || tooLong}
            aria-label={gt`Send`}
            onClick={() => void handleSubmit()}
          >
            <ArrowUpIcon className={first ? "size-4" : "size-4.5"} aria-hidden="true" />
          </button>
        </div>
      </div>
      {shortcuts.length ? (
        <div className="min-h-0 overflow-y-auto overscroll-contain border-t border-border/70 p-1.5">
          {shortcuts.map(({ icon: Icon, label }) => (
            <button
              key={label}
              type="button"
              data-inline-shortcut=""
              disabled={submitting}
              className="group flex h-8.5 w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 text-start text-sm hover:bg-muted focus-visible:bg-muted focus-visible:outline-none pointer-coarse:h-11"
              onClick={() => void handleSubmit(label)}
              onKeyDown={(event) => {
                if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
                event.preventDefault();
                const next =
                  event.key === "ArrowDown"
                    ? event.currentTarget.nextElementSibling
                    : event.currentTarget.previousElementSibling;
                if (next instanceof HTMLElement) next.focus();
                else inputRef.current?.focus();
              }}
            >
              <Icon className="size-4 text-muted-foreground" aria-hidden="true" />
              {label}
              <CornerDownLeftIcon
                className="ms-auto size-3.5 text-muted-foreground opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"
                aria-hidden="true"
              />
            </button>
          ))}
        </div>
      ) : null}
    </div>,
    portalContainer ?? view.document.body,
  );
}
export function InlineQuestionOverlay({ overlay, ...rest }: InlineQuestionOverlayProps) {
  if (overlay === null) return null;
  const overlayKey =
    overlay.mode === "draft"
      ? `draft:${overlay.citation.messageId}:${overlay.citation.start}:${overlay.citation.end}`
      : `question:${overlay.questionId}`;
  return <InlineQuestionOverlayPod key={overlayKey} overlay={overlay} {...rest} />;
}
