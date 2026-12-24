/**
 * [INPUT]: Design mode/style values, project ./DESIGN.md status, and a client message resolver.
 * [OUTPUT]: Client-only translatable Design copy tables and compact chip/mode/style formatters.
 * [POS]: Keeps translatable client UI copy separated from server-imported designOptions.ts per docs/internals/i18n.md.
 * [PROTOCOL]: Update this header when making changes.
 */

import type {
  BottegaDesignMode,
  BottegaDesignOptions,
  BottegaDesignStyle,
} from "@t3tools/contracts/bottega";
import { msg } from "gt-i18n";
import {
  BOTTEGA_DESIGN_PRESET_META,
  DEFAULT_BOTTEGA_DESIGN_MODE,
  defaultBottegaDesignStyle,
  resolveBottegaDesignOptions,
} from "./designOptions.ts";

export type DesignOptionsMessageResolver = (message: string) => string;

export interface BottegaDesignModeMeta {
  readonly id: BottegaDesignMode;
  readonly label: string;
  readonly subtitle: string;
}

export const BOTTEGA_DESIGN_MODE_LIST: ReadonlyArray<BottegaDesignModeMeta> = [
  {
    id: "auto",
    label: msg("Auto"),
    subtitle: msg("Flows as journey · Single screen as 3 options"),
  },
  {
    id: "ui-journey",
    label: msg("UI Journey"),
    subtitle: msg("Main path + branch & edge-state prototype"),
  },
  {
    id: "options",
    label: msg("3 Options"),
    subtitle: msg("Side-by-side directions · Comment to pick"),
  },
];

export const BOTTEGA_DESIGN_MODE_META: Readonly<Record<BottegaDesignMode, BottegaDesignModeMeta>> =
  Object.fromEntries(BOTTEGA_DESIGN_MODE_LIST.map((entry) => [entry.id, entry])) as Readonly<
    Record<BottegaDesignMode, BottegaDesignModeMeta>
  >;

export const BOTTEGA_DESIGN_COPY = {
  chipBase: msg("Design"),
  modeHeading: msg("Mode"),
  styleHeading: msg("Style"),
  builtinPresetsHeading: msg("Built-in presets"),
  projectPresetLabel: msg("Project preset"),
  projectPresetNotFound: msg("Not found"),
  noneLabel: msg("None"),
  noneSubtitle: msg("Freeform"),
  configureAriaLabel: msg("Configure Design options"),
} as const;

export function formatBottegaDesignModeLabel(
  mode: BottegaDesignMode,
  translate: DesignOptionsMessageResolver = (value) => value,
): string {
  return translate(BOTTEGA_DESIGN_MODE_META[mode].label);
}

export function formatBottegaDesignStyleSummary(
  style: BottegaDesignStyle,
  translate: DesignOptionsMessageResolver = (value) => value,
): string {
  if (style === "project") return "DESIGN.md";
  if (style === "none") return translate(BOTTEGA_DESIGN_COPY.noneLabel);
  return BOTTEGA_DESIGN_PRESET_META[style].label;
}

/**
 * Formats the composer or sent-message Design chip label.
 * Pass `hasProjectDesignFile` in the live composer or `undefined` in sent history.
 */
export function formatBottegaDesignChipLabel(
  options: BottegaDesignOptions | undefined,
  hasProjectDesignFile: boolean | undefined,
  translate: DesignOptionsMessageResolver = (value) => value,
): string {
  const base = translate(BOTTEGA_DESIGN_COPY.chipBase);
  const parts: string[] = [base];
  if (hasProjectDesignFile !== undefined) {
    const resolved = resolveBottegaDesignOptions(options, hasProjectDesignFile);
    if (resolved.mode !== DEFAULT_BOTTEGA_DESIGN_MODE) {
      parts.push(formatBottegaDesignModeLabel(resolved.mode, translate));
    }
    if (resolved.style !== defaultBottegaDesignStyle(hasProjectDesignFile)) {
      parts.push(formatBottegaDesignStyleSummary(resolved.style, translate));
    }
    return parts.join(" · ");
  }
  if (options?.mode && options.mode !== DEFAULT_BOTTEGA_DESIGN_MODE) {
    parts.push(formatBottegaDesignModeLabel(options.mode, translate));
  }
  if (options?.style && options.style !== "project") {
    parts.push(formatBottegaDesignStyleSummary(options.style, translate));
  }
  return parts.join(" · ");
}
