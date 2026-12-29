/**
 * [INPUT]: Comparison slugs, the app icon and the site's existing brand marks.
 * [OUTPUT]: Decorative product tiles sized by the surrounding heading, directory or table.
 * [POS]: Shared by the comparison overview and detail pages.
 * [PROTOCOL]: Update this header when making changes.
 */

import Image from "next/image";
import type { CompareSlug } from "@/lib/compare";
import { AgentLogo, CursorMark, T3CodeMark } from "../icons";

const marks = {
  bottega: <Image src="/app-icon.png" alt="" width={56} height={56} />,
  "t3-code": <T3CodeMark />,
  "codex-app": <AgentLogo backend="codex" />,
  "claude-desktop": <AgentLogo backend="claude" />,
  cursor: <CursorMark />,
};

export function ProductIcon({ product }: { product: CompareSlug | "bottega" }) {
  return (
    <span className="compare-icon" data-product={product} aria-hidden="true">
      {marks[product]}
    </span>
  );
}
