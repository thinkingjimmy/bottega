/**
 * [INPUT]: BOTTEGA_COLORS from theme.ts; the ThemeColors role list from themePalettes.ts.
 * [OUTPUT]: BOTTEGA_THEME_COLORS — every theme role of the default Bottega theme, per appearance.
 * [POS]: Derives roles with the same sRGB mixes as apps/web/src/index.css, so mobile, HTML renders, and theme tools match the shell.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ThemeAppearance, ThemeColors } from "../themePalettes.ts";
import { BOTTEGA_COLORS } from "./theme.ts";

function channels(hex: string): ReadonlyArray<number> {
  return [1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16));
}

/** `color-mix(in srgb, a weight, b)` for opaque hex colors. */
function mix(a: string, b: string, weight: number): string {
  const right = channels(b);
  return `#${channels(a)
    .map((channel, index) =>
      Math.round(channel * weight + right[index]! * (1 - weight))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

// Find-in-page highlights stay yellow on every palette.
const SEARCH_MATCH = {
  light: {
    searchMatchBackground: "#ffde8b",
    searchMatchForeground: "#21180a",
    searchMatchActiveBackground: "#eea52b",
    searchMatchActiveForeground: "#21180a",
  },
  dark: {
    searchMatchBackground: "#8c6c1f",
    searchMatchForeground: "#f5f5f5",
    searchMatchActiveBackground: "#eea52b",
    searchMatchActiveForeground: "#21180a",
  },
} as const;

// The terminal keeps index.css's blue-gray cursor; Ghostty needs a literal selection color.
const TERMINAL = {
  light: { cursor: "#26384e", selection: "#253f63", selectionWeight: 0.2 },
  dark: { cursor: "#b4cbff", selection: "#b4cbff", selectionWeight: 0.25 },
} as const;

function bottegaThemeColors(appearance: ThemeAppearance): ThemeColors {
  const p = BOTTEGA_COLORS[appearance];
  const statusMix = appearance === "dark" ? 0.16 : 0.08;
  const hover = p["bg-muted"];
  const terminal = TERMINAL[appearance];
  return {
    canvas: p.bg,
    chrome: p.bg,
    toolbar: p.bg,
    toolbarForeground: p.fg,
    toolbarBorder: p.border,
    toolbarControl: p["bg-elevated"],
    toolbarControlForeground: p.fg,
    toolbarControlHover: hover,
    surface: p["bg-elevated"],
    surfaceRaised: p["bg-elevated"],
    surfaceOverlay: p["bg-elevated"],
    text: p.fg,
    textMuted: p["fg-muted"],
    border: p.border,
    input: mix(p.border, p["fg-muted"], 0.82),
    focus: p.accent,
    accent: p.accent,
    accentForeground: p["accent-fg"],
    secondary: p["bg-muted"],
    secondaryForeground: p.fg,
    muted: p["bg-muted"],
    mutedForeground: p["fg-muted"],
    placeholder: p["fg-muted"],
    secondaryLabel: p["fg-muted"],
    iconMuted: p["fg-muted"],
    error: p.danger,
    errorForeground: p.danger,
    errorSurface: mix(p.danger, p.bg, statusMix),
    warning: p.warning,
    warningForeground: p.warning,
    warningSurface: mix(p.warning, p.bg, statusMix),
    update: p.accent,
    updateForeground: p.accent,
    updateSurface: mix(p.accent, p.bg, 0.1),
    accentSurface: hover,
    accentSurfaceForeground: p.fg,
    messageSurface: p["bg-muted"],
    messageForeground: p.fg,
    messageAction: p.accent,
    messageActionForeground: p["accent-fg"],
    messageActionHover: mix(p.accent, p.bg, 0.9),
    codeBackground: mix(p["bg-elevated"], p.bg, 0.9),
    codeForeground: p.fg,
    ...SEARCH_MATCH[appearance],
    sidebar: p["bg-subtle"],
    sidebarForeground: p.fg,
    sidebarMutedForeground: p["fg-muted"],
    sidebarControlSurface: hover,
    sidebarRowHover: hover,
    sidebarRowActive: p["bg-selected"],
    sidebarRowSelected: p["bg-selected"],
    sidebarBorder: p.border,
    terminalBackground: p.bg,
    terminalForeground: p.fg,
    terminalCursor: terminal.cursor,
    terminalSelection: mix(terminal.selection, p.bg, terminal.selectionWeight),
    terminalScrollbar: p.border,
    terminalScrollbarHover: mix(p["fg-muted"], p.border, 0.5),
  };
}

export const BOTTEGA_THEME_COLORS: Readonly<Record<ThemeAppearance, ThemeColors>> = {
  light: bottegaThemeColors("light"),
  dark: bottegaThemeColors("dark"),
};
