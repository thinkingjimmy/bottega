/**
 * [INPUT]: A stored prompt, its text snippet and prose direction, and the Stash list's selection and actions.
 * [OUTPUT]: A two-line preview with attachments and a timestamp that makes way for Delete.
 * [POS]: ComposerStashMenu renders a row for each saved prompt.
 * [PROTOCOL]: Update this header when making changes.
 */
import { scriptPunctuationAfterAscii } from "@t3tools/shared/markdownLinks";
import { useGT, plural, part } from "gt-react";
import type { ReactNode } from "react";

import { FileIcon, TrashIcon } from "~/bottega/icons";
import { RelativeTime } from "~/components/RelativeTime";
import { Button } from "~/components/ui/button";
import { cn } from "~/lib/utils";
import type { PromptStashEntry } from "~/promptStashStore";
import { markdownProseDirection, type TextDirection } from "~/textDirection";

function renderSnippet(text: string) {
  const parts: ReactNode[] = [];
  const urls = /\b(https?:\/\/)[^\s<>]+/gi;
  let start = 0;
  for (let match = urls.exec(text); match; match = urls.exec(text)) {
    const cut = scriptPunctuationAfterAscii(match[0]);
    const end = cut === -1 ? match[0].length : cut;
    parts.push(
      text.slice(start, match.index),
      <bdi key={match.index} dir="ltr" className="text-muted-foreground">
        {match[0].slice(match[1]!.length, end)}
      </bdi>,
    );
    start = match.index + end;
    // A punctuation mark can separate two URLs without a space.
    urls.lastIndex = start;
  }
  parts.push(text.slice(start));
  return parts;
}

export function ComposerStashRow({
  entry,
  snippet,
  direction,
  highlighted,
  onHighlight,
  onRestore,
  onDelete,
}: {
  entry: PromptStashEntry;
  snippet: string;
  direction?: TextDirection | undefined;
  highlighted: boolean;
  onHighlight: () => void;
  onRestore: () => void;
  onDelete: () => void;
}) {
  const gt = useGT();
  const images = entry.attachments.slice(0, 2);
  const file = entry.files?.[0];
  const overflowCount =
    entry.attachments.length - images.length + (entry.files?.length ?? 0) - Number(Boolean(file));
  const missingImages = entry.droppedImageNames.length + (entry.unreadableImageNames?.length ?? 0);
  const imageStatus = entry.pendingImageCount
    ? gt`${plural({ count: entry.pendingImageCount }, { one: part`saving ${{ count: entry.pendingImageCount }} image…`, other: part`saving ${{ count: entry.pendingImageCount }} images…` })}`
    : missingImages > 0
      ? gt`${plural({ count: missingImages }, { one: part`${{ count: missingImages }} image dropped`, other: part`${{ count: missingImages }} images dropped` })}`
      : undefined;
  const description = [
    ...entry.attachments.map((image) => image.name),
    ...(entry.files?.map((attachment) => attachment.name) ?? []),
  ].join(", ");

  return (
    <li
      data-stash-entry={entry.id}
      data-highlighted={highlighted || undefined}
      className="group/stash-row grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3"
      onMouseMove={onHighlight}
      onFocus={onHighlight}
    >
      <button
        type="button"
        data-stash-restore={entry.id}
        aria-label={gt`Restore stashed prompt: ${{ snippet }}`}
        aria-description={[description, imageStatus].filter(Boolean).join(". ") || undefined}
        className={cn(
          "col-span-full row-start-1 grid min-w-0 cursor-pointer grid-cols-subgrid gap-y-1.5 rounded-lg p-2.5 text-start text-sm leading-5 text-popover-foreground outline-none group-hover/stash-row:bg-accent group-focus-within/stash-row:bg-accent group-data-highlighted/stash-row:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring pointer-coarse:py-3",
          highlighted &&
            "forced-colors:outline-2 forced-colors:outline-solid forced-colors:-outline-offset-2",
        )}
        onPointerDown={(event) => event.preventDefault()}
        onClick={onRestore}
      >
        <span
          dir={direction ?? markdownProseDirection(snippet)}
          className="line-clamp-2 wrap-anywhere"
        >
          {renderSnippet(snippet)}
        </span>
        {images.length > 0 || file || imageStatus ? (
          <span className="col-span-full flex min-w-0 flex-wrap items-center gap-1 pe-8 text-xs text-muted-foreground">
            {images.map((image) => (
              <img
                key={image.id}
                src={image.dataUrl}
                alt={image.name}
                loading="lazy"
                width={52}
                height={29}
                className="h-7.25 w-13 shrink-0 rounded-sm border border-border object-cover object-right"
              />
            ))}
            {file ? (
              <span className="inline-flex h-6 min-w-0 max-w-40 items-center gap-1 rounded-sm border border-border bg-popover px-1.5">
                <FileIcon className="size-3 shrink-0" aria-hidden="true" />
                <span dir="auto" className="truncate">
                  {file.name}
                </span>
              </span>
            ) : null}
            {overflowCount > 0 ? <span className="tabular-nums">+{overflowCount}</span> : null}
            {imageStatus ? (
              <span className={entry.pendingImageCount ? undefined : "text-warning-foreground"}>
                {imageStatus}
              </span>
            ) : null}
          </span>
        ) : null}
      </button>
      <time
        dateTime={entry.createdAt}
        className="pointer-events-none col-start-2 row-start-1 me-2.5 mt-2.5 max-w-24 self-start truncate text-end text-xs leading-5 tabular-nums text-muted-foreground group-hover/stash-row:invisible group-focus-within/stash-row:invisible pointer-coarse:hidden [@media(hover:none)]:hidden"
      >
        <RelativeTime timestamp={entry.createdAt} />
      </time>
      <span className="pointer-events-none col-start-2 row-start-1 me-1.5 flex justify-self-end opacity-0 group-hover/stash-row:pointer-events-auto group-hover/stash-row:opacity-100 group-focus-within/stash-row:pointer-events-auto group-focus-within/stash-row:opacity-100 pointer-coarse:pointer-events-auto pointer-coarse:opacity-100 [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:opacity-100">
        <Button
          variant="ghost-destructive"
          size="icon-sm"
          aria-label={gt`Delete stashed prompt`}
          onPointerDown={(event) => event.preventDefault()}
          onClick={onDelete}
        >
          <TrashIcon className="size-3.5" aria-hidden="true" />
        </Button>
      </span>
    </li>
  );
}
