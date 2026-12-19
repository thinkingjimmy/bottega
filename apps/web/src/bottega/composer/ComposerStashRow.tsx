/**
 * [INPUT]: A stored prompt, its text snippet and prose direction, and the Stash list's selection and actions.
 * [OUTPUT]: A draft row with attachment previews, restore, and a floating delete action.
 * [POS]: ComposerStashMenu renders a row for each saved prompt.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useGT, plural, part } from "gt-react";
import { FileIcon, TrashIcon } from "~/bottega/icons";

import { cn } from "~/lib/utils";
import type { PromptStashEntry } from "~/promptStashStore";
import { markdownProseDirection, type TextDirection } from "~/textDirection";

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
      className="group/stash-row relative flex min-w-0 before:pointer-events-none before:absolute before:inset-x-2 before:-top-px before:border-t before:border-border first:before:hidden"
      onMouseMove={onHighlight}
      onFocus={onHighlight}
    >
      <button
        type="button"
        data-stash-restore={entry.id}
        aria-label={gt`Restore stashed prompt: ${{ snippet }}`}
        aria-description={[description, imageStatus].filter(Boolean).join(". ") || undefined}
        className={cn(
          "flex min-h-9.5 min-w-0 flex-1 cursor-pointer flex-col justify-center gap-1 rounded-lg px-2 py-1.5 text-start text-sm leading-5 text-popover-foreground outline-none group-hover/stash-row:bg-accent group-focus-within/stash-row:bg-accent group-data-highlighted/stash-row:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [@media(hover:none)_and_(pointer:fine)]:pe-8 pointer-coarse:min-h-11 pointer-coarse:pe-12",
          highlighted &&
            "forced-colors:outline-2 forced-colors:outline-solid forced-colors:-outline-offset-2",
        )}
        onPointerDown={(event) => event.preventDefault()}
        onClick={onRestore}
      >
        <span
          dir={direction ?? markdownProseDirection(snippet)}
          className="w-full truncate @max-[420px]/stash:line-clamp-2 @max-[420px]/stash:wrap-anywhere @max-[420px]/stash:whitespace-normal"
        >
          {snippet}
        </span>
        {images.length > 0 || file || imageStatus ? (
          <span className="flex w-full min-w-0 flex-wrap items-center gap-1 text-xs text-muted-foreground">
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
      <button
        type="button"
        aria-label={gt`Delete stashed prompt`}
        className="pointer-events-none absolute end-1 top-1 z-1 inline-flex size-6 cursor-pointer items-center justify-center rounded-md bg-popover text-muted-foreground opacity-0 shadow-sm outline-none group-hover/stash-row:pointer-events-auto group-hover/stash-row:opacity-100 group-focus-within/stash-row:pointer-events-auto group-focus-within/stash-row:opacity-100 hover:bg-destructive/10 hover:text-destructive focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:opacity-100 [@media(hover:none)]:shadow-none pointer-coarse:pointer-events-auto pointer-coarse:end-0 pointer-coarse:top-0 pointer-coarse:size-11 pointer-coarse:bg-transparent pointer-coarse:opacity-100 pointer-coarse:shadow-none"
        onPointerDown={(event) => event.preventDefault()}
        onClick={onDelete}
      >
        <TrashIcon className="size-3.5" aria-hidden="true" />
      </button>
    </li>
  );
}
