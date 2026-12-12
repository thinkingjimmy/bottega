/**
 * [INPUT]: The composer or Stash button anchor, the visual viewport, and menu content.
 * [OUTPUT]: A portal for full-width suggestions or a popover next to the Stash button.
 * [POS]: ChatComposer uses this layer to keep popup content clear of the composer's clipping bounds.
 * [PROTOCOL]: Update this header when making changes.
 */
import { type ReactNode, useDeferredValue, useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import { stashPopoverPosition } from "~/bottega/composer/stashPopoverPosition";
import { observeResize } from "~/lib/observeResize";
import { usePortalContainer } from "../ui/portal-container";

type ComposerCommandMenuPosition = {
  bottom?: number;
  top?: number;
  left: number;
  maxHeight: number;
  width: number;
};

function composerCommandMenuPositionsEqual(
  a: ComposerCommandMenuPosition,
  b: ComposerCommandMenuPosition,
): boolean {
  return (
    a.bottom === b.bottom &&
    a.top === b.top &&
    a.left === b.left &&
    a.maxHeight === b.maxHeight &&
    a.width === b.width
  );
}

function commandMenuPosition(
  rect: DOMRect,
  promptTop: number,
  viewport: VisualViewport | null,
): ComposerCommandMenuPosition | null {
  const viewportTop = viewport?.offsetTop ?? 0;
  const viewportBottom = viewportTop + (viewport?.height ?? window.innerHeight);
  const menuBottom = Math.min(promptTop, viewportBottom) - 4;
  const maxHeight = menuBottom - viewportTop - 24;
  if (rect.width <= 0 || maxHeight <= 0) return null;

  return {
    bottom: window.innerHeight - menuBottom,
    left: rect.left,
    maxHeight,
    width: rect.width,
  };
}

/** Mounts the layer one deferred render after `open` turns true, so the keystroke that opened it paints first. */
export function DeferredComposerCommandMenuLayer({
  open,
  ...props
}: Parameters<typeof ComposerCommandMenuLayer>[0] & { open: boolean }) {
  const mounted = useDeferredValue(open, false);
  return open && mounted ? <ComposerCommandMenuLayer {...props} /> : null;
}

export function ComposerCommandMenuLayer(props: {
  anchor: HTMLElement | null;
  children: ReactNode;
  placement?: "stash";
}) {
  const { anchor, placement } = props;
  const [position, setPosition] = useState<ComposerCommandMenuPosition | null>(null);
  const portalContainer = usePortalContainer();

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- positions the menu from the composer's DOM rect, tracking window resize, scroll and ancestor resizes
  useLayoutEffect(() => {
    if (!anchor) return;
    // A thread pop-out shows the composer in another window than the one running this code.
    const view = anchor.ownerDocument.defaultView ?? window;

    // bottega: Use the card for width, and the Stash button for its popover position.
    const composer =
      anchor.closest('[data-chat-composer-main-surface="true"]') ??
      anchor.closest('[data-chat-composer-form="true"]') ??
      anchor;
    // bottega: Suggestions sit right above the prompt and cover the card's notices.
    const prompt = anchor.closest('[data-chat-composer-surface="true"]') ?? composer;
    const stashButton =
      placement === "stash" && anchor instanceof HTMLButtonElement ? anchor : null;
    // bottega: Keep popovers in view when zoom or a soft keyboard changes the visible bounds.
    const viewport = view.visualViewport;
    const updatePosition = () => {
      const rect = composer.getBoundingClientRect();
      const next =
        placement === "stash"
          ? stashPopoverPosition(
              rect,
              stashButton?.getBoundingClientRect(),
              {
                left: viewport?.offsetLeft ?? 0,
                top: viewport?.offsetTop ?? 0,
                width: viewport?.width ?? view.innerWidth,
                height: viewport?.height ?? view.innerHeight,
              },
              view.innerHeight,
              view.getComputedStyle(anchor).direction === "rtl",
            )
          : commandMenuPosition(rect, prompt.getBoundingClientRect().top, viewport);
      setPosition((current) =>
        current && next && composerCommandMenuPositionsEqual(current, next) ? current : next,
      );
    };

    updatePosition();
    view.addEventListener("resize", updatePosition);
    view.addEventListener("scroll", updatePosition, true);
    viewport?.addEventListener("resize", updatePosition);
    viewport?.addEventListener("scroll", updatePosition);

    const observed: Element[] = [anchor];
    for (let element = anchor.parentElement; element; element = element.parentElement) {
      observed.push(element);
    }
    const stopObserving = observeResize(observed, updatePosition);

    return () => {
      stopObserving();
      view.removeEventListener("resize", updatePosition);
      view.removeEventListener("scroll", updatePosition, true);
      viewport?.removeEventListener("resize", updatePosition);
      viewport?.removeEventListener("scroll", updatePosition);
    };
  }, [anchor, placement]);

  if (!anchor || !position) return null;

  return createPortal(
    // An open modal (such as a sheet at z-(--z-sheet)) marks the page aria-hidden; hide with it so z-50 can't paint over.
    <div
      className="pointer-events-auto fixed z-50 flex flex-col aria-hidden:hidden"
      data-composer-drawer-layer="true"
      style={{
        bottom: position.bottom,
        top: position.top,
        left: position.left,
        maxHeight: position.maxHeight,
        width: position.width,
      }}
    >
      {props.children}
    </div>,
    portalContainer ?? document.body,
  );
}
