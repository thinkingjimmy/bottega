/**
 * [INPUT]: Uses React state/effect, the localized TOC heading, and current-page section anchors.
 * [OUTPUT]: Exports FeatureSidebar with active section tracking and a collapsible mobile list.
 * [POS]: Responsive table of contents for blog posts.
 * [PROTOCOL]: Update this header when making changes.
 */

"use client";

import { useEffect, useState } from "react";
import { D, Stroke } from "../icons";

const ACTIVE_OFFSET_PX = 120;
const BOTTOM_SLACK_PX = 24;

export function FeatureSidebar({
  label,
  sections,
}: {
  label: string;
  sections: { id: string; label: string }[];
}) {
  const [activeId, setActiveId] = useState<string | null>(() => sections[0]?.id ?? null);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    if (sections.length === 0) return;
    const ids = sections.map((section) => section.id);

    let frame = 0;
    const syncActive = () => {
      frame = 0;
      const doc = document.documentElement;
      const atBottom =
        window.scrollY > 0 &&
        window.innerHeight + window.scrollY >= doc.scrollHeight - BOTTOM_SLACK_PX;
      if (atBottom) {
        setActiveId(ids[ids.length - 1] ?? null);
        return;
      }

      let current = ids[0] ?? null;
      for (const id of ids) {
        const element = document.getElementById(id);
        if (!element) continue;
        if (element.getBoundingClientRect().top <= ACTIVE_OFFSET_PX) {
          current = id;
        } else {
          break;
        }
      }
      setActiveId(current);
    };

    const scheduleSync = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(syncActive);
    };

    scheduleSync();
    window.addEventListener("scroll", scheduleSync, { passive: true });
    window.addEventListener("resize", scheduleSync, { passive: true });
    window.addEventListener("hashchange", scheduleSync);
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", scheduleSync);
      window.removeEventListener("resize", scheduleSync);
      window.removeEventListener("hashchange", scheduleSync);
    };
  }, [sections]);

  if (sections.length === 0) return null;

  return (
    <aside className="feature-aside">
      <div className="feature-aside-inner">
        <nav className="feature-toc" aria-label={label}>
          <p className="mono feature-aside-label">{label}</p>
          <button
            className="feature-toc-toggle"
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            {label}
            <Stroke d={D.chevronDown} size={16} />
          </button>
          <ul className="feature-toc-list">
            {sections.map((section) => {
              const current = activeId === section.id;
              return (
                <li key={section.id}>
                  <a
                    href={`#${section.id}`}
                    aria-current={current ? "location" : undefined}
                    onClick={expanded ? () => setExpanded(false) : undefined}
                  >
                    {section.label}
                  </a>
                </li>
              );
            })}
          </ul>
        </nav>
      </div>
    </aside>
  );
}
