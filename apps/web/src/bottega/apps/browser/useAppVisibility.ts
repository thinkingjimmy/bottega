/**
 * [INPUT]: The App host element and the owning document's visibility.
 * [OUTPUT]: Whether the browser surface is actually on screen and unobstructed.
 * [POS]: Complements the desktop window focus and allowed-origin checks.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useLayoutEffect, useState, type RefObject } from "react";

export function useAppVisibility(ref: RefObject<HTMLElement | null>) {
  const [visible, setVisible] = useState(false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- A kept-mounted App may be hidden behind another workspace, sheet or modal.
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const doc = element.ownerDocument;
    let intersecting = false;
    const update = () =>
      setVisible(
        intersecting &&
          !doc.hidden &&
          !element.closest("[inert],[hidden],[aria-hidden=true]") &&
          !doc.querySelector(
            "dialog[open],[role=dialog][aria-modal=true],[role=alertdialog][aria-modal=true]",
          ),
      );
    const observer = new IntersectionObserver(([entry]) => {
      intersecting = !!entry?.isIntersecting;
      update();
    });
    observer.observe(element);
    const mutations = new MutationObserver(update);
    mutations.observe(doc.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["inert", "hidden", "aria-hidden", "open", "aria-modal"],
    });
    doc.addEventListener("visibilitychange", update);
    return () => {
      observer.disconnect();
      mutations.disconnect();
      doc.removeEventListener("visibilitychange", update);
    };
  }, [ref]);
  return visible;
}
