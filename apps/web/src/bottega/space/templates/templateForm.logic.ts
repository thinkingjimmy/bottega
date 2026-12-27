/**
 * [INPUT]: Installed template manifests, marketplace catalog entries, current app locale, form values, local in-memory files, and multi-computer host states.
 * [OUTPUT]: Pure localization, F2-D two-section field partitioning, validation, digest-change reconciliation, 5-state marketplace aggregation, filtering, and cross-host recovery guards.
 * [POS]: Unit-tested pure logic module backing the Space templates marketplace and Use Template dialog.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type {
  InstalledTemplateRecord,
  MarketplaceTemplateEntry,
  OpenArtifactTemplateErrorCode,
  OpenArtifactTemplateI18n,
  OpenArtifactTemplateI18nLocale,
  OpenArtifactTemplateInputField,
  OpenArtifactTemplateMode,
  OpenArtifactTemplatesCatalogResult,
  OpenArtifactTypeId,
} from "@t3tools/contracts/bottega";

export interface TemplateLocalFile {
  readonly id: string;
  readonly inputKey: string;
  readonly file: File;
  readonly name: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
  readonly type: "image" | "file";
}

export type TemplateFormValues = Readonly<Record<string, string | boolean>>;

export type TemplateMarketplaceStatusFilter = "all" | "installed" | "updates";
export type TemplateMarketplaceTypeFilter = "all" | OpenArtifactTypeId;

export interface TemplateMarketplaceFilters {
  readonly status: TemplateMarketplaceStatusFilter;
  readonly type: TemplateMarketplaceTypeFilter;
}

export const DEFAULT_TEMPLATE_MARKETPLACE_FILTERS: TemplateMarketplaceFilters = {
  status: "all",
  type: "all",
};

export type TemplatesCatalogViewMode =
  | "empty_first_entry"
  | "ready"
  | "refreshing"
  | "offline_cached"
  | "error_empty";

export interface TemplateHostState {
  readonly environmentId: EnvironmentId;
  readonly environmentLabel: string;
  readonly writable: boolean;
  readonly entry: MarketplaceTemplateEntry | null;
  readonly installedRecord: InstalledTemplateRecord | null;
  readonly installed: boolean;
  readonly installedVersion: string | null;
  readonly installedDigest: string | null;
  readonly updateAvailable: boolean;
  readonly compatible: boolean;
  readonly incompatibleReason: string | null;
}

export interface AggregatedMarketplaceTemplate {
  readonly slug: string;
  readonly entryKey: string;
  readonly entry: MarketplaceTemplateEntry;
  readonly hostStates: ReadonlyArray<TemplateHostState>;
  readonly installedCount: number;
  readonly updateCount: number;
  readonly totalHosts: number;
  readonly cachedIconDataUrl: string | null;
}

export interface HostCatalogSnapshot {
  readonly environmentId: EnvironmentId;
  readonly environmentLabel: string;
  readonly writable: boolean;
  readonly catalog: OpenArtifactTemplatesCatalogResult | null;
  readonly installed: ReadonlyArray<InstalledTemplateRecord>;
  readonly installedLoaded: boolean;
  readonly refreshing: boolean;
  readonly initialLoading: boolean;
}

export interface TemplatesCatalogAggregate {
  readonly mode: TemplatesCatalogViewMode;
  readonly templates: ReadonlyArray<AggregatedMarketplaceTemplate>;
  readonly cachedAt: string | null;
  readonly fetchError: string | null;
  readonly repo: string;
  readonly sourceLabel: string;
  readonly refreshing: boolean;
}

/**
 * Matches the current UI locale against a template manifest's `i18n` map,
 * bridging Simplified Chinese tags (`zh`, `zh-Hans`, `zh-CN`) and base language prefixes.
 */
function resolveTemplateI18nLocale(
  i18n: OpenArtifactTemplateI18n | undefined,
  locale: string,
): OpenArtifactTemplateI18nLocale | null {
  if (!i18n) return null;
  const entries = Object.entries(i18n);
  if (entries.length === 0) return null;

  const byLower = new Map(entries.map(([key, value]) => [key.toLowerCase(), value] as const));
  const normalized = locale.trim().toLowerCase().replaceAll("_", "-");
  if (!normalized) return null;

  const exact = byLower.get(normalized);
  if (exact) return exact;

  if (normalized.startsWith("zh")) {
    const isTraditional =
      normalized.includes("hant") || normalized.endsWith("-tw") || normalized.endsWith("-hk");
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

export function resolveTemplateDisplayText(
  template: Pick<
    MarketplaceTemplateEntry | InstalledTemplateRecord,
    "name" | "title" | "summary" | "description" | "i18n" | "tags"
  >,
  locale: string,
): {
  readonly name: string;
  readonly summary: string;
  readonly description: string;
  readonly tags: ReadonlyArray<string>;
} {
  const loc = resolveTemplateI18nLocale(template.i18n, locale);
  const name =
    loc?.name || template.name || loc?.gallery?.title || loc?.title || template.title || "";
  const summary =
    loc?.gallery?.summary ||
    loc?.summary ||
    template.summary ||
    loc?.description ||
    template.description;
  const description = loc?.description || template.description || summary;
  const tags = loc?.gallery?.tags?.length ? loc.gallery.tags : template.tags;
  return { name, summary, description, tags };
}

export function resolveTemplateModeLabel(
  mode: OpenArtifactTemplateMode,
  i18n: OpenArtifactTemplateI18n | undefined,
  locale: string,
): string {
  const loc = resolveTemplateI18nLocale(i18n, locale);
  return loc?.templates?.[mode.id]?.name || mode.label;
}

export function resolveTemplateFieldCopy(
  field: OpenArtifactTemplateInputField,
  i18n: OpenArtifactTemplateI18n | undefined,
  locale: string,
): {
  readonly label: string;
  readonly placeholder: string | undefined;
  readonly help: string | undefined;
} {
  const loc = resolveTemplateI18nLocale(i18n, locale)?.inputs?.[field.id];
  return {
    label: loc?.label || field.label,
    placeholder: loc?.placeholder || field.placeholder,
    help: loc?.help || field.help,
  };
}

export function resolveTemplateOptionLabel(
  field: OpenArtifactTemplateInputField,
  optionValue: string,
  i18n: OpenArtifactTemplateI18n | undefined,
  locale: string,
): string {
  const loc = resolveTemplateI18nLocale(i18n, locale)?.inputs?.[field.id];
  return loc?.options?.[optionValue] || optionValue;
}

/**
 * Deterministic F2-D two-section field partition:
 * - Primary section (full width): `source`, `files`, `longtext`, or any `required: true` field.
 * - Secondary Settings-style options section: remaining optional `select`, `boolean`, `text`, `url`.
 */
export function partitionTemplateInputs(inputs: ReadonlyArray<OpenArtifactTemplateInputField>): {
  readonly primaryFields: ReadonlyArray<OpenArtifactTemplateInputField>;
  readonly optionFields: ReadonlyArray<OpenArtifactTemplateInputField>;
} {
  const primaryFields: OpenArtifactTemplateInputField[] = [];
  const optionFields: OpenArtifactTemplateInputField[] = [];

  for (const field of inputs) {
    if (
      field.type === "source" ||
      field.type === "files" ||
      field.type === "longtext" ||
      field.required === true
    ) {
      primaryFields.push(field);
    } else {
      optionFields.push(field);
    }
  }

  return { primaryFields, optionFields };
}

export function buildInitialTemplateFormState(template: InstalledTemplateRecord): {
  readonly modeId: string | null;
  readonly values: TemplateFormValues;
} {
  const modeId = template.modes[0]?.id ?? null;
  const values: Record<string, string | boolean> = {};

  for (const field of template.inputs) {
    if (field.lockedValue !== undefined) {
      values[field.id] = field.lockedValue;
      continue;
    }
    if (field.type === "boolean") {
      values[field.id] = typeof field.default === "boolean" ? field.default : false;
      continue;
    }
    if (field.type === "select") {
      // Unset default stays empty so the UI displays "Auto" instead of guessing an option.
      values[field.id] =
        typeof field.default === "string" &&
        (!field.options || field.options.includes(field.default))
          ? field.default
          : "";
      continue;
    }
    values[field.id] = typeof field.default === "string" ? field.default : "";
  }

  return { modeId, values };
}

/**
 * Reconciles user-edited form values against an updated `InstalledTemplateRecord` after
 * `template_digest_changed`, preserving compatible inputs, mode, and local files.
 */
export function reconcileTemplateFormState(
  nextTemplate: InstalledTemplateRecord,
  previous: {
    readonly modeId: string | null;
    readonly values: TemplateFormValues;
    readonly localFiles: ReadonlyArray<TemplateLocalFile>;
  },
): {
  readonly modeId: string | null;
  readonly values: TemplateFormValues;
  readonly localFiles: ReadonlyArray<TemplateLocalFile>;
} {
  const initial = buildInitialTemplateFormState(nextTemplate);
  const modeId =
    nextTemplate.modes.length === 0
      ? null
      : previous.modeId !== null && nextTemplate.modes.some((mode) => mode.id === previous.modeId)
        ? previous.modeId
        : initial.modeId;

  const merged: Record<string, string | boolean> = { ...initial.values };
  const validFileKeys = new Set<string>();

  for (const field of nextTemplate.inputs) {
    if (field.type === "source" || field.type === "files") {
      validFileKeys.add(field.id);
    }
    if (field.lockedValue !== undefined) {
      merged[field.id] = field.lockedValue;
      continue;
    }
    const prevVal = Object.hasOwn(previous.values, field.id)
      ? previous.values[field.id]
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

  const localFiles = previous.localFiles.filter((file) => validFileKeys.has(file.inputKey));
  return { modeId, values: merged, localFiles };
}

export interface TemplateFormValidationResult {
  readonly valid: boolean;
  readonly missingMode: boolean;
  readonly missingFieldIds: ReadonlyArray<string>;
}

export function validateTemplateForm(input: {
  readonly template: InstalledTemplateRecord;
  readonly modeId: string | null;
  readonly values: TemplateFormValues;
  readonly localFiles: ReadonlyArray<Pick<TemplateLocalFile, "inputKey">>;
}): TemplateFormValidationResult {
  const missingMode =
    input.template.modes.length > 0 &&
    (input.modeId === null || !input.template.modes.some((mode) => mode.id === input.modeId));

  const fileCountsByKey = new Map<string, number>();
  for (const file of input.localFiles) {
    fileCountsByKey.set(file.inputKey, (fileCountsByKey.get(file.inputKey) ?? 0) + 1);
  }

  const missingFieldIds: string[] = [];
  for (const field of input.template.inputs) {
    if (field.required !== true) continue;
    const rawValue =
      field.lockedValue !== undefined
        ? field.lockedValue
        : Object.hasOwn(input.values, field.id)
          ? input.values[field.id]
          : undefined;

    if (field.type === "boolean") {
      if (typeof rawValue !== "boolean") missingFieldIds.push(field.id);
      continue;
    }

    const trimmed = typeof rawValue === "string" ? rawValue.trim() : "";
    if (field.type === "source" || field.type === "files") {
      if (trimmed.length === 0 && (fileCountsByKey.get(field.id) ?? 0) === 0) {
        missingFieldIds.push(field.id);
      }
      continue;
    }

    if (trimmed.length === 0) {
      missingFieldIds.push(field.id);
    }
  }

  return {
    valid: !missingMode && missingFieldIds.length === 0,
    missingMode,
    missingFieldIds,
  };
}

/**
 * Serializes form state for `OpenArtifactTemplateSubmitInput.inputs`, omitting empty optional
 * selects (the "Auto" choice) while always enforcing `lockedValue`.
 */
export function buildTemplateSubmitInputs(
  template: InstalledTemplateRecord,
  values: TemplateFormValues,
): Record<string, string | boolean> {
  const out: Record<string, string | boolean> = {};
  for (const field of template.inputs) {
    if (field.lockedValue !== undefined) {
      out[field.id] = field.lockedValue;
      continue;
    }
    const val = Object.hasOwn(values, field.id) ? values[field.id] : undefined;
    if (field.type === "boolean") {
      if (typeof val === "boolean") out[field.id] = val;
      continue;
    }
    if (typeof val === "string") {
      const trimmed = val.trim();
      if (trimmed.length > 0) {
        out[field.id] = trimmed;
      }
    }
  }
  return out;
}

export function extractTemplateError(cause: unknown): {
  readonly code: OpenArtifactTemplateErrorCode | null;
  readonly message: string | null;
  readonly currentVersion: string | null;
  readonly currentDigest: string | null;
} {
  if (typeof cause === "object" && cause !== null) {
    const obj = cause as Record<string, unknown>;
    const code =
      obj._tag === "OpenArtifactTemplateError" && typeof obj.code === "string"
        ? (obj.code as OpenArtifactTemplateErrorCode)
        : null;
    const message =
      typeof obj.message === "string" && obj.message.trim().length > 0 ? obj.message.trim() : null;
    const currentVersion =
      typeof obj.currentVersion === "string" && obj.currentVersion.trim().length > 0
        ? obj.currentVersion.trim()
        : null;
    const currentDigest =
      typeof obj.currentDigest === "string" && obj.currentDigest.trim().length > 0
        ? obj.currentDigest.trim()
        : null;
    if (code || message) {
      return { code, message, currentVersion, currentDigest };
    }
  }
  if (cause instanceof Error && cause.message.trim().length > 0) {
    return { code: null, message: cause.message.trim(), currentVersion: null, currentDigest: null };
  }
  return { code: null, message: null, currentVersion: null, currentDigest: null };
}

/**
 * Cross-host idempotency guard: a `submissionStatus` lookup is ONLY valid against the original
 * host where the submission was initiated. A `not_found` on another host must never trigger resend.
 */
export function canPollTemplateSubmissionOnHost(
  activeSubmission: { readonly environmentId: EnvironmentId; readonly submissionId: string } | null,
  targetEnvironmentId: EnvironmentId | null,
): boolean {
  return (
    activeSubmission !== null &&
    targetEnvironmentId !== null &&
    activeSubmission.environmentId === targetEnvironmentId
  );
}

/**
 * Combines live `installed` records with a host's cached marketplace entry so install/update/uninstall
 * transitions appear immediately without waiting for a new GitHub refresh.
 */
export function reconcileMarketplaceEntryWithInstalled(
  entry: MarketplaceTemplateEntry,
  installed: ReadonlyArray<InstalledTemplateRecord>,
): {
  readonly installedRecord: InstalledTemplateRecord | null;
  readonly installed: boolean;
  readonly installedVersion: string | null;
  readonly installedDigest: string | null;
  readonly updateAvailable: boolean;
} {
  const match =
    installed.find((item) => item.uid === entry.uid) ??
    installed.find((item) => item.id === entry.slug) ??
    null;
  if (!match) {
    return {
      installedRecord: null,
      installed: false,
      installedVersion: null,
      installedDigest: null,
      updateAvailable: false,
    };
  }
  const updateAvailable =
    entry.compatibility.status === "compatible" &&
    ((entry.digest !== null && entry.digest !== match.digest) || match.version !== entry.version);
  return {
    installedRecord: match,
    installed: true,
    installedVersion: match.version,
    installedDigest: match.digest,
    updateAvailable,
  };
}

export function aggregateTemplatesCatalog(
  hosts: ReadonlyArray<HostCatalogSnapshot>,
  selectedEnvironmentId: EnvironmentId | null,
): TemplatesCatalogAggregate {
  const scopedHosts =
    selectedEnvironmentId === null
      ? hosts
      : hosts.filter((host) => host.environmentId === selectedEnvironmentId);

  const refreshing = scopedHosts.some((host) => host.refreshing);
  const cachedTimes = scopedHosts
    .map((host) => host.catalog?.cachedAt ?? null)
    .filter((value): value is string => value !== null)
    .toSorted();
  const cachedAt = cachedTimes.at(-1) ?? null;

  const fetchError =
    scopedHosts
      .map((host) => host.catalog?.fetchError ?? null)
      .find((value): value is string => value !== null && value.trim().length > 0) ?? null;

  const firstCatalog = scopedHosts.find((host) => host.catalog !== null)?.catalog ?? null;
  const repo = firstCatalog?.repo ?? "openartifactsai/open-artifacts-templates";
  const sourceLabel = firstCatalog?.sourceLabel ?? "Official Open Artifacts templates";

  const bySlug = new Map<string, MarketplaceTemplateEntry>();
  for (const host of scopedHosts) {
    for (const entry of host.catalog?.entries ?? []) {
      if (!bySlug.has(entry.slug)) {
        bySlug.set(entry.slug, entry);
      }
    }
  }

  const templates: AggregatedMarketplaceTemplate[] = [...bySlug.values()].map((entry) => {
    let cachedIconDataUrl: string | null = null;
    const hostStates: TemplateHostState[] = hosts.map((host) => {
      const hostEntry = host.catalog?.entries.find((item) => item.slug === entry.slug) ?? entry;
      const live = host.installedLoaded
        ? reconcileMarketplaceEntryWithInstalled(hostEntry, host.installed)
        : {
            installedRecord: null,
            installed: hostEntry.installed,
            installedVersion: hostEntry.installedVersion,
            installedDigest: hostEntry.installedDigest,
            updateAvailable: hostEntry.updateAvailable,
          };
      if (cachedIconDataUrl === null && live.installedRecord?.cachedIconDataUrl) {
        cachedIconDataUrl = live.installedRecord.cachedIconDataUrl;
      }
      const compatible = hostEntry.compatibility.status === "compatible";
      return {
        environmentId: host.environmentId,
        environmentLabel: host.environmentLabel,
        writable: host.writable,
        entry: hostEntry,
        installedRecord: live.installedRecord,
        installed: live.installed,
        installedVersion: live.installedVersion,
        installedDigest: live.installedDigest,
        updateAvailable: live.updateAvailable,
        compatible,
        incompatibleReason:
          hostEntry.compatibility.status === "incompatible"
            ? hostEntry.compatibility.reasonMessage
            : null,
      };
    });

    const scopedStates =
      selectedEnvironmentId === null
        ? hostStates
        : hostStates.filter((state) => state.environmentId === selectedEnvironmentId);

    return {
      slug: entry.slug,
      entryKey: entry.entryKey,
      entry,
      hostStates,
      installedCount: scopedStates.filter((state) => state.installed).length,
      updateCount: scopedStates.filter((state) => state.updateAvailable).length,
      totalHosts: scopedStates.length,
      cachedIconDataUrl,
    };
  });

  const mode: TemplatesCatalogViewMode =
    cachedAt === null
      ? fetchError !== null
        ? "error_empty"
        : refreshing
          ? "refreshing"
          : "empty_first_entry"
      : fetchError !== null
        ? "offline_cached"
        : refreshing
          ? "refreshing"
          : "ready";

  return {
    mode,
    templates,
    cachedAt,
    fetchError,
    repo,
    sourceLabel,
    refreshing,
  };
}

export function filterAggregatedTemplates(
  templates: ReadonlyArray<AggregatedMarketplaceTemplate>,
  filters: TemplateMarketplaceFilters,
): ReadonlyArray<AggregatedMarketplaceTemplate> {
  return templates.filter((item) => {
    if (filters.status === "installed" && item.installedCount === 0) return false;
    if (filters.status === "updates" && item.updateCount === 0) return false;
    if (filters.type !== "all" && item.entry.base !== filters.type) return false;
    return true;
  });
}

export function countActiveTemplateFilters(filters: TemplateMarketplaceFilters): number {
  return Number(filters.status !== "all") + Number(filters.type !== "all");
}
