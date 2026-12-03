import { useGT } from "gt-react";
import { useLayoutEffect, useRef, useState } from "react";
import { InfoIcon, MaximizeIcon, MinusIcon, PlusIcon, ScanIcon } from "lucide-react";
import { COMPOSER_SURFACE_COLORS_CLASS_NAME } from "~/components/chat/ComposerSurface";
import { ExpandedImageDialog } from "~/components/chat/ExpandedImageDialog";
import { useFormattingLocale } from "~/i18n/I18nProvider";
import { Button } from "~/components/ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";
import { AttachmentImage } from "../media/AttachmentImage";
import { FileSurfaceAction, FileSurfaceFailure } from "./fileSurfaceChrome";

// bottega: Reuse the composer colors on the controls over the image.
const imageControlSurfaceClassName =
  "flex shrink-0 items-center rounded-lg border border-(--chat-composer-outline) bg-(--chat-composer-glass-surface)";

// bottega: Base the control layout on the preview's width beside the file tree.
const NARROW_VIEWER_WIDTH = 360;
const COMPACT_VIEWER_WIDTH = 228;

// bottega: Use an information button when the whole resolution cannot fit.
function ImageResolution({
  value,
  narrow,
  compact,
}: {
  value: string;
  narrow: boolean;
  compact: boolean;
}) {
  const slotRef = useRef<HTMLDivElement>(null);
  const labelRef = useRef<HTMLSpanElement>(null);
  const [showInfo, setShowInfo] = useState(false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Compare the rendered label's intrinsic width with its slot as either one resizes.
  useLayoutEffect(() => {
    const slot = slotRef.current;
    const label = labelRef.current;
    if (!slot || !label) return;
    const measure = () =>
      setShowInfo(label.getBoundingClientRect().width > slot.getBoundingClientRect().width);
    measure();
    return observeResize([slot, label], measure);
  }, []);

  return (
    <div
      ref={slotRef}
      className={cn(
        "relative flex min-w-0 flex-1 items-center",
        compact && "col-start-1 row-start-2",
      )}
    >
      <span
        ref={labelRef}
        aria-hidden={showInfo || undefined}
        className={cn(
          imageControlSurfaceClassName,
          "w-max px-2.5 py-1.5 whitespace-nowrap",
          narrow && "px-1.5",
          compact && "px-0.5 py-1 text-2xs leading-tight",
          showInfo && "invisible absolute",
        )}
      >
        {value}
      </span>
      {showInfo ? (
        <div className={imageControlSurfaceClassName}>
          <Popover>
            <PopoverTrigger render={<Button variant="ghost" size="icon-sm" aria-label={value} />}>
              <InfoIcon aria-hidden className="size-3.5" />
            </PopoverTrigger>
            <PopoverPopup side="top" align="start" tooltipStyle aria-label={value}>
              <span className="tabular-nums whitespace-nowrap">{value}</span>
            </PopoverPopup>
          </Popover>
        </div>
      ) : null}
    </div>
  );
}

export default function PreviewImageContent(props: {
  readonly src: string;
  readonly name: string;
  readonly mimeType?: string;
  readonly onError?: () => void;
}) {
  const gt = useGT();
  const sizeFormat = new Intl.NumberFormat(useFormattingLocale());
  const [failed, setFailed] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [natural, setNatural] = useState({ width: 0, height: 0 });
  const [viewport, setViewport] = useState({ width: 0, height: 0, frameWidth: 0 });
  const [zoom, setZoom] = useState<number | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Measure the image viewport before paint and observe resizes to keep fit-to-view scaling accurate.
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    // clientWidth rounds a fractional pane size up, and an image fitted to it overflows the pane.
    // The computed size keeps the fraction; it reads "auto" while an ancestor is display:none.
    const update = () => {
      const size = getComputedStyle(node);
      setViewport({
        width: Math.floor(Number.parseFloat(size.width) || 0),
        height: Math.floor(Number.parseFloat(size.height) || 0),
        frameWidth: node.offsetWidth,
      });
    };
    update();
    return observeResize(node, update);
  }, []);
  const narrow = viewport.frameWidth <= NARROW_VIEWER_WIDTH;
  const compact = viewport.frameWidth <= COMPACT_VIEWER_WIDTH;
  const imageInset = compact ? 8 : 16;
  const imagePadding = imageInset * 2;
  const fit = natural.width
    ? Math.min(
        1,
        Math.max(1, viewport.width - imagePadding) / natural.width,
        Math.max(1, viewport.height - imagePadding) / natural.height,
      )
    : 1;
  const scale = zoom ?? fit;
  const changeZoom = (factor: number) => setZoom(Math.max(0.05, Math.min(8, scale * factor)));
  if (failed) return <FileSurfaceFailure message={gt("Unable to load image.")} />;
  return (
    <>
      {/* bottega: Anchor the controls to the viewport so they stay in reach while the image scrolls. */}
      <div className="relative isolate flex min-h-0 min-w-0 flex-1 flex-col">
        <div
          className={cn(
            "pointer-events-none z-10 shrink-0 items-center text-xs text-muted-foreground tabular-nums [&_button]:pointer-events-auto",
            narrow ? "order-last gap-1 px-2 pb-2" : "absolute inset-x-3 bottom-3 gap-2",
            compact ? "grid grid-cols-[minmax(0,1fr)_auto_auto] px-1" : "flex",
            COMPOSER_SURFACE_COLORS_CLASS_NAME,
          )}
        >
          <ImageResolution
            value={
              natural.width
                ? `${sizeFormat.format(natural.width)} × ${sizeFormat.format(natural.height)}`
                : gt("Loading image…")
            }
            narrow={narrow}
            compact={compact}
          />
          <div className={cn("flex shrink-0 items-center gap-1", compact && "contents")}>
            <div
              role="group"
              className={cn(
                imageControlSurfaceClassName,
                compact && "col-span-full row-start-1 justify-self-end",
              )}
            >
              <FileSurfaceAction
                label={gt("Zoom out")}
                disabled={!natural.width || scale <= 0.05}
                onPress={() => changeZoom(1 / 1.25)}
              >
                <MinusIcon className="size-3.5" />
              </FileSurfaceAction>
              <span
                className={cn(
                  "min-w-10 text-center",
                  narrow && "min-w-8 text-2xs",
                  compact && "min-w-7",
                )}
              >
                {Math.round(scale * 100)}%
              </span>
              <FileSurfaceAction
                label={gt("Zoom in")}
                disabled={!natural.width || scale >= 8}
                onPress={() => changeZoom(1.25)}
              >
                <PlusIcon className="size-3.5" />
              </FileSurfaceAction>
            </div>
            <div className={cn(imageControlSurfaceClassName, compact && "col-start-2 row-start-2")}>
              <FileSurfaceAction
                label={gt("Fit image")}
                pressed={zoom === null}
                onPress={() => setZoom(null)}
              >
                <ScanIcon className="size-3.5" />
              </FileSurfaceAction>
            </div>
            <div className={cn(imageControlSurfaceClassName, compact && "col-start-3 row-start-2")}>
              <FileSurfaceAction
                label={gt("Actual image size")}
                pressed={zoom === 1}
                onPress={() => setZoom(1)}
              >
                <MaximizeIcon className="size-3.5" />
              </FileSurfaceAction>
            </div>
          </div>
        </div>
        <div ref={ref} className="min-h-0 min-w-0 flex-1 overflow-auto">
          <div
            className="flex min-h-full min-w-full items-center justify-center"
            style={{
              padding: imageInset,
              width: natural.width ? natural.width * scale + imagePadding : undefined,
              height: natural.height ? natural.height * scale + imagePadding : undefined,
            }}
          >
            <button
              type="button"
              aria-label={gt("Zoom {name}", { name: props.name })}
              className="shrink-0 cursor-zoom-in"
              onClick={() => setExpanded(true)}
            >
              <AttachmentImage
                name={props.name}
                mimeType={props.mimeType}
                src={props.src}
                alt={props.name}
                className="block max-w-none"
                // A cached image has its natural size before onLoad runs, so it stays at 0x0 until the
                // fit scale is known instead of painting at full size for a frame.
                style={
                  natural.width
                    ? { width: natural.width * scale, height: natural.height * scale }
                    : { width: 0, height: 0 }
                }
                onLoad={(event) =>
                  setNatural({
                    width: event.currentTarget.naturalWidth,
                    height: event.currentTarget.naturalHeight,
                  })
                }
                onError={() => {
                  setFailed(true);
                  props.onError?.();
                }}
              />
            </button>
          </div>
        </div>
      </div>
      {expanded ? (
        <ExpandedImageDialog
          preview={{
            images: [
              {
                src: props.src,
                name: props.name,
                ...(props.mimeType ? { mimeType: props.mimeType } : {}),
              },
            ],
            index: 0,
          }}
          onClose={() => setExpanded(false)}
        />
      ) : null}
    </>
  );
}
