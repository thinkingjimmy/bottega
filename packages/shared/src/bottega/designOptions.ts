/**
 * [INPUT]: Design mode/style contract types and project ./DESIGN.md availability.
 * [OUTPUT]: Server-safe preset metadata, swatch tokens, default resolution, wire serialization, and option updates.
 * [POS]: Shared non-translatable core for Bottega Design mode and style presets across Server, Web, Desktop, and Mobile.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  BOTTEGA_DESIGN_BUILTIN_STYLES,
  type BottegaDesignBuiltinStyle,
  type BottegaDesignMode,
  type BottegaDesignOptions,
  type BottegaDesignStyle,
} from "@t3tools/contracts/bottega";

export const DEFAULT_BOTTEGA_DESIGN_MODE: BottegaDesignMode = "auto";
export const PROJECT_DESIGN_FILENAME = "./DESIGN.md";

export interface BottegaDesignPresetMeta {
  readonly id: BottegaDesignBuiltinStyle;
  readonly label: string;
  readonly ground: string;
  readonly accent: string;
}

export const BOTTEGA_DESIGN_PRESET_LIST: ReadonlyArray<BottegaDesignPresetMeta> = [
  { id: "linear", label: "Linear", ground: "#08090a", accent: "#5e6ad2" },
  { id: "apple", label: "Apple", ground: "#f5f5f7", accent: "#0071e3" },
  { id: "stripe", label: "Stripe", ground: "#f6f9fc", accent: "#635bff" },
  { id: "claude", label: "Claude", ground: "#faf9f5", accent: "#c96442" },
  { id: "notion", label: "Notion", ground: "#f7f6f3", accent: "#2383e2" },
  { id: "airbnb", label: "Airbnb", ground: "#ffffff", accent: "#ff385c" },
];

export const BOTTEGA_DESIGN_PRESET_META: Readonly<
  Record<BottegaDesignBuiltinStyle, BottegaDesignPresetMeta>
> = Object.fromEntries(BOTTEGA_DESIGN_PRESET_LIST.map((entry) => [entry.id, entry])) as Readonly<
  Record<BottegaDesignBuiltinStyle, BottegaDesignPresetMeta>
>;

const BUILTIN_STYLE_SET = new Set<string>(BOTTEGA_DESIGN_BUILTIN_STYLES);

export function isBottegaDesignBuiltinStyle(
  style: string | undefined,
): style is BottegaDesignBuiltinStyle {
  return style !== undefined && BUILTIN_STYLE_SET.has(style);
}

export function defaultBottegaDesignStyle(hasProjectDesignFile: boolean): BottegaDesignStyle {
  return hasProjectDesignFile ? "project" : "none";
}

export interface ResolvedBottegaDesignOptions {
  readonly mode: BottegaDesignMode;
  readonly style: BottegaDesignStyle;
}

export function resolveBottegaDesignOptions(
  options: BottegaDesignOptions | undefined,
  hasProjectDesignFile: boolean,
): ResolvedBottegaDesignOptions {
  const mode = options?.mode ?? DEFAULT_BOTTEGA_DESIGN_MODE;
  const fallbackStyle = defaultBottegaDesignStyle(hasProjectDesignFile);
  const rawStyle = options?.style;
  if (rawStyle === undefined) {
    return { mode, style: fallbackStyle };
  }
  if (rawStyle === "project" && !hasProjectDesignFile) {
    return { mode, style: "none" };
  }
  return { mode, style: rawStyle };
}

/**
 * Produces the wire `designOptions` payload.
 * Reserves omitted `style` strictly for automatic `./DESIGN.md` detection so explicit `"none"`
 * selections survive pending/failed probes and Personal Space draft adoption.
 */
export function serializeBottegaDesignOptions(
  options: BottegaDesignOptions | null | undefined,
): BottegaDesignOptions | undefined {
  if (!options) return undefined;
  const keepMode = options.mode !== undefined && options.mode !== DEFAULT_BOTTEGA_DESIGN_MODE;
  const keepStyle = options.style !== undefined;
  const keepArtifactId = options.artifactId !== undefined;
  const keepDesignSystemId = options.designSystemId !== undefined;
  if (!keepMode && !keepStyle && !keepArtifactId && !keepDesignSystemId) return undefined;
  return {
    ...(keepMode ? { mode: options.mode } : {}),
    ...(keepStyle ? { style: options.style } : {}),
    ...(keepArtifactId ? { artifactId: options.artifactId } : {}),
    ...(keepDesignSystemId ? { designSystemId: options.designSystemId } : {}),
  };
}

/**
 * Updates the selected Design mode while preserving explicit style, target artifact ID, and Design System ID.
 * Returns `undefined` when all fields revert to automatic defaults.
 */
export function updateBottegaDesignMode(
  current: BottegaDesignOptions | null | undefined,
  nextMode: BottegaDesignMode,
  hasProjectDesignFile: boolean,
): BottegaDesignOptions | undefined {
  const keptStyle =
    current?.style !== undefined && !(current.style === "project" && !hasProjectDesignFile)
      ? current.style
      : undefined;
  const keepMode = nextMode !== DEFAULT_BOTTEGA_DESIGN_MODE;
  const artifactId = current?.artifactId;
  const designSystemId = current?.designSystemId;
  if (
    !keepMode &&
    keptStyle === undefined &&
    artifactId === undefined &&
    designSystemId === undefined
  ) {
    return undefined;
  }
  return {
    ...(keepMode ? { mode: nextMode } : {}),
    ...(keptStyle !== undefined ? { style: keptStyle } : {}),
    ...(artifactId !== undefined ? { artifactId } : {}),
    ...(designSystemId !== undefined ? { designSystemId } : {}),
  };
}

/**
 * Updates the selected Design style while preserving mode, target artifact ID, and Design System ID.
 * Ignores `"project"` when `./DESIGN.md` is unavailable, clears `"project"` back to automatic
 * default when `./DESIGN.md` exists, and preserves explicit `"none"` independently of probe state.
 */
export function updateBottegaDesignStyle(
  current: BottegaDesignOptions | null | undefined,
  nextStyle: BottegaDesignStyle,
  hasProjectDesignFile: boolean,
): BottegaDesignOptions | undefined {
  if (nextStyle === "project" && !hasProjectDesignFile) return current ?? undefined;
  const mode = current?.mode ?? DEFAULT_BOTTEGA_DESIGN_MODE;
  const keepMode = mode !== DEFAULT_BOTTEGA_DESIGN_MODE;
  const keepStyle = nextStyle !== "project";
  const artifactId = current?.artifactId;
  const designSystemId = current?.designSystemId;
  if (!keepMode && !keepStyle && artifactId === undefined && designSystemId === undefined) {
    return undefined;
  }
  return {
    ...(keepMode ? { mode } : {}),
    ...(keepStyle ? { style: nextStyle } : {}),
    ...(artifactId !== undefined ? { artifactId } : {}),
    ...(designSystemId !== undefined ? { designSystemId } : {}),
  };
}
