"use client";

/**
 * [INPUT]: Localized homepage credits, website project marks and the current locale.
 * [OUTPUT]: An open source keyboard with selectable credits and a link to the corresponding entry.
 * [POS]: Homepage closing section between the download band and the shared footer.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useState } from "react";
import type { SiteCatalog } from "@/lib/i18n";
import { localizedPath, type Locale } from "@/lib/i18n/locale";
import { BottegaWordmark, D, Stroke } from "../icons";
import { FEATURED_PROJECTS, LIBRARIES, ProjectMark } from "../project-credits";

const projects = [...FEATURED_PROJECTS, ...LIBRARIES];
type Project = (typeof projects)[number];
type Key = Project["id"] | "bottega";

// The physical rows also define the keyboard focus order.
const keys: readonly Key[] = [
  "t3code",
  "open-artifact",
  "react",
  "nodejs",
  "electron",
  "lucide",
  "sqlite",
  "tiptap",
  "playwright",
  "expo",
  "echarts",
  "effect",
  "tanstack",
  "tailwind",
  "pdfjs",
  "zustand",
  "bottega",
  "maplibre",
];
const byId = new Map(projects.map((project) => [project.id, project]));

export function CommunitySection({
  locale,
  copy,
  notes,
}: {
  locale: Locale;
  copy: SiteCatalog["thanks"]["home"];
  notes: SiteCatalog["thanks"]["libraries"];
}) {
  const [selected, setSelected] = useState<Project | null>(null);
  const href = localizedPath(locale, "/thanks/");

  return (
    <section className="community" aria-labelledby="community-title">
      <div className="community-layout">
        <div className="community-copy">
          <h2 id="community-title">
            {copy.title[0]}
            {locale === "zh-CN" || locale === "ja" ? null : " "}
            <span className="home-section-accent">{copy.title[1]}</span>
          </h2>
          <p aria-live="polite" aria-atomic="true">
            {selected ? `${selected.name} · ${notes[selected.id]}` : copy.description}
          </p>
          {/* Native fragment navigation highlights the credit and moves keyboard focus to it. */}
          <a className="community-link" href={selected ? `${href}#${selected.id}` : href}>
            {selected ? copy.projectLink : copy.link}
            <Stroke d={D.arrowRight} size={18} width={2} />
          </a>
        </div>
        <div className="community-keyboard">
          <div className="community-keys" role="group" aria-label={copy.link}>
            {keys.map((id) => {
              if (id === "bottega") {
                return (
                  <button
                    key={id}
                    className="community-space"
                    type="button"
                    aria-label={copy.reset}
                    onClick={() => setSelected(null)}
                  >
                    <span className="community-key-face">
                      <BottegaWordmark decorative />
                    </span>
                  </button>
                );
              }
              const project = byId.get(id);
              if (!project) return null;
              const pressed = selected?.id === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-label={project.name}
                  aria-pressed={pressed}
                  onClick={() => setSelected(pressed ? null : project)}
                >
                  <span className="community-key-face">
                    <ProjectMark project={project} />
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
