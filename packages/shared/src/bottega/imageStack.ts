/**
 * [INPUT]: Attachment order and disclosure state.
 * [OUTPUT]: Card positions and transition timing for a message's image stack.
 * [POS]: Shared by the web, desktop and native conversation views.
 * [PROTOCOL]: Update this header when making changes.
 */

// Only the exposed edges are cropped. The photo inside each frame stays at its preview size.
export const IMAGE_STACK_LAYERS = [
  { offset: 0, angle: 0, width: 1, height: 1 },
  { offset: 9, angle: 2, width: 0.94, height: 0.9 },
  { offset: 15, angle: 3.5, width: 0.88, height: 0.8 },
] as const;

export const IMAGE_STACK_EASING = [0.645, 0.045, 0.355, 1] as const;

export function imageStackMotion(count: number, expanded: boolean) {
  return {
    inset: count === 2 ? 12 : 20,
    gap: 8,
    duration: expanded ? 220 : 180,
    // Fade out during travel. Reveal the other label only when the rows settle.
    fadeOut: 50,
    fadeIn: 80,
  };
}
