/**
 * [INPUT]: Bottega's light and dark palettes, type stacks, and layout scales.
 * [OUTPUT]: Shared design tokens and default font names for the shell, App runtime stylesheet, and color placeholder fill.
 * [POS]: The one source of Bottega colors; themeColors.ts derives every theme role from it.
 * [PROTOCOL]: Update this header when making changes.
 */

// shadcn Neutral. Hex only: themeColors.ts mixes these in sRGB the way index.css does.
// bg-subtle is the sidebar; bg-muted fills hovers, muted controls, and the user's turn.
// island-* paints toasts, a dark surface on both appearances. sky-* tints the onboarding sky.
export const BOTTEGA_COLORS = {
  light: {
    bg: "#ffffff",
    "bg-subtle": "#fafafa",
    "bg-elevated": "#ffffff",
    "bg-muted": "#f5f5f5",
    "bg-selected": "#efefef",
    fg: "#0a0a0a",
    "fg-muted": "#6b6b6b",
    border: "#e5e5e5",
    accent: "#171717",
    "accent-fg": "#fafafa",
    danger: "#c10007",
    success: "#007a55",
    warning: "#bb4d00",
    "island-bg": "#171717",
    "island-subtle": "#262626",
    "island-border": "#2e2e2e",
    "island-fg": "#fafafa",
    "island-fg-muted": "#a1a1a1",
    "island-accent": "#e5e5e5",
    "island-accent-fg": "#171717",
    "island-danger": "#ff6467",
    "sky-1": "#808080",
    "sky-2": "#606060",
    "sky-3": "#a0a0a0",
    "sky-core": "#171717",
  },
  dark: {
    bg: "#0a0a0a",
    "bg-subtle": "#171717",
    "bg-elevated": "#171717",
    "bg-muted": "#262626",
    "bg-selected": "#2e2e2e",
    fg: "#fafafa",
    "fg-muted": "#a1a1a1",
    border: "#262626",
    accent: "#e5e5e5",
    "accent-fg": "#171717",
    danger: "#ff6467",
    success: "#00d492",
    warning: "#ffb900",
    "island-bg": "#262626",
    "island-subtle": "#333333",
    "island-border": "#3a3a3a",
    "island-fg": "#fafafa",
    "island-fg-muted": "#a1a1a1",
    "island-accent": "#e5e5e5",
    "island-accent-fg": "#171717",
    "island-danger": "#ff6467",
    "sky-1": "#969696",
    "sky-2": "#787878",
    "sky-3": "#bebebe",
    "sky-core": "#f5f5f5",
  },
} as const;

export type BottegaPalette = (typeof BOTTEGA_COLORS)["light"];

/** Fills index.html's `%BOTTEGA_LIGHT_BG_SUBTLE%`-style placeholders, which paint before any stylesheet loads. */
export function fillBottegaColorPlaceholders(text: string): string {
  return text.replace(
    /%BOTTEGA_(LIGHT|DARK)_([A-Z_]+)%/g,
    (placeholder, mode: string, role: string) => {
      const palette: Readonly<Record<string, string>> =
        BOTTEGA_COLORS[mode === "DARK" ? "dark" : "light"];
      const color = palette[role.toLowerCase().replaceAll("_", "-")];
      if (color === undefined) throw new Error(`Unknown Bottega color placeholder ${placeholder}`);
      return color;
    },
  );
}

export const BOTTEGA_DEFAULT_FONTS = {
  interface: "Katagami Round",
  mono: "Geist Mono",
} as const;

export const BOTTEGA_TYPE = {
  "font-sans": `"${BOTTEGA_DEFAULT_FONTS.interface}", "Avenir Next", "Segoe UI", system-ui, sans-serif`,
  "font-mono": `"${BOTTEGA_DEFAULT_FONTS.mono}", ui-monospace, "SF Mono", Menlo, Consolas, monospace`,
  "text-sm": "0.875rem",
  "text-md": "1rem",
  "text-lg": "1.125rem",
  "text-xl": "1.25rem",
} as const;

export const BOTTEGA_RADII = {
  "radius-sm": "0.375rem",
  "radius-md": "0.5rem",
  "radius-lg": "0.875rem",
} as const;
