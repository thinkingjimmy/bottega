"use client";

/**
 * [INPUT]: Uses React state for the tactile open/closed studio sketchbook toggle and localized accessible label.
 * [OUTPUT]: Exports BlogHeroSketchbook rendering the trailing T4 sculpted open studio sketchbook (matte obsidian case, cream drafting spread, copper ribbon) beside the Blog headline.
 * [POS]: Interactive inline Atelier Tactile object placed at the end of the Blog hero H1 inside BlogHubContent.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useState } from "react";

export function BlogHeroSketchbook({ label }: { label: string }) {
  const [opened, setOpened] = useState(false);

  return (
    <button
      type="button"
      className="blog-sketchbook-btn"
      data-open={opened ? "true" : undefined}
      data-markdown-ignore="true"
      aria-label={label}
      aria-pressed={opened}
      onClick={() => setOpened((prev) => !prev)}
    >
      <span className="blog-sketchbook-case" aria-hidden="true">
        <span className="blog-sketchbook-ribbon" />
        <span className="blog-sketchbook-page blog-sketchbook-page--left">
          <i className="blog-sketchbook-rule blog-sketchbook-rule--ink" />
          <i className="blog-sketchbook-rule blog-sketchbook-rule--long" />
          <i className="blog-sketchbook-rule blog-sketchbook-rule--mid" />
          <i className="blog-sketchbook-rule blog-sketchbook-rule--short" />
        </span>
        <span className="blog-sketchbook-page blog-sketchbook-page--right">
          <span className="blog-sketchbook-plate" />
          <i className="blog-sketchbook-rule blog-sketchbook-rule--long" />
          <i className="blog-sketchbook-rule blog-sketchbook-rule--short" />
        </span>
      </span>
    </button>
  );
}
