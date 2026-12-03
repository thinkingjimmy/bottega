// bottega: Render the shared brand mark.
import { BOTTEGA_MARK_PATH, BOTTEGA_MARK_VIEWBOX } from "@t3tools/shared/bottega/mark";
import type { SVGProps } from "react";

export function T3Wordmark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...props} viewBox={BOTTEGA_MARK_VIEWBOX} xmlns="http://www.w3.org/2000/svg">
      <path d={BOTTEGA_MARK_PATH} fillRule="evenodd" fill="currentColor" />
    </svg>
  );
}
