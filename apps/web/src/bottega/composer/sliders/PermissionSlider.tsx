/**
 * [INPUT]: Supported runtime modes, their localized labels and policy limits, and the menu focus scope.
 * [OUTPUT]: PermissionSliderPopup and its RuntimeModeOption type.
 * [POS]: Permission picker shared by the composer footer, context strip, and overflow menu.
 * [PROTOCOL]: Update this header when making changes.
 */
import { Menu } from "@base-ui/react/menu";
import type { RuntimeMode } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { type ComponentProps, type PointerEvent, use, useId, useState } from "react";

import { useComposerMenuProps } from "~/components/chat/composerEventScope";
import {
  RuntimeModeLimitsTargetContext,
  useProviderRuntimeModeLimits,
} from "~/state/runtimeModeLimits";
import type { resolveRuntimeModeOption } from "~/components/chat/runtimeModeConfig";
import { MenuPopup } from "~/components/ui/menu";
import { cn } from "~/lib/utils";
import {
  sliderStopAt,
  sliderStopOffset,
  SteppedSliderThumb,
  SteppedSliderTrack,
} from "./SteppedSliderTrack";

export type RuntimeModeOption = ReturnType<typeof resolveRuntimeModeOption>;

interface PermissionSliderProps {
  runtimeMode: RuntimeMode;
  runtimeModeOptions: ReadonlyArray<RuntimeModeOption>;
  onRuntimeModeChange: (mode: RuntimeMode) => void;
}

export function PermissionSliderPopup({
  align = "start",
  side = "bottom",
  ...props
}: PermissionSliderProps & Pick<ComponentProps<typeof MenuPopup>, "align" | "side">) {
  const menuProps = useComposerMenuProps();
  return (
    <MenuPopup {...menuProps} side={side} align={align} variant="card" className="w-72">
      <PermissionSlider {...props} />
    </MenuPopup>
  );
}

function PermissionSlider({
  runtimeMode,
  runtimeModeOptions: options,
  onRuntimeModeChange,
}: PermissionSliderProps) {
  const gt = useGT();
  // Mounted only while a picker is open, so this asks the server again each time one opens.
  useProviderRuntimeModeLimits(use(RuntimeModeLimitsTargetContext), "picker");
  const label = gt("Permissions");
  const descriptionId = useId();
  const [previewMode, setPreviewMode] = useState<RuntimeMode | null>(null);
  const [dragging, setDragging] = useState(false);
  const selected = options.findIndex((option) => option.mode === runtimeMode);
  const preview = options.findIndex((option) => option.mode === previewMode);
  const shown = options[preview] ?? options[selected];
  const thumb =
    dragging && preview >= 0 && shown?.disabledReason === undefined ? preview : selected;
  const ThumbIcon = options[thumb]?.icon;

  const previewAtPointer = (event: PointerEvent<HTMLDivElement>) => {
    if (!event.isPrimary) return;
    const index = sliderStopAt(event.currentTarget, event.clientX, options.length);
    setPreviewMode(options[index]?.mode ?? null);
  };

  const release = (event: PointerEvent<HTMLDivElement>) => {
    const track = event.currentTarget;
    if (!event.isPrimary || event.button !== 0 || !track.hasPointerCapture(event.pointerId)) return;
    if (!track.contains(document.elementFromPoint(event.clientX, event.clientY))) {
      setPreviewMode(null);
      return;
    }
    const index = sliderStopAt(track, event.clientX, options.length);
    if (options[index]?.disabledReason !== undefined) return;
    // Use the same menu activation and focus return as Enter and assistive technology.
    track.querySelectorAll<HTMLElement>('[role="menuitemradio"]')[index]?.click();
  };

  return (
    <div data-composer-permissions className="flex h-35 flex-col px-2.5 pt-2.5 pb-0.5">
      <div className="flex shrink-0 items-baseline justify-between gap-2 px-0.5 font-semibold text-xs leading-4">
        <span className="text-muted-foreground">{label}</span>
        <span className="truncate text-foreground">{options[thumb]?.label}</span>
      </div>
      <Menu.RadioGroup
        aria-label={label}
        value={runtimeMode}
        onValueChange={(value: RuntimeMode) => {
          if (value !== runtimeMode) onRuntimeModeChange(value);
        }}
        className="mt-3 shrink-0"
        onKeyDown={(event) => {
          if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
          const stops = Array.from(
            event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitemradio"]'),
          );
          const from = stops.findIndex((stop) => stop === document.activeElement);
          if (from < 0) return;
          event.preventDefault();
          event.stopPropagation();
          stops[from + (event.key === "ArrowRight" ? 1 : -1)]?.focus();
        }}
      >
        <SteppedSliderTrack
          count={options.length}
          index={thumb}
          className="cursor-pointer dark:bg-(--bg-selected)"
          onPointerDown={(event) => {
            if (!event.isPrimary || event.button !== 0) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            setDragging(true);
            previewAtPointer(event);
          }}
          onPointerMove={previewAtPointer}
          onPointerLeave={() => {
            if (!dragging) setPreviewMode(null);
          }}
          onPointerUp={release}
          onPointerCancel={(event) => {
            if (event.isPrimary) setPreviewMode(null);
          }}
          onLostPointerCapture={(event) => {
            if (event.isPrimary && event.target === event.currentTarget) setDragging(false);
          }}
        >
          {options.map((option, stop) => (
            <Menu.RadioItem
              key={option.mode}
              value={option.mode}
              disabled={option.disabledReason !== undefined}
              label={option.label}
              aria-label={option.label}
              aria-describedby={`${descriptionId}-${option.mode}`}
              closeOnClick
              onFocus={() => setPreviewMode(option.mode)}
              onBlur={() => setPreviewMode(null)}
              className={cn(
                "absolute top-0 grid size-(--slider-thumb-size) place-items-center rounded-full outline-none focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset data-disabled:cursor-not-allowed data-disabled:opacity-40",
                stop < thumb
                  ? "text-primary-foreground/80 dark:text-primary-foreground/70"
                  : "text-muted-foreground dark:text-muted-foreground/64",
                stop <= thumb && "dark:focus-visible:ring-primary-foreground",
              )}
              style={{ left: sliderStopOffset(stop, options.length) }}
            >
              {stop !== thumb && <option.icon aria-hidden="true" className="size-3.5" />}
              <span id={`${descriptionId}-${option.mode}`} className="sr-only">
                {option.disabledReason ?? option.description}
              </span>
            </Menu.RadioItem>
          ))}
          {ThumbIcon && (
            <SteppedSliderThumb
              aria-hidden="true"
              className="pointer-events-none bg-popover text-popover-foreground ring-foreground/15 ring-inset dark:bg-foreground dark:text-primary-foreground"
            >
              <ThumbIcon className="size-4" />
            </SteppedSliderThumb>
          )}
        </SteppedSliderTrack>
      </Menu.RadioGroup>
      <div aria-hidden="true" className="flex min-h-0 flex-1 flex-col overflow-y-auto px-0.5">
        <div data-slot="permission-details" className="my-auto grid shrink-0 gap-0.5 wrap-anywhere">
          <span className="font-semibold text-foreground text-sm leading-5">{shown?.label}</span>
          <span className="text-muted-foreground text-xs leading-4">
            {shown?.disabledReason ?? shown?.description}
          </span>
        </div>
      </div>
    </div>
  );
}
