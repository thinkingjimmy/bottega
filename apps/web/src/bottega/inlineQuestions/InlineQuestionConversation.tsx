/**
 * [INPUT]: Inline question history, shared message image sizing, actions and entry controls.
 * [OUTPUT]: A scrollable conversation with copy, reply, cancel and return-to-latest actions.
 * [POS]: The history inside an open inline question.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { InlineQuestionEntryId, InlineQuestionEntryView } from "@t3tools/contracts/bottega";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useGT } from "gt-react";
import { ArrowDownIcon, ReplyIcon, SquareIcon } from "lucide-react";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";

import { MessageImageSizing } from "~/bottega/markdown/MessageImageSizing";
import ChatMarkdown from "~/components/ChatMarkdown";
import type { ComposerBannerStackItem } from "~/components/chat/ComposerBannerStack";
import { MessageCopyButton } from "~/components/chat/MessageCopyButton";
import { Button } from "~/components/ui/button";
import { useClientSettings } from "~/hooks/useSettings";
import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";
import { formatShortTimestamp } from "~/timestampFormat";

// The same plain Markdown travels with the question when it moves to a side chat.
export function quoteReply(text: string) {
  return "> " + text.replaceAll("\n", "\n> ") + "\n\n";
}

function MessageActions({
  text,
  time,
  user,
  onReply,
}: {
  readonly text: string;
  readonly time: string | null;
  readonly user?: boolean;
  readonly onReply?: (() => void) | undefined;
}) {
  const gt = useGT();
  const format = useClientSettings((settings) => settings.timestampFormat);
  return (
    <div
      className={cn(
        "mt-0.5 flex items-center text-muted-foreground transition-opacity pointer-fine:opacity-0 group-hover/message:opacity-100 group-focus-within/message:opacity-100",
        user ? "flex-row-reverse" : "-ms-1.5",
      )}
    >
      <MessageCopyButton text={text} size="icon-xs" variant="ghost" />
      {onReply ? (
        <Button
          type="button"
          size="icon-xs"
          variant="ghost-muted"
          aria-label={gt`Reply to this response`}
          onClick={onReply}
        >
          <ReplyIcon className="size-3.5" aria-hidden="true" />
        </Button>
      ) : null}
      {time ? (
        <time className="mx-1 text-2xs tabular-nums" dateTime={time}>
          {formatShortTimestamp(time, format)}
        </time>
      ) : null}
    </div>
  );
}

export function InlineQuestionConversation({
  entries,
  markdownCwd,
  threadRef,
  onCancelEntry,
  onReply,
  onReveal,
  cite,
  historyNotice,
}: {
  readonly entries: readonly InlineQuestionEntryView[];
  readonly markdownCwd: string | undefined;
  readonly threadRef: ScopedThreadRef | undefined;
  readonly onCancelEntry: (id: InlineQuestionEntryId) => Promise<void>;
  readonly onReply: (entry: InlineQuestionEntryView) => void;
  readonly onReveal: (entry: InlineQuestionEntryView) => void;
  readonly cite: ReactNode;
  readonly historyNotice: (entry: InlineQuestionEntryView) => ComposerBannerStackItem | null;
}) {
  const gt = useGT();
  const log = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [following, setFollowing] = useState(true);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- follow the changing scroll height of streamed Markdown and the composer
  useLayoutEffect(() => {
    const viewport = log.current;
    if (!viewport || !content.current || !following) return;
    const scrollToEnd = () => {
      viewport.scrollTop = viewport.scrollHeight;
    };
    scrollToEnd();
    return observeResize([viewport, content.current], scrollToEnd);
  }, [following]);

  return (
    <div className="relative flex min-h-0 flex-col">
      <div
        ref={log}
        role="log"
        className="min-h-0 overflow-y-auto overscroll-contain scroll-py-4 text-sm wrap-anywhere"
        onScroll={(event) => {
          const el = event.currentTarget;
          setFollowing(el.scrollHeight - el.scrollTop - el.clientHeight < 24);
        }}
      >
        <div ref={content} className="flex flex-col gap-3 px-3.5 pt-3 pb-1">
          {entries.map((entry, index) => {
            const active =
              entry.status === "queued" ||
              entry.status === "running" ||
              entry.status === "streaming";
            const notice = historyNotice(entry);
            const quoted =
              entry.userText.startsWith("> ") &&
              entries
                .slice(0, index)
                .findLast(
                  (prior) =>
                    prior.status === "completed" &&
                    entry.userText.startsWith(quoteReply(prior.assistantText)),
                );
            return (
              <div key={entry.id} className="flex flex-col gap-1">
                <div className="group/message flex flex-col items-end">
                  <div
                    dir="auto"
                    className="max-w-[85%] rounded-2xl bg-message px-3 py-2 leading-relaxed whitespace-pre-wrap text-message-foreground"
                  >
                    {quoted ? (
                      <button
                        type="button"
                        className="mb-1.5 flex w-full min-w-0 cursor-pointer items-center gap-1.5 border-s-2 border-muted-foreground/40 ps-2 text-start text-xs text-muted-foreground hover:text-foreground"
                        onClick={() => onReveal(quoted)}
                      >
                        <ReplyIcon className="size-3 shrink-0" aria-hidden="true" />
                        <span className="truncate">{quoted.assistantText}</span>
                      </button>
                    ) : null}
                    {quoted
                      ? entry.userText.slice(quoteReply(quoted.assistantText).length)
                      : entry.userText}
                  </div>
                  <MessageActions text={entry.userText} time={entry.createdAt} user />
                </div>
                <div
                  data-inline-answer={entry.id}
                  className="group/message min-w-0 text-foreground"
                >
                  {entry.assistantText ? (
                    <MessageImageSizing>
                      <ChatMarkdown
                        text={entry.assistantText}
                        cwd={markdownCwd}
                        threadRef={threadRef}
                        isStreaming={entry.status === "streaming"}
                        streamingId={entry.id}
                      />
                    </MessageImageSizing>
                  ) : null}
                  {active ? (
                    <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span>
                        {entry.status === "queued"
                          ? gt`Queued…`
                          : !entry.assistantText
                            ? gt`Thinking…`
                            : null}
                      </span>
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost-muted"
                        onClick={() => void onCancelEntry(entry.id)}
                      >
                        <SquareIcon className="size-3" aria-hidden="true" />
                        {gt`Cancel`}
                      </Button>
                    </div>
                  ) : entry.assistantText ? (
                    <MessageActions
                      text={entry.assistantText}
                      time={entry.completedAt}
                      onReply={entry.status === "completed" ? () => onReply(entry) : undefined}
                    />
                  ) : null}
                  {entry.omittedContextNotice ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/60 px-2.5 py-1.5 text-2xs text-muted-foreground">
                      <span className="min-w-0 flex-1">{entry.omittedContextNotice}</span>
                      {cite}
                    </div>
                  ) : null}
                  {notice ? (
                    <div className="flex items-center gap-1 text-xs text-muted-foreground">
                      <span>{notice.title}</span>
                      {notice.actions}
                    </div>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      {!following ? (
        <Button
          type="button"
          className="absolute bottom-2 left-1/2 -translate-x-1/2"
          size="icon-sm-pill"
          variant="outline"
          aria-label={gt`Jump to latest`}
          onClick={() => setFollowing(true)}
        >
          <ArrowDownIcon className="size-4" aria-hidden="true" />
        </Button>
      ) : null}
    </div>
  );
}
