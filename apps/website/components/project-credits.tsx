/**
 * [INPUT]: Featured projects, Bottega dependencies, project-marks.svg and local artwork in public/thanks.
 * [OUTPUT]: Shared project names, repository links, fragment IDs and decorative marks.
 * [POS]: Server-rendered credits for Home and Special Thanks in every locale.
 * [PROTOCOL]: Update this header when making changes.
 */

import Image from "next/image";
import "@/app/styles/project-credits.css";
import { T3CodeMark } from "./icons";

export const FEATURED_PROJECTS = [
  { id: "t3code", name: "T3 Code", domain: "t3.codes", repo: "pingdotgg/t3code" },
  {
    id: "open-artifact",
    name: "Open Artifact",
    domain: "open-artifacts.ai",
    repo: "JimLiu/open-artifact",
    image: true,
  },
] as const;

export const LIBRARIES = [
  { id: "react", name: "React", repo: "react/react" },
  { id: "tanstack", name: "TanStack Table", repo: "TanStack/table", image: true },
  { id: "nodejs", name: "Node.js", repo: "nodejs/node" },
  { id: "tiptap", name: "Tiptap", repo: "ueberdosis/tiptap", image: true },
  { id: "echarts", name: "Apache ECharts", repo: "apache/echarts" },
  { id: "playwright", name: "Playwright", repo: "microsoft/playwright", image: true },
  { id: "electron", name: "Electron", repo: "electron/electron" },
  { id: "lucide", name: "Lucide", repo: "lucide-icons/lucide" },
  { id: "effect", name: "Effect", repo: "Effect-TS/effect" },
  { id: "sqlite", name: "SQLite", repo: "sqlite/sqlite" },
  { id: "zustand", name: "Zustand", repo: "pmndrs/zustand", image: true },
  { id: "expo", name: "Expo", repo: "expo/expo" },
  { id: "pdfjs", name: "PDF.js", repo: "mozilla/pdf.js", image: true },
  { id: "maplibre", name: "MapLibre GL JS", repo: "maplibre/maplibre-gl-js" },
  { id: "tailwind", name: "Tailwind CSS", repo: "tailwindlabs/tailwindcss" },
] as const;

type Project = (typeof FEATURED_PROJECTS)[number] | (typeof LIBRARIES)[number];

export function ProjectMark({ project }: { project: Project }) {
  return (
    <span className="project-mark" data-project={project.id} aria-hidden="true">
      {project.id === "t3code" ? (
        <T3CodeMark />
      ) : "image" in project ? (
        <Image src={`/thanks/${project.id}.png`} alt="" width={72} height={72} />
      ) : (
        <svg viewBox="0 0 24 24" fill="currentColor">
          <use href={`/project-marks.svg#${project.id}`} />
        </svg>
      )}
    </span>
  );
}
