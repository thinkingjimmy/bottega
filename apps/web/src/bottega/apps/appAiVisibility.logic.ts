/**
 * [INPUT]: The live host iframe, displayed account notice and activation state.
 * [OUTPUT]: Whether the current window may forward one App request.
 * [POS]: Browser-owned visibility and interaction checks independent of sandbox message fields.
 * [PROTOCOL]: Update this header when making changes.
 */
export function mayForwardAppAi(
  frame: HTMLIFrameElement | null,
  installed: boolean,
  requiresNotice: boolean,
  notice: HTMLElement | null,
) {
  if (!frame) return false;
  const doc = frame.ownerDocument;
  const visible = (node: HTMLElement) =>
    node.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
    node.getBoundingClientRect().width > 0 &&
    node.getBoundingClientRect().height > 0;
  if (doc.visibilityState !== "visible" || !visible(frame)) return false;
  if (
    installed &&
    (!doc.defaultView?.navigator.userActivation?.isActive || doc.activeElement !== frame)
  )
    return false;
  if (!requiresNotice) return true;
  if (!notice || !visible(notice)) return false;
  const bounds = notice.getBoundingClientRect();
  return (
    bounds.top >= 0 &&
    bounds.bottom <= doc.documentElement.clientHeight &&
    bounds.left >= 0 &&
    bounds.right <= doc.documentElement.clientWidth
  );
}
