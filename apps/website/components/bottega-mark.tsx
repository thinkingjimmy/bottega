/**
 * [INPUT]: Uses the Bottega mark's path, view box, and aspect ratio from @t3tools/shared/bottega/mark
 * [OUTPUT]: Exports BottegaMarkIcon, the product mark at a given height in the current text color
 * [POS]: Shared mark for the buttons that open the desktop app from the website's return pages
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  BOTTEGA_MARK_ASPECT_RATIO,
  BOTTEGA_MARK_PATH,
  BOTTEGA_MARK_VIEWBOX,
} from "@t3tools/shared/bottega/mark";

export function BottegaMarkIcon({ height = 15 }: { height?: number }) {
  const width = Math.round(height * BOTTEGA_MARK_ASPECT_RATIO * 10) / 10;
  return (
    <svg
      width={width}
      height={height}
      viewBox={BOTTEGA_MARK_VIEWBOX}
      fill="currentColor"
      aria-hidden="true"
    >
      <path d={BOTTEGA_MARK_PATH} fillRule="evenodd" />
    </svg>
  );
}
