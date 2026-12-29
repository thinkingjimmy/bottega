"use client";

/**
 * [INPUT]: A localized heading and the reasons to choose one product.
 * [OUTPUT]: All reasons on wide screens and a disclosure after the first reason on phones.
 * [POS]: One side of the choice section on comparison detail pages.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useState } from "react";
import { D, Stroke } from "../icons";

export function CompareChoice({ title, reasons }: { title: string; reasons: readonly string[] }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="compare-choice" data-expanded={expanded}>
      <h2>
        <span>{title}</span>
        <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {title}
          <Stroke d={D.plus} size={18} width={1.8} />
        </button>
      </h2>
      <ul>
        {reasons.map((reason) => (
          <li key={reason}>
            <Stroke d={D.check} size={17} width={2.2} />
            <span>{reason}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
