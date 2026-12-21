/**
 * [INPUT]: Ordered message images, their timeline row and a gallery action.
 * [OUTPUT]: A stack that unfolds at a fixed image size beside its disclosure.
 * [POS]: Shared by the web and desktop conversation views.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useSyncLayout } from "@legendapp/list/react";
import {
  IMAGE_STACK_EASING,
  IMAGE_STACK_LAYERS,
  imageStackMotion,
} from "@t3tools/shared/bottega/imageStack";
import { useGT } from "gt-react";
import { use, useLayoutEffect, useRef, useState } from "react";
import { TimelineRowCtx } from "~/components/chat/timelineRowContext";
import { AttachmentImage } from "~/components/media/AttachmentImage";
import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";
import type { ChatImageAttachment } from "~/types";

export function MessageImageStack({
  images,
  rowId,
  onPreview,
}: {
  images: readonly ChatImageAttachment[];
  rowId: string;
  onPreview: (imageId: string) => void;
}) {
  const gt = useGT();
  const { onToggleWorkEntry, workGroupViewState } = use(TimelineRowCtx);
  const syncLayout = useSyncLayout();
  const key = `images:${rowId}`;
  const { expandedEntries } = workGroupViewState;
  const [phase, setPhase] = useState<"open" | "opening" | "closed" | "closing">(() =>
    expandedEntries.has(key) ? "open" : "closed",
  );
  const expanded = phase === "opening" || phase === "open";
  const moving = phase === "opening" || phase === "closing";
  const stack = useRef<HTMLDivElement>(null);
  const count = images.length;
  const { inset, gap, fadeOut, duration, fadeIn } = imageStackMotion(count, expanded);
  const canPreview = phase === "open";
  // Loading a cover or scrolling a row back into view must not replay the disclosure.
  const timing = moving
    ? {
        transitionDuration: `${duration}ms`,
        transitionTimingFunction: `cubic-bezier(${IMAGE_STACK_EASING.join(",")})`,
      }
    : { transitionProperty: "none" };
  const row = { ...timing, gridTemplateRows: expanded ? "1fr" : "0fr" };

  // A reversal shortens CSS transitions. Reduced motion leaves only the outgoing label.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Release the gallery and the new label when the current transitions settle.
  useLayoutEffect(() => {
    if (!moving || !stack.current) return;
    const transitions = stack.current
      .getAnimations({ subtree: true })
      .filter(
        (animation) =>
          "transitionProperty" in animation &&
          (animation.transitionProperty === "grid-template-rows" ||
            animation.transitionProperty === "opacity"),
      );
    let active = true;
    void Promise.allSettled(transitions.map((transition) => transition.finished)).then(() => {
      if (active) setPhase(phase === "opening" ? "open" : "closed");
    });
    return () => {
      active = false;
    };
  }, [phase, moving]);

  // Measure only the stable cover and label, never the moving rows.
  const measure = (button: HTMLButtonElement | null) => {
    if (!button) return;
    return observeResize(button, ([entry]) => {
      const style = stack.current?.style;
      if (!entry || !style) return;
      const { width, height } = entry.contentRect;
      if (button.hasAttribute("aria-expanded")) {
        style.setProperty("--stack-inset", `${width + inset}px`);
      } else {
        style.setProperty("--cover-width", `${width}px`);
        style.setProperty("--cover-height", `${height}px`);
      }
    });
  };

  const toggle = () => {
    onToggleWorkEntry(rowId);
    if (expanded) expandedEntries.delete(key);
    else expandedEntries.add(key);
    setPhase(expanded ? "closing" : "opening");
    syncLayout();
  };

  const label = (open: boolean, text: string) => (
    <span
      aria-hidden
      style={{
        translate: open ? `${inset}px` : "none",
        transitionDuration: `${open === expanded && !moving ? fadeIn : fadeOut}ms`,
        transitionTimingFunction: "ease",
      }}
      className={cn(
        "pointer-events-none col-start-1 row-start-1 rounded-full bg-foreground/5 px-3 py-1 text-xs font-medium whitespace-nowrap text-muted-foreground tabular-nums transition-opacity select-none group-hover/stack:bg-foreground/10 group-hover/stack:text-foreground",
        (open !== expanded || moving) && "opacity-0",
      )}
    >
      {text}
    </span>
  );

  const photo = (image: ChatImageAttachment, index: number) => {
    const layer = IMAGE_STACK_LAYERS[index];
    const behind = index > 0 && layer;
    // A closed row has zero height. Its photo is centered on the cover, with the excess cropped.
    const y = behind ? `calc(-0.5 * var(--cover-height, 0px) - ${gap / 2}px)` : "0px";
    const cropY = behind
      ? `max(0px, 50% - var(--cover-height, 0px) * ${behind.height / 2})`
      : "0px";
    const cropX = behind ? `max(0px, 100% - var(--cover-width, 0px) * ${behind.width})` : "0px";
    return (
      <button
        key={image.id}
        ref={index === 0 ? measure : undefined}
        type="button"
        aria-hidden={!canPreview}
        aria-label={
          canPreview && image.previewUrl ? gt`Preview ${{ label: image.name }}` : undefined
        }
        disabled={!canPreview || !image.previewUrl}
        onClick={() => onPreview(image.id)}
        className={cn(
          "relative flex min-w-0 max-w-64 origin-right items-center justify-end overflow-hidden rounded-lg bg-muted enabled:cursor-zoom-in after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:ring-1 after:ring-black/10 after:ring-inset motion-reduce:transition-none dark:after:ring-white/15",
          layer && "transition-[transform,clip-path]",
          !canPreview && "pointer-events-none",
        )}
        style={
          layer && {
            ...timing,
            marginTop: index === 0 ? 0 : gap,
            transform: expanded
              ? "none"
              : `translate(${layer.offset - inset}px, ${y}) rotate(${layer.angle}deg)`,
            clipPath: behind
              ? expanded
                ? "inset(0 round var(--radius-lg))"
                : `inset(${cropY} 0 ${cropY} ${cropX} round var(--radius-lg))`
              : undefined,
          }
        }
      >
        {image.previewUrl ? (
          <AttachmentImage
            name={image.name}
            mimeType={image.mimeType}
            src={image.previewUrl}
            alt={canPreview ? image.name : ""}
            decoding="async"
            loading="lazy"
            className={cn(
              "block max-h-54 min-h-18 object-contain",
              index === 0
                ? "max-w-full min-w-[min(100%,4.5rem)]"
                : "max-w-[min(100cqw-var(--stack-inset,0px)-0.625rem,16rem)] min-w-18 shrink-0",
            )}
          />
        ) : (
          <span className="flex aspect-[4/3] w-48 max-w-full items-center justify-center text-2xs text-muted-foreground">
            {expanded && image.name}
          </span>
        )}
      </button>
    );
  };

  const [cover, ...rest] = images;
  if (!cover) return null;
  return (
    <div
      ref={stack}
      dir="ltr"
      className="isolate flex min-w-0 max-w-full flex-col items-end overflow-y-clip [overflow-clip-margin:3px]"
    >
      <div className="relative z-20 flex max-w-full items-center gap-2.5">
        <button
          ref={measure}
          type="button"
          aria-expanded={expanded}
          aria-label={expanded ? gt`Collapse images` : gt`Expand images (${{ count }})`}
          data-scroll-anchor-ignore
          data-thread-find-ignore
          onClick={toggle}
          style={{ paddingRight: inset }}
          className={cn(
            "group/stack grid min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-items-end rounded-full focus-visible:outline-2 focus-visible:outline-ring active:opacity-70",
            !expanded && "after:absolute after:inset-0 after:z-30",
          )}
        >
          {label(false, gt`Expand ${{ count }}`)}
          {label(true, gt`Collapse`)}
        </button>
        {photo(cover, 0)}
      </div>
      {rest.slice(0, IMAGE_STACK_LAYERS.length - 1).map((image, index) => (
        <div
          key={image.id}
          className="grid content-center transition-[grid-template-rows] motion-reduce:transition-none"
          style={{ ...row, zIndex: IMAGE_STACK_LAYERS.length - 1 - index }}
        >
          <div className="flex min-h-0 items-center justify-end">{photo(image, index + 1)}</div>
        </div>
      ))}
      {count > IMAGE_STACK_LAYERS.length && (
        <div
          className="grid overflow-clip transition-[grid-template-rows] motion-reduce:transition-none"
          style={row}
        >
          <div className="min-h-0">
            {/* The remaining previews mount on demand. Reserve their maximum height before decoding. */}
            <div
              className="grid auto-rows-[13.5rem] items-center justify-items-end"
              style={{ paddingTop: gap, gap }}
            >
              {(expanded || moving) &&
                images
                  .slice(IMAGE_STACK_LAYERS.length)
                  .map((image, index) => photo(image, index + IMAGE_STACK_LAYERS.length))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
