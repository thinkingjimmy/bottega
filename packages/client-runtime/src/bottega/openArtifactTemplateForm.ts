/**
 * [INPUT]: Installed Open Artifact template manifests (`InstalledTemplateRecord`), app locale tags, and user-edited template form values.
 * [OUTPUT]: Shared platform-agnostic template i18n locale matching, F2-D primary/option input classification, initial value defaults, digest-update reconciliation, and submission payload normalization.
 * [POS]: Single source of truth shared by Web (`templateForm.logic.ts`) and Mobile (`spaceTemplateForm.logic.ts`) so form rules and tests live in one layer.
 * [PROTOCOL]: Update this header when making changes.
 */

import type {
  InstalledTemplateRecord,
  OpenArtifactTemplateI18n,
  OpenArtifactTemplateI18nLocale,
  OpenArtifactTemplateInputField,
} from "@t3tools/contracts/bottega";

export type TemplateInputValueMap = Readonly<Record<string, string | boolean>>;

const TRADITIONAL_ZH_SUBTAGS = new Set(["zh-hant", "zh-tw", "zh-hk", "zh-mo"]);

function normalizeLocaleTag(locale: string | null | undefined): string {
  return (locale ?? "").trim().toLowerCase().replaceAll("_", "-");
}

/**
 * Matches the active UI locale against a template manifest's `i18n` table, bridging Simplified
 * and Traditional Chinese aliases (`zh`, `zh-Hans`, `zh-CN`, `zh-Hant`, `zh-TW`) and base prefixes.
 */
export function resolveTemplateI18nLocale(
  i18n: OpenArtifactTemplateI18n | undefined,
  locale: string | null | undefined,
): OpenArtifactTemplateI18nLocale | null {
  if (!i18n) return null;
  const entries = Object.entries(i18n);
  if (entries.length === 0) return null;

  const normalized = normalizeLocaleTag(locale);
  if (normalized.length === 0) return null;

  const byLower = new Map<string, OpenArtifactTemplateI18nLocale>();
  for (const [key, value] of entries) {
    byLower.set(normalizeLocaleTag(key), value);
  }

  const exact = byLower.get(normalized);
  if (exact) return exact;

  if (normalized === "zh" || normalized.startsWith("zh-")) {
    const isTraditional = TRADITIONAL_ZH_SUBTAGS.has(normalized) || normalized.includes("-hant");
    const candidates = isTraditional
      ? ["zh-hant", "zh-tw", "zh-hk", "zh"]
      : ["zh-hans", "zh-cn", "zh", "zh-sg"];
    for (const candidate of candidates) {
      const hit = byLower.get(candidate);
      if (hit) return hit;
    }
  }

  const base = normalized.split("-")[0];
  if (base) {
    const baseHit = byLower.get(base);
    if (baseHit) return baseHit;
    for (const [key, value] of byLower) {
      if (key.startsWith(`${base}-`)) return value;
    }
  }

  return null;
}

/**
 * Deterministic F2-D two-section classification:
 * - Primary full-width inputs: `source`, `files`, `longtext`, or any `required: true` field.
 * - Secondary Settings-style template options: remaining optional `select`, `boolean`, `text`, `url`.
 */
export function isPrimaryTemplateInput(field: OpenArtifactTemplateInputField): boolean {
  return (
    field.required === true ||
    field.type === "source" ||
    field.type === "files" ||
    field.type === "longtext"
  );
}

/** Builds clean initial mode & field values honoring template defaults and host-enforced locked values. */
export function buildInitialTemplateInputState(template: InstalledTemplateRecord): {
  readonly modeId: string | null;
  readonly inputs: TemplateInputValueMap;
} {
  const modeId = template.modes[0]?.id ?? null;
  const inputs: Record<string, string | boolean> = {};

  for (const field of template.inputs) {
    if (field.lockedValue !== undefined) {
      inputs[field.id] = field.lockedValue;
      continue;
    }
    if (field.type === "boolean") {
      inputs[field.id] = typeof field.default === "boolean" ? field.default : false;
      continue;
    }
    if (field.type === "select") {
      inputs[field.id] =
        typeof field.default === "string" &&
        (!field.options || field.options.includes(field.default))
          ? field.default
          : "";
      continue;
    }
    inputs[field.id] = typeof field.default === "string" ? field.default : "";
  }

  return { modeId, inputs };
}

/**
 * Reconciles user-edited mode and field values against a newly installed or upgraded template
 * record (`template_digest_changed` or target-computer switch), keeping all compatible entries.
 */
export function reconcileTemplateInputState(
  nextTemplate: InstalledTemplateRecord,
  previous: {
    readonly modeId: string | null;
    readonly inputs: TemplateInputValueMap;
  },
): {
  readonly modeId: string | null;
  readonly inputs: TemplateInputValueMap;
  readonly validFileInputKeys: ReadonlySet<string>;
} {
  const initial = buildInitialTemplateInputState(nextTemplate);
  const modeId =
    nextTemplate.modes.length === 0
      ? null
      : previous.modeId !== null && nextTemplate.modes.some((mode) => mode.id === previous.modeId)
        ? previous.modeId
        : initial.modeId;

  const merged: Record<string, string | boolean> = { ...initial.inputs };
  const validFileInputKeys = new Set<string>();

  for (const field of nextTemplate.inputs) {
    if (field.type === "source" || field.type === "files") {
      validFileInputKeys.add(field.id);
    }
    if (field.lockedValue !== undefined) {
      merged[field.id] = field.lockedValue;
      continue;
    }
    const prevVal = Object.hasOwn(previous.inputs, field.id)
      ? previous.inputs[field.id]
      : undefined;
    if (prevVal === undefined) continue;

    if (field.type === "boolean") {
      if (typeof prevVal === "boolean") merged[field.id] = prevVal;
      continue;
    }
    if (typeof prevVal !== "string") continue;

    if (field.type === "select") {
      if (prevVal === "" || !field.options || field.options.includes(prevVal)) {
        merged[field.id] = prevVal;
      }
      continue;
    }
    merged[field.id] = prevVal;
  }

  return { modeId, inputs: merged, validFileInputKeys };
}

/**
 * Normalizes form values into the wire `inputs` map for `openArtifacts.templates.submit`,
 * enforcing locked host values and omitting unset optional selects ("Auto").
 */
export function buildNormalizedTemplateSubmitInputs(
  template: InstalledTemplateRecord,
  values: TemplateInputValueMap,
): Record<string, string | boolean> {
  const out: Record<string, string | boolean> = {};
  for (const field of template.inputs) {
    if (field.lockedValue !== undefined) {
      out[field.id] = field.lockedValue;
      continue;
    }
    const raw = Object.hasOwn(values, field.id) ? values[field.id] : undefined;
    if (field.type === "boolean") {
      if (typeof raw === "boolean") out[field.id] = raw;
      continue;
    }
    if (typeof raw !== "string") continue;
    const trimmed = raw.trim();
    if (trimmed.length > 0) {
      out[field.id] = trimmed;
    }
  }
  return out;
}
