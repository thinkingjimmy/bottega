"use client";

/**
 * [INPUT]: Localized homepage credits, website project marks and the current locale.
 * [OUTPUT]: Selectable project stickers, the corresponding credits link and a Bottega reset button.
 * [POS]: Homepage open-source credits section between FaqSection and DownloadSection.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useId, useState, type CSSProperties } from "react";
import type { SiteCatalog } from "@/lib/i18n";
import { localizedPath, type Locale } from "@/lib/i18n/locale";
import { D, Stroke } from "../icons";
import { FEATURED_PROJECTS, LIBRARIES, ProjectMark } from "../project-credits";

const projects = [...FEATURED_PROJECTS, ...LIBRARIES];
type Project = (typeof projects)[number];
const byId = new Map(projects.map((project) => [project.id, project]));

// The same reading order wraps into 9 + 8 stickers or 4 + 5 + 4 + 4 on narrow screens.
const stickers: readonly [
  id: Project["id"],
  tilt: number,
  offset: number,
  tint: string,
  ink?: string,
][] = [
  ["t3code", -10, 6, "#151519"],
  ["react", 7, -7, "#e0f6ff", "#03add3"],
  ["open-artifact", -5, 3, "#f3f7fe"],
  ["nodejs", 9, -5, "#49913d"],
  ["zustand", -6, -3, "#ffdd93"],
  ["lucide", 6, 7, "#fa5151"],
  ["electron", -9, -5, "#e0f3f7", "#338796"],
  ["playwright", 5, 5, "#e7f6ee"],
  ["expo", -8, 0, "#151519"],
  ["sqlite", 9, -2, "#d7ebff", "#1972a2"],
  ["effect", -5, -7, "#151519"],
  ["tanstack", 6, 3, "#f5f2de"],
  ["echarts", -9, -4, "#ffe7ed", "#b02e48"],
  ["tailwind", 7, 6, "#09b9d9"],
  ["tiptap", -5, -4, "#f1f2f6"],
  ["maplibre", 8, 3, "#dce9ff", "#336ac8"],
  ["pdfjs", -6, -6, "#f1f2f4"],
];

function Heart() {
  const gradient = useId();
  const blur = useId();
  return (
    <svg className="community-heart" viewBox="0 0 108 100" fill="none" aria-hidden="true">
      <defs>
        <radialGradient id={gradient} cx=".32" cy=".26" r=".82">
          <stop stopColor="#ff8274" />
          <stop offset=".45" stopColor="#ff4845" />
          <stop offset=".8" stopColor="#df282a" />
          <stop offset="1" stopColor="#b81828" />
        </radialGradient>
        <filter id={blur}>
          <feGaussianBlur stdDeviation="2.9" />
        </filter>
      </defs>
      <path
        d="M81 17Q83 13 88 9M91 25L102 19M94 34Q100 33 104 34"
        stroke="#ff6354"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <g transform="rotate(12 49 50)" strokeLinecap="round" strokeWidth="6">
        <path
          fill={`url(#${gradient})`}
          d="M48 91C41 91 5 64 5 38C5 14 29 4 45 19Q48 22 51 19C70 3 93 16 91 40C89 65 56 91 48 91Z"
        />
        <path
          d="M13 35C15 21 26 18 34 22M59 23Q71 15 81 27"
          stroke="#ffc3b7"
          opacity=".82"
          filter={`url(#${blur})`}
        />
        <path
          d="M16 58Q36 81 47 84Q55 84 78 61"
          stroke="#9c0c1c"
          opacity=".27"
          filter={`url(#${blur})`}
        />
      </g>
    </svg>
  );
}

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
        <div className="community-heading">
          <button
            className="community-reset"
            type="button"
            aria-label={copy.reset}
            disabled={!selected}
            onClick={() => setSelected(null)}
          >
            <svg viewBox="0 0 108 100" fill="none" aria-hidden="true">
              <path
                d="M16 8C18 19 19 20 29 22C19 24 18 25 16 36C14 25 13 24 3 22C13 20 14 19 16 8Z"
                fill="#ffb51c"
              />
              <path
                d="M34 0C35 6 36 7 42 8C36 9 35 10 34 16C33 10 32 9 26 8C32 7 33 6 34 0Z"
                fill="#ffcf48"
              />
              <path d="M7 35Q8.4 39.9 13 41Q8 42 7 47Q6 42 1 41Q6 40 7 35Z" fill="#f59919" />
            </svg>
          </button>
          <h2 id="community-title">
            {copy.title[0]}
            {locale === "zh-CN" || locale === "ja" ? null : " "}
            <span className="home-section-accent">{copy.title[1]}</span>
          </h2>
          <Heart />
        </div>
        <div className="community-stickers" role="group" aria-label={copy.link}>
          {stickers.map(([id, tilt, offset, tint, ink]) => {
            const project = byId.get(id);
            if (!project) return null;
            const pressed = selected?.id === id;
            return (
              <button
                key={id}
                type="button"
                aria-label={project.name}
                aria-pressed={pressed}
                style={
                  {
                    "--tilt": `${tilt}deg`,
                    "--offset": `${offset}px`,
                    "--sticker-tint": tint,
                    "--sticker-ink": ink,
                  } as CSSProperties
                }
                onClick={() => setSelected(pressed ? null : project)}
              >
                <ProjectMark project={project} />
              </button>
            );
          })}
        </div>
        <p aria-live="polite" aria-atomic="true">
          {selected ? `${selected.name} · ${notes[selected.id]}` : copy.description}
        </p>
        {/* Native fragment navigation highlights the credit and moves keyboard focus to it. */}
        <a className="community-link" href={selected ? `${href}#${selected.id}` : href}>
          {selected ? copy.projectLink : copy.link}
          <Stroke d={D.arrowRight} size={18} width={2} />
        </a>
      </div>
    </section>
  );
}
