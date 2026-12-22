/**
 * [INPUT]: Base UI popovers, closing positioner, and shared style tokens.
 * [OUTPUT]: Popover primitives and a popup with optional arrows, shadows, and resize transitions.
 * [POS]: Shared overlay primitive for the web client.
 * [PROTOCOL]: Update this header when making changes.
 */
import { Popover as PopoverPrimitive } from "@base-ui/react/popover";

import { cn } from "~/lib/utils";

import { renderClosingPositioner } from "./closing-positioner";
import { OpenPopupRegistration, PopupActionsProvider, usePopupActionsRef } from "./open-popups";
import { usePortalContainer } from "./portal-container";

const PopoverCreateHandle = PopoverPrimitive.createHandle;

function Popover<Payload = unknown>(props: PopoverPrimitive.Root.Props<Payload>) {
  const actionsRef = usePopupActionsRef(props.actionsRef);
  return (
    <PopupActionsProvider value={actionsRef}>
      <PopoverPrimitive.Root {...props} actionsRef={actionsRef} />
    </PopupActionsProvider>
  );
}

function PopoverTrigger({ className, children, ...props }: PopoverPrimitive.Trigger.Props) {
  return (
    <PopoverPrimitive.Trigger className={className} data-slot="popover-trigger" {...props}>
      {children}
    </PopoverPrimitive.Trigger>
  );
}

const popoverPopupWidthClassName = {
  auto: "",
  sm: "w-64",
  md: "w-80",
  lg: "w-96",
} as const;

const popoverViewportPaddingClassName = {
  default: "py-4 [--viewport-inline-padding:--spacing(4)]",
  compact: "py-2 [--viewport-inline-padding:--spacing(3)]",
  none: "rounded-[calc(var(--radius-lg)-1px)] py-0 [--viewport-inline-padding:0px]",
} as const;

function PopoverPopup({
  children,
  className,
  padding = "default",
  variant = "default",
  width = "auto",
  side = "bottom",
  align = "center",
  sideOffset = 4,
  alignOffset = 0,
  collisionAvoidance,
  // bottega: A tall picker can shift past its trigger near a viewport edge.
  sticky,
  tooltipStyle = false,
  // bottega: Anchored confirmations can use a flat surface.
  shadow = true,
  keepMounted = false,
  animateContentResize = !keepMounted,
  anchor,
  touchBackdrop = false,
  showArrow = false,
  ...props
}: PopoverPrimitive.Popup.Props & {
  padding?: keyof typeof popoverViewportPaddingClassName;
  // bottega: "cascade" lets multi-card popovers (such as sidebar usage) render their own glass cards without clipping; "island" uses the dark toast surface on every theme.
  variant?: "default" | "panel" | "cascade" | "island";
  side?: PopoverPrimitive.Positioner.Props["side"];
  align?: PopoverPrimitive.Positioner.Props["align"];
  sideOffset?: PopoverPrimitive.Positioner.Props["sideOffset"];
  alignOffset?: PopoverPrimitive.Positioner.Props["alignOffset"];
  collisionAvoidance?: PopoverPrimitive.Positioner.Props["collisionAvoidance"];
  // bottega: Let tall pickers opt into viewport clamping.
  sticky?: PopoverPrimitive.Positioner.Props["sticky"];
  tooltipStyle?: boolean;
  shadow?: boolean;
  keepMounted?: PopoverPrimitive.Portal.Props["keepMounted"];
  animateContentResize?: boolean;
  anchor?: PopoverPrimitive.Positioner.Props["anchor"];
  width?: keyof typeof popoverPopupWidthClassName;
  touchBackdrop?: boolean;
  showArrow?: boolean;
}) {
  // Viewport rekeys on close; persistent single-trigger forms need stable containers for drafts and submit
  // guards.
  const Viewport = animateContentResize ? PopoverPrimitive.Viewport : "div";
  return (
    <PopoverPrimitive.Portal container={usePortalContainer()} keepMounted={keepMounted}>
      {/* A kept-mounted portal stays mounted while closed, so it cannot tell when it is open. */}
      {keepMounted ? null : <OpenPopupRegistration />}
      {touchBackdrop ? (
        // On touch, the backdrop consumes outside taps so closing cannot also activate the control beneath.
        <PopoverPrimitive.Backdrop
          className="fixed inset-0 z-[130] hidden pointer-coarse:block"
          data-slot="popover-backdrop"
        />
      ) : null}
      <PopoverPrimitive.Positioner
        align={align}
        alignOffset={alignOffset}
        anchor={anchor}
        collisionAvoidance={collisionAvoidance}
        // bottega: Keep the provider toolbar reachable in short windows.
        sticky={sticky}
        collisionPadding={variant === "panel" ? 0 : undefined}
        className={cn(
          "h-(--positioner-height) max-h-(--available-height) w-(--positioner-width) max-w-(--available-width) data-anchor-hidden:pointer-events-none data-anchor-hidden:opacity-0",
          // Kept-mounted positioners first paint at the window origin, so a transform transition slides them in from there.
          // bottega: Cascade popovers resize as the active row changes; synchronous positioning avoids shifting hovered rows under the pointer.
          !keepMounted &&
            variant !== "cascade" &&
            "transition-transform data-instant:transition-none",
          // A panel opened as a popover joins the popover tier (50), so a resized preview
          // mini-player (47–49) never paints over it.
          variant === "panel"
            ? "z-50 w-[min(calc(var(--thread-details-panel-width)+--spacing(4)),calc(var(--anchor-width)---spacing(2)))] transition-[top] duration-150 ease-out data-instant:transition-[top] motion-reduce:transition-none motion-reduce:data-instant:transition-none"
            : "z-[130]",
        )}
        data-slot="popover-positioner"
        render={renderClosingPositioner}
        side={side}
        sideOffset={sideOffset}
      >
        <PopoverPrimitive.Popup
          className={cn(
            "relative flex h-(--popup-height,auto) w-(--popup-width,auto) origin-(--transform-origin) rounded-lg text-popover-foreground outline-none transition-[width,height,scale,opacity] before:pointer-events-none before:absolute before:inset-0 before:rounded-[calc(var(--radius-lg)-1px)] has-data-[slot=calendar]:rounded-xl has-data-[slot=calendar]:before:rounded-[calc(var(--radius-xl)-1px)] data-ending-style:scale-98 data-starting-style:scale-98 data-ending-style:opacity-0 data-starting-style:opacity-0",
            // bottega: Island popovers supply their own dark-surface border shadow instead of the default inner highlight.
            shadow &&
              variant !== "island" &&
              "before:shadow-[0_1px_--theme(--color-black/4%)] dark:before:shadow-[0_-1px_--theme(--color-white/6%)]",
            variant === "default" && "dropdown-glass",
            // bottega: Island popovers use the dark toast surface on every theme.
            variant === "island" && "toast-solid rounded-xl before:hidden",
            // Without it, Chromium re-snaps text after the scale-in at fractional zoom, so hovered rows jump a pixel.
            "will-change-[scale]",
            // Electron drag hit-testing ignores z-index; popups over a drag region would swallow hover.
            "[-webkit-app-region:no-drag]",
            tooltipStyle && "w-fit rounded-md text-xs before:rounded-[calc(var(--radius-md)-1px)]",
            shadow && tooltipStyle && "shadow-md/5",
            shadow &&
              !tooltipStyle &&
              variant === "default" &&
              // bottega: Share soft height-independent elevation across floating dropdowns.
              "shadow-dropdown dark:shadow-dropdown-dark",
            width !== "auto" && ["max-w-[calc(100vw-2rem)]", popoverPopupWidthClassName[width]],
            // bottega: Keep island popovers framed while transparent layout variants strip popup chrome.
            (variant === "panel" || variant === "cascade") &&
              "overflow-visible rounded-none border-0 bg-transparent shadow-none before:hidden [backdrop-filter:none] [-webkit-backdrop-filter:none]",
            variant === "panel" && "w-full",
            className,
          )}
          data-slot="popover-popup"
          {...props}
        >
          {showArrow ? (
            <PopoverPrimitive.Arrow
              aria-hidden
              className="size-2 rotate-45 border-border bg-popover data-[side=bottom]:-top-1 data-[side=bottom]:border-t data-[side=bottom]:border-l data-[side=left]:-right-1 data-[side=left]:border-t data-[side=left]:border-r data-[side=right]:-left-1 data-[side=right]:border-b data-[side=right]:border-l data-[side=top]:-bottom-1 data-[side=top]:border-r data-[side=top]:border-b"
            />
          ) : null}
          <Viewport
            className={cn(
              "relative size-full max-h-(--available-height) px-(--viewport-inline-padding) has-data-[slot=calendar]:p-2 data-instant:transition-none **:data-current:data-ending-style:opacity-0 **:data-current:data-starting-style:opacity-0 **:data-previous:data-ending-style:opacity-0 **:data-previous:data-starting-style:opacity-0 **:data-current:w-[calc(var(--popup-width)-2*var(--viewport-inline-padding)-2px)] **:data-previous:w-[calc(var(--popup-width)-2*var(--viewport-inline-padding)-2px)] **:data-current:opacity-100 **:data-previous:opacity-100 **:data-current:transition-opacity **:data-previous:transition-opacity",
              // bottega: Island popovers clip and scroll their content like default popovers.
              (variant === "default" || variant === "island") && "overflow-clip",
              tooltipStyle && padding === "default"
                ? "py-1 [--viewport-inline-padding:--spacing(2)]"
                : popoverViewportPaddingClassName[padding],
              // bottega: Allow scrolling inside island popovers when they exceed available height.
              !tooltipStyle &&
                (variant === "default" || variant === "island") &&
                "not-data-transitioning:overflow-y-auto",
              variant === "panel" &&
                "overflow-visible py-2 [--viewport-inline-padding:--spacing(2)]",
              variant === "cascade" && "overflow-visible py-0 [--viewport-inline-padding:0px]",
            )}
            data-slot="popover-viewport"
          >
            {children}
          </Viewport>
        </PopoverPrimitive.Popup>
      </PopoverPrimitive.Positioner>
    </PopoverPrimitive.Portal>
  );
}

function PopoverClose({ ...props }: PopoverPrimitive.Close.Props) {
  return <PopoverPrimitive.Close data-slot="popover-close" {...props} />;
}

function PopoverTitle({ className, ...props }: PopoverPrimitive.Title.Props) {
  return (
    <PopoverPrimitive.Title
      className={cn("font-semibold text-sm leading-none", className)}
      data-slot="popover-title"
      {...props}
    />
  );
}

export {
  PopoverCreateHandle,
  Popover,
  PopoverTrigger,
  PopoverPopup,
  PopoverPopup as PopoverContent,
  PopoverTitle,
  PopoverClose,
};
