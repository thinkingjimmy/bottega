/**
 * [INPUT]: Open Artifact type IDs, localized labels, and shared visual geometry.
 * [OUTPUT]: Creation menu groups, palettes, and type icons for Base and all 8 Open Artifact types.
 * [POS]: Shared visual tokens for the Space main page, Apps directory cover, detail page, and sidebar items.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { OpenArtifactTypeId } from "@t3tools/contracts";
import { msg, type Msg } from "gt-react";
import type { SVGProps } from "react";
import { cn } from "~/lib/utils";

export type SpaceCreationTypeId = "base" | OpenArtifactTypeId;

export const SPACE_CREATION_GROUPS = [
  ["docs", "slides", "sheets", "base"],
  ["design", "design-system", "whiteboard", "data", "motion"],
] as const satisfies readonly (readonly SpaceCreationTypeId[])[];

export const SPACE_TYPE_META = {
  base: {
    label: msg("Base"),
    washClass: "bg-[#d8e5ff] text-[#1d4298] dark:bg-[#1f2e4f] dark:text-[#a9c7ff]",
    previewBgClass: "bg-[#edf3ff] dark:bg-[#172033]",
    barStrong: "#345fbc",
    barSoft: "#93b4f5",
    iconColor: "#345fbc",
  },
  docs: {
    label: msg("Docs"),
    washClass: "bg-[#cce3fd] text-[#1757ac] dark:bg-[#1b2c44] dark:text-[#93c5fd]",
    previewBgClass: "bg-[#edf6ff] dark:bg-[#162233]",
    barStrong: "#3f8ef0",
    barSoft: "#93c5fd",
    iconColor: "#3f8ef0",
  },
  slides: {
    label: msg("Slides"),
    washClass: "bg-[#f7d9ca] text-[#903710] dark:bg-[#3f2318] dark:text-[#fdb897]",
    previewBgClass: "bg-[#fdf0ea] dark:bg-[#2d1c15]",
    barStrong: "#e8703a",
    barSoft: "#f6b18f",
    iconColor: "#e8703a",
  },
  sheets: {
    label: msg("Sheets"),
    washClass: "bg-[#caecc8] text-[#016c0f] dark:bg-[#16331b] dark:text-[#86efac]",
    previewBgClass: "bg-[#eef9ed] dark:bg-[#15281a]",
    barStrong: "#3d9e3a",
    barSoft: "#86efac",
    iconColor: "#3d9e3a",
  },
  design: {
    label: msg("Design"),
    washClass: "bg-[#e4deff] text-[#5437b8] dark:bg-[#2a204d] dark:text-[#c4b5fd]",
    previewBgClass: "bg-[#f4f1ff] dark:bg-[#211c36]",
    barStrong: "#7a5cf0",
    barSoft: "#c4b5fd",
    iconColor: "#7a5cf0",
  },
  data: {
    label: msg("Data"),
    washClass: "bg-[#fbd4d4] text-[#a42528] dark:bg-[#411c1e] dark:text-[#fca5a5]",
    previewBgClass: "bg-[#fdf0f0] dark:bg-[#2f1719]",
    barStrong: "#e5484d",
    barSoft: "#fca5a5",
    iconColor: "#e5484d",
  },
  whiteboard: {
    label: msg("Whiteboard"),
    washClass: "bg-[#fbd6e5] text-[#902552] dark:bg-[#421d31] dark:text-[#f9a8d4]",
    previewBgClass: "bg-[#fdf0f6] dark:bg-[#2d1825]",
    barStrong: "#d6409f",
    barSoft: "#f4a8d2",
    iconColor: "#d6409f",
  },
  motion: {
    label: msg({ context: "animated artifact type" })`Motion`,
    washClass: "bg-[#bfeee5] text-[#006458] dark:bg-[#123632] dark:text-[#5eead4]",
    previewBgClass: "bg-[#eafaf7] dark:bg-[#112926]",
    barStrong: "#14a38b",
    barSoft: "#5eead4",
    iconColor: "#14a38b",
  },
  "design-system": {
    label: msg("Design System"),
    washClass: "bg-[#fbe6bd] text-[#865400] dark:bg-[#3d2c12] dark:text-[#fcd34d]",
    previewBgClass: "bg-[#fdf7ea] dark:bg-[#2b2111]",
    barStrong: "#c79a1b",
    barSoft: "#fcd34d",
    iconColor: "#c79a1b",
  },
} satisfies Record<
  SpaceCreationTypeId,
  {
    readonly label: string | Msg;
    readonly washClass: string;
    readonly previewBgClass: string;
    readonly barStrong: string;
    readonly barSoft: string;
    readonly iconColor: string;
  }
>;

export const spaceListingAppearance = {
  icon: "border-[#254ba3] bg-[#2d55b2]",
  action: "[--primary:#2d55b2] [--primary-foreground:#fff]",
} as const;

export function SpaceGlyph(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      <rect x="3" y="3" width="7" height="7" rx="1.6" />
      <rect x="14" y="3" width="7" height="7" rx="1.6" />
      <rect x="3" y="14" width="7" height="7" rx="1.6" />
      <circle cx="17.5" cy="17.5" r="3.6" />
    </svg>
  );
}

export function SpaceTypeIcon({
  type,
  className,
  strokeWidth = 1.6,
  tinted = false,
}: {
  type: SpaceCreationTypeId;
  className?: string;
  strokeWidth?: number;
  tinted?: boolean;
}) {
  const style = tinted ? { color: SPACE_TYPE_META[type].iconColor } : undefined;
  const common = {
    "aria-hidden": true as const,
    viewBox: "0 0 20 20",
    fill: "none",
    stroke: "currentColor",
    strokeWidth,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    className: cn("shrink-0", className),
    style,
  };
  switch (type) {
    case "base":
      return (
        <svg {...common}>
          <ellipse cx="10" cy="4.75" rx="6.5" ry="2.5" />
          <path d="M3.5 4.75v10.5c0 1.38 2.91 2.5 6.5 2.5s6.5-1.12 6.5-2.5V4.75" />
          <path d="M3.5 10c0 1.38 2.91 2.5 6.5 2.5s6.5-1.12 6.5-2.5" />
        </svg>
      );
    case "docs":
      return (
        <svg {...common}>
          <path d="M6 2.25h5.6c.4 0 .78.16 1.06.44l3.65 3.65c.28.28.44.66.44 1.06v7.85A2.75 2.75 0 0 1 14 18H6a2.75 2.75 0 0 1-2.75-2.75V5A2.75 2.75 0 0 1 6 2.25Z" />
          <path d="M12 2.4v2.85a2 2 0 0 0 2 2h2.6" />
        </svg>
      );
    case "slides":
      return (
        <svg {...common}>
          <path d="M1.25 2.75h17.5M2.75 2.75v8.75A2.25 2.25 0 0 0 5 13.75h10a2.25 2.25 0 0 0 2.25-2.25V2.75M10 13.75l-3 4M10 13.75l3 4" />
        </svg>
      );
    case "sheets":
      return (
        <svg {...common}>
          <rect x="2.25" y="2.25" width="15.5" height="15.5" rx="3" />
          <path d="M2.25 7.5h15.5M2.25 12.5h15.5M7 2.25v15.5" />
        </svg>
      );
    case "design":
      return (
        <svg {...common}>
          <path d="M10 2.25c-4.75 0-8.5 3.3-8.5 7.6 0 4.5 3.55 8.15 8.2 8.15 3.1 0 5.55-1.25 5.55-3.4 0-1.25-1.15-1.75-1.15-2.8 0-1.2 1.05-1.6 2.25-2.2 1.3-.65 2.15-1.5 2.15-3C18.5 3.95 14.6 2.25 10 2.25Z" />
          <circle cx="8" cy="6.6" r="1.35" fill="currentColor" stroke="none" />
          <circle cx="12.4" cy="6.9" r="1.35" fill="currentColor" stroke="none" />
          <circle cx="5.2" cy="10.3" r="1.35" fill="currentColor" stroke="none" />
        </svg>
      );
    case "data":
      return (
        <svg {...common}>
          <path d="M1.75 16.25V11.5c0-.97.78-1.75 1.75-1.75H7V4c0-.97.78-1.75 1.75-1.75h2c.97 0 1.75.78 1.75 1.75v2.25h3.75c.97 0 1.75.78 1.75 1.75v8.25c0 .97-.78 1.75-1.75 1.75H3.5c-.97 0-1.75-.78-1.75-1.75Z" />
          <path d="M7 9.75V18M12.5 6.25V18" />
        </svg>
      );
    case "whiteboard":
      return (
        <svg {...common}>
          <path d="M11.52 8.25A5 5 0 1 0 8.25 11.52" />
          <rect x="8.25" y="8.25" width="10" height="10" rx="2.25" />
        </svg>
      );
    case "motion":
      return (
        <svg {...common}>
          <path d="M3.75 6.6h2M1.5 10H5M3.75 13.4h2" />
          <circle cx="13.75" cy="10" r="4.75" />
        </svg>
      );
    case "design-system":
      return (
        <svg {...common}>
          <rect x="2.25" y="2.25" width="6.75" height="6.75" rx="1.75" />
          <circle cx="14.4" cy="5.6" r="3.4" />
          <circle cx="5.6" cy="14.4" r="3.4" />
          <rect x="11" y="11" width="6.75" height="6.75" rx="1.75" />
        </svg>
      );
  }
}

export function SpaceTileDoodle({ type }: { type: SpaceCreationTypeId }) {
  const common = {
    "aria-hidden": true as const,
    viewBox: "0 0 140 100",
    preserveAspectRatio: "xMidYMid slice",
    className:
      type === "base"
        ? "pointer-events-none absolute inset-0 size-full opacity-15"
        : "pointer-events-none absolute inset-0 size-full opacity-14",
  };
  switch (type) {
    case "base":
      return (
        <svg {...common}>
          <g
            fill="none"
            stroke="currentColor"
            strokeWidth="7"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <rect x="-8" y="16" width="52" height="32" rx="8" />
            <rect x="-8" y="60" width="52" height="32" rx="8" />
            <rect x="56" y="16" width="52" height="46" rx="8" />
            <rect x="56" y="74" width="52" height="28" rx="8" />
            <rect x="120" y="28" width="36" height="40" rx="8" />
          </g>
        </svg>
      );
    case "docs":
      return (
        <svg {...common}>
          <path
            d="M12 28c5 14 10 27 15 38 7-10 14-21 20-31 4 9 8 19 11 28M84 74c9-10 18-20 27-30 4 11 7 23 11 34 6-8 12-15 20-23"
            fill="none"
            stroke="currentColor"
            strokeWidth="7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case "slides":
      return (
        <svg {...common}>
          <g
            fill="none"
            stroke="currentColor"
            strokeWidth="7"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <rect x="-14" y="45" width="107" height="72" rx="11" />
            <rect x="4" y="66" width="116" height="52" rx="11" />
            <path d="M17 86h55" />
          </g>
        </svg>
      );
    case "sheets":
      return (
        <svg {...common}>
          <path
            d="M9 -6v94M51 -6v94M90 -6v94M-6 23h122M-6 57h122"
            fill="none"
            stroke="currentColor"
            strokeWidth="7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case "design":
      return (
        <svg {...common}>
          <g fill="none" stroke="currentColor" strokeWidth="7">
            <rect x="15" y="18" width="106" height="64" />
            <rect x="8" y="11" width="14" height="14" rx="2" />
            <rect x="114" y="11" width="14" height="14" rx="2" />
            <rect x="8" y="75" width="14" height="14" rx="2" />
            <rect x="114" y="75" width="14" height="14" rx="2" />
          </g>
        </svg>
      );
    case "data":
      return (
        <svg {...common}>
          <path
            d="M38 94v20M70 81v33M101 67v47M132 48v66"
            fill="none"
            stroke="currentColor"
            strokeWidth="11"
            strokeLinecap="round"
          />
        </svg>
      );
    case "whiteboard":
      return (
        <svg {...common}>
          <g
            fill="none"
            stroke="currentColor"
            strokeWidth="7"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <rect x="-12" y="60" width="46" height="31" rx="7" />
            <path d="M36 81c22-3 42-12 62-36 8-10 16-19 25-25M104 25l20-6 2 26" />
          </g>
        </svg>
      );
    case "motion":
      return (
        <svg {...common}>
          <path
            d="M19 44c13-4 26-5 38-4 14 1 23 13 34 15 16 3 33-5 49-4M19 68c13 1 26 3 38 5 16 3 26 13 42 14 15 1 28-6 41-7"
            fill="none"
            stroke="currentColor"
            strokeWidth="7"
            strokeLinecap="round"
          />
        </svg>
      );
    case "design-system":
      return (
        <svg {...common}>
          <g fill="none" stroke="currentColor" strokeWidth="7">
            <circle cx="20" cy="22" r="13" />
            <rect x="98" y="6" width="32" height="26" rx="6" />
            <rect x="8" y="66" width="34" height="28" rx="6" />
            <circle cx="118" cy="76" r="15" />
          </g>
        </svg>
      );
  }
}
