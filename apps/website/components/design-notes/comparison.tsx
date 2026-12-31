/**
 * [INPUT]: A design note, its product labels and an optional playback selection.
 * [OUTPUT]: Side-by-side labels on desktop and a native product switcher on small screens.
 * [POS]: Shared by the recorded picker and the interactive Design Details comparisons.
 * [PROTOCOL]: Update this header when making changes.
 */

import Image from "next/image";
import type { ReactNode } from "react";
import type { ComparisonSide, DesignNoteId } from "@/lib/design-notes";
import { AgentLogo, T3CodeMark } from "../icons";

export function Comparison({
  id,
  copy,
  children,
  selection,
}: {
  id: DesignNoteId;
  copy: Record<ComparisonSide, string>;
  children: ReactNode;
  selection?: { side: ComparisonSide; onSelect: (side: ComparisonSide) => void };
}) {
  const codex = id === "thread-directory";
  function choice(value: ComparisonSide) {
    const select = () => selection?.onSelect(value);
    return (
      <input
        className="design-choice"
        type="radio"
        id={`${id}-${value}`}
        name={id}
        value={value}
        {...(selection
          ? {
              checked: selection.side === value,
              onChange: select,
              // Activating the current side pins it too, but a checked radio emits no change.
              onClick: selection.side === value ? select : undefined,
            }
          : { defaultChecked: value === "bottega" })}
      />
    );
  }
  return (
    <div
      className="design-comparison"
      role="group"
      aria-labelledby={`${id}-heading`}
      data-markdown-ignore="true"
    >
      {choice("original")}
      <label className="design-product" htmlFor={`${id}-original`}>
        {codex ? <AgentLogo backend="codex" size={18} /> : <T3CodeMark />}
        {codex ? "Codex" : "T3 Code"}
        <span>{copy.original}</span>
      </label>
      {choice("bottega")}
      <label className="design-product" htmlFor={`${id}-bottega`}>
        <Image src="/mark.png" alt="" width={18} height={18} />
        Bottega
        <span>{copy.bottega}</span>
      </label>
      <div className="design-demo">{children}</div>
    </div>
  );
}
