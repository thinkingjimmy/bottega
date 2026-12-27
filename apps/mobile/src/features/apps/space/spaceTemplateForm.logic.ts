/**
 * [INPUT]: InstalledTemplateRecord schemas, mobile project/model selections, local in-memory attachments, and template submission/status RPC results.
 * [OUTPUT]: Pure F2-D template form grouping, locale/i18n resolution, locked-value enforcement, cross-host availability guards, submission payload construction, and reconnect/error recovery state transitions.
 * [POS]: Testable domain logic powering Mobile SpaceCreateSheet installed template display and SpaceUseTemplateSheet.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type {
  InstalledTemplateRecord,
  OpenArtifactTemplateAttachmentRef,
  OpenArtifactTemplateErrorCode,
  OpenArtifactTemplateI18n,
  OpenArtifactTemplateI18nLocale,
  OpenArtifactTemplateInputField,
  OpenArtifactTemplateMode,
  OpenArtifactTemplateSubmissionStatus,
  OpenArtifactTemplateSubmitInput,
} from "@t3tools/contracts/bottega";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";

import type { DraftComposerAttachment } from "../../../lib/composerImages";
import type { SpaceProjectOption } from "./spaceTypes";

export interface LocalizedTemplateInputField extends OpenArtifactTemplateInputField {
  readonly localizedLabel: string;
  readonly localizedPlaceholder: string | undefined;
  readonly localizedHelp: string | undefined;
  readonly optionLabels: Readonly<Record<string, string>>;
  readonly isLocked: boolean;
  readonly lockedDisplayValue: string | undefined;
}

export interface LocalizedTemplateMode extends OpenArtifactTemplateMode {
  readonly localizedLabel: string;
}

export interface LocalizedTemplateModel {
  readonly template: InstalledTemplateRecord;
  readonly name: string;
  readonly description: string;
  readonly modes: readonly LocalizedTemplateMode[];
  readonly inputs: readonly LocalizedTemplateInputField[];
  readonly primaryInputs: readonly LocalizedTemplateInputField[];
  readonly optionInputs: readonly LocalizedTemplateInputField[];
  readonly hasOptionsSection: boolean;
  readonly modeDisplayStyle: "none" | "radio" | "select";
}

export interface TemplateLocalAttachment {
  readonly id: string;
  readonly inputKey: string;
  readonly attachment: DraftComposerAttachment;
}

export interface TemplateFormValues {
  readonly modeId: string | null;
  readonly inputs: Readonly<Record<string, string | boolean>>;
  readonly userNotes: string;
}

export type TargetTemplateAvailability =
  | { readonly status: "no_target" }
  | { readonly status: "loading"; readonly hostLabel: string }
  | {
      readonly status: "ready";
      readonly hostLabel: string;
      readonly template: InstalledTemplateRecord;
    }
  | {
      readonly status: "not_installed";
      readonly hostLabel: string;
      readonly installedHosts: readonly {
        readonly environmentId: EnvironmentId;
        readonly hostLabel: string;
      }[];
    };

export type TemplateFormValidationError =
  | { readonly code: "missing_project" }
  | { readonly code: "template_loading" }
  | { readonly code: "template_not_installed"; readonly hostLabel: string }
  | { readonly code: "missing_model" }
  | { readonly code: "missing_mode" }
  | {
      readonly code: "missing_required_field";
      readonly fieldId: string;
      readonly fieldLabel: string;
    };

export type TemplateSubmitErrorKind =
  | {
      readonly kind: "template_digest_changed";
      readonly message: string;
      readonly currentVersion?: string;
      readonly currentDigest?: string;
    }
  | {
      readonly kind: "template_not_installed";
      readonly message: string;
    }
  | {
      readonly kind: "conflict";
      readonly message: string;
    }
  | {
      readonly kind: "invalid_request";
      readonly message: string;
    }
  | {
      readonly kind: "transport_or_unavailable";
      readonly message: string;
    };

export type TemplateSubmissionRecoveryAction =
  | { readonly kind: "wrong_host" }
  | { readonly kind: "open_thread"; readonly threadId: ThreadId; readonly artifactId?: string }
  | { readonly kind: "still_launching"; readonly threadId: ThreadId }
  | {
      readonly kind: "ended_without_artifact";
      readonly threadId: ThreadId;
      readonly reason: string;
    }
  | { readonly kind: "safe_to_retry" };

export interface TemplateCrossHostDraftState {
  readonly targetEnvironmentId: EnvironmentId | null;
  readonly targetProjectKey: string | null;
  readonly modelSelection: ModelSelection | null;
  readonly values: TemplateFormValues;
  readonly localAttachments: readonly TemplateLocalAttachment[];
  readonly submissionId: string;
  readonly submittedEnvironmentId: EnvironmentId | null;
}

const TRADITIONAL_ZH_SUBTAGS = new Set(["zh-hant", "zh-tw", "zh-hk", "zh-mo"]);

function normalizeLocaleTag(locale: string | null | undefined): string {
  return (locale ?? "").trim().replaceAll("_", "-").toLowerCase();
}

/**
 * Resolves the closest locale block from an installed template's `i18n` table.
 * Handles Simplified/Traditional Chinese aliases and base-language fallbacks cleanly.
 */
export function resolveTemplateI18nLocale(
  i18n: OpenArtifactTemplateI18n | undefined,
  locale: string | null | undefined,
): OpenArtifactTemplateI18nLocale | null {
  if (!i18n) return null;
  const normalized = normalizeLocaleTag(locale);
  if (normalized.length === 0) return null;

  const entriesByKey = new Map<string, OpenArtifactTemplateI18nLocale>();
  for (const [key, value] of Object.entries(i18n)) {
    entriesByKey.set(normalizeLocaleTag(key), value);
  }

  const candidates: string[] = [normalized];
  if (normalized === "zh" || normalized.startsWith("zh-")) {
    if (TRADITIONAL_ZH_SUBTAGS.has(normalized) || normalized.includes("-hant")) {
      candidates.push("zh-hant", "zh-tw", "zh-hk", "zh");
    } else {
      candidates.push("zh-hans", "zh-cn", "zh");
    }
  } else {
    const baseLang = normalized.split("-")[0];
    if (baseLang && baseLang !== normalized) {
      candidates.push(baseLang);
    }
  }

  for (const candidate of candidates) {
    const matched = entriesByKey.get(candidate);
    if (matched) return matched;
  }
  return null;
}

/**
 * Classifies whether a manifest input belongs in the full-width primary input section
 * or the flat Settings-style Template options block (F2-D).
 */
export function isPrimaryTemplateInput(field: OpenArtifactTemplateInputField): boolean {
  return (
    field.required === true ||
    field.type === "source" ||
    field.type === "files" ||
    field.type === "longtext"
  );
}

/**
 * Resolves localized display strings and F2-D grouping strictly from the target computer's
 * `InstalledTemplateRecord` (never reading marketplace cache).
 */
export function resolveLocalizedTemplate(
  template: InstalledTemplateRecord,
  locale: string | null | undefined,
): LocalizedTemplateModel {
  const loc = resolveTemplateI18nLocale(template.i18n, locale);

  const name =
    loc?.name?.trim() ||
    template.name.trim() ||
    loc?.gallery?.title?.trim() ||
    loc?.title?.trim() ||
    template.title?.trim() ||
    template.id;
  const description =
    loc?.description?.trim() ||
    loc?.gallery?.summary?.trim() ||
    loc?.summary?.trim() ||
    template.summary?.trim() ||
    template.description;

  const modes: LocalizedTemplateMode[] = template.modes.map((mode) => ({
    ...mode,
    localizedLabel: loc?.templates?.[mode.id]?.name?.trim() || mode.label,
  }));

  const inputs: LocalizedTemplateInputField[] = template.inputs.map((field) => {
    const fieldLoc = loc?.inputs?.[field.id];
    const optionLabels: Record<string, string> = {};
    for (const optionValue of field.options ?? []) {
      optionLabels[optionValue] = fieldLoc?.options?.[optionValue]?.trim() || optionValue;
    }
    const localizedLabel = fieldLoc?.label?.trim() || field.label;
    const localizedPlaceholder = fieldLoc?.placeholder?.trim() || field.placeholder;
    const localizedHelp = fieldLoc?.help?.trim() || field.help || field.lockedReason;
    const isLocked = field.lockedValue !== undefined;
    const lockedDisplayValue = isLocked
      ? typeof field.lockedValue === "string"
        ? (optionLabels[field.lockedValue] ?? field.lockedValue)
        : field.lockedValue
          ? "true"
          : "false"
      : undefined;

    return {
      ...field,
      localizedLabel,
      localizedPlaceholder,
      localizedHelp,
      optionLabels,
      isLocked,
      lockedDisplayValue,
    };
  });

  const primaryInputs = inputs.filter(isPrimaryTemplateInput);
  const optionInputs = inputs.filter((field) => !isPrimaryTemplateInput(field));

  return {
    template,
    name,
    description,
    modes,
    inputs,
    primaryInputs,
    optionInputs,
    hasOptionsSection: optionInputs.length > 0,
    modeDisplayStyle: modes.length === 0 ? "none" : modes.length <= 4 ? "radio" : "select",
  };
}

function defaultValueForField(field: OpenArtifactTemplateInputField): string | boolean {
  if (field.lockedValue !== undefined) {
    return field.lockedValue;
  }
  if (field.type === "boolean") {
    return typeof field.default === "boolean" ? field.default : false;
  }
  if (field.type === "select") {
    if (
      typeof field.default === "string" &&
      (field.options === undefined || field.options.includes(field.default))
    ) {
      return field.default;
    }
    // Empty string represents "Auto" for optional selects with no default.
    return "";
  }
  return typeof field.default === "string" ? field.default : "";
}

/** Builds clean initial form values for an installed template, honoring defaults and locked values. */
export function buildInitialTemplateFormValues(
  template: InstalledTemplateRecord,
): TemplateFormValues {
  const inputs: Record<string, string | boolean> = {};
  for (const field of template.inputs) {
    inputs[field.id] = defaultValueForField(field);
  }
  return {
    modeId: template.modes[0]?.id ?? null,
    inputs,
    userNotes: "",
  };
}

/**
 * Reconciles user-entered form values when the template updates (`template_digest_changed`) or
 * when the user switches target computer, keeping all compatible inputs and notes intact.
 */
export function reconcileTemplateFormValues(
  nextTemplate: InstalledTemplateRecord,
  previous: TemplateFormValues,
): TemplateFormValues {
  const nextModeId =
    nextTemplate.modes.length === 0
      ? null
      : previous.modeId !== null && nextTemplate.modes.some((mode) => mode.id === previous.modeId)
        ? previous.modeId
        : (nextTemplate.modes[0]?.id ?? null);

  const nextInputs: Record<string, string | boolean> = {};
  for (const field of nextTemplate.inputs) {
    if (field.lockedValue !== undefined) {
      nextInputs[field.id] = field.lockedValue;
      continue;
    }
    const prevValue = previous.inputs[field.id];
    if (field.type === "boolean") {
      nextInputs[field.id] =
        typeof prevValue === "boolean" ? prevValue : defaultValueForField(field);
      continue;
    }
    if (field.type === "select") {
      if (
        typeof prevValue === "string" &&
        (prevValue === "" || field.options === undefined || field.options.includes(prevValue))
      ) {
        nextInputs[field.id] = prevValue;
      } else {
        nextInputs[field.id] = defaultValueForField(field);
      }
      continue;
    }
    nextInputs[field.id] = typeof prevValue === "string" ? prevValue : defaultValueForField(field);
  }

  return {
    modeId: nextModeId,
    inputs: nextInputs,
    userNotes: previous.userNotes,
  };
}

/**
 * Resolves whether the target computer has `templateId` installed without ever auto-switching
 * computers when missing.
 */
export function resolveTargetTemplateAvailability(input: {
  readonly templateId: string;
  readonly targetEnvironmentId: EnvironmentId | null;
  readonly installedByEnvironment: ReadonlyMap<
    EnvironmentId,
    ReadonlyArray<InstalledTemplateRecord>
  >;
  readonly readyEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly deviceLabels: ReadonlyMap<EnvironmentId, string>;
  readonly operableEnvironmentIds: ReadonlySet<EnvironmentId>;
}): TargetTemplateAvailability {
  const { targetEnvironmentId } = input;
  if (targetEnvironmentId === null) {
    return { status: "no_target" };
  }
  const hostLabel = input.deviceLabels.get(targetEnvironmentId) ?? String(targetEnvironmentId);
  const installedOnTarget = input.installedByEnvironment.get(targetEnvironmentId);
  const matched = installedOnTarget?.find((item) => item.id === input.templateId);
  if (matched) {
    return { status: "ready", hostLabel, template: matched };
  }
  if (!input.readyEnvironmentIds.has(targetEnvironmentId)) {
    return { status: "loading", hostLabel };
  }

  const installedHosts: Array<{
    readonly environmentId: EnvironmentId;
    readonly hostLabel: string;
  }> = [];
  for (const [envId, templates] of input.installedByEnvironment.entries()) {
    if (envId === targetEnvironmentId) continue;
    if (!input.operableEnvironmentIds.has(envId)) continue;
    if (templates.some((item) => item.id === input.templateId)) {
      installedHosts.push({
        environmentId: envId,
        hostLabel: input.deviceLabels.get(envId) ?? String(envId),
      });
    }
  }

  return {
    status: "not_installed",
    hostLabel,
    installedHosts,
  };
}

/**
 * Transitions the target computer/project while keeping every local input, note, and local file
 * reference in phone memory (0 bytes uploaded) and never auto-reverting on missing template.
 */
export function switchTemplateTargetProject(input: {
  readonly state: TemplateCrossHostDraftState;
  readonly nextProject: Pick<SpaceProjectOption, "environmentId" | "key">;
  readonly nextInstalledTemplate?: InstalledTemplateRecord | null;
  readonly createSubmissionId: () => string;
}): TemplateCrossHostDraftState {
  const environmentChanged = input.state.targetEnvironmentId !== input.nextProject.environmentId;
  const projectChanged = input.state.targetProjectKey !== input.nextProject.key;
  const nextValues = input.nextInstalledTemplate
    ? reconcileTemplateFormValues(input.nextInstalledTemplate, input.state.values)
    : input.state.values;
  const shouldRotateSubmissionId =
    input.state.submittedEnvironmentId !== null && (environmentChanged || projectChanged);

  return {
    targetEnvironmentId: input.nextProject.environmentId,
    targetProjectKey: input.nextProject.key,
    modelSelection: environmentChanged ? null : input.state.modelSelection,
    values: nextValues,
    // Strictly retain local file references in phone memory; upload happens only at final confirm.
    localAttachments: input.state.localAttachments,
    submissionId: shouldRotateSubmissionId ? input.createSubmissionId() : input.state.submissionId,
    submittedEnvironmentId: shouldRotateSubmissionId ? null : input.state.submittedEnvironmentId,
  };
}

/** Validates the form before advancing to Step 2 review or final confirmation. */
export function validateTemplateForm(input: {
  readonly targetProject: Pick<SpaceProjectOption, "environmentId" | "projectId"> | null;
  readonly availability: TargetTemplateAvailability;
  readonly localized: LocalizedTemplateModel;
  readonly modelSelection: ModelSelection | null;
  readonly modelUnavailable: boolean;
  readonly values: TemplateFormValues;
  readonly localAttachments: readonly TemplateLocalAttachment[];
}): readonly TemplateFormValidationError[] {
  const errors: TemplateFormValidationError[] = [];

  if (!input.targetProject) {
    errors.push({ code: "missing_project" });
  }
  if (input.availability.status === "loading") {
    errors.push({ code: "template_loading" });
  } else if (input.availability.status === "not_installed") {
    errors.push({ code: "template_not_installed", hostLabel: input.availability.hostLabel });
  } else if (input.availability.status === "no_target") {
    errors.push({ code: "missing_project" });
  }

  if (!input.modelSelection || input.modelUnavailable) {
    errors.push({ code: "missing_model" });
  }

  if (
    input.localized.modes.length > 0 &&
    (input.values.modeId === null ||
      !input.localized.modes.some((mode) => mode.id === input.values.modeId))
  ) {
    errors.push({ code: "missing_mode" });
  }

  for (const field of input.localized.inputs) {
    if (field.required !== true) continue;
    const rawValue = input.values.inputs[field.id];
    const attachedCount = input.localAttachments.filter((att) => att.inputKey === field.id).length;

    if (field.type === "boolean") {
      if (typeof rawValue !== "boolean") {
        errors.push({
          code: "missing_required_field",
          fieldId: field.id,
          fieldLabel: field.localizedLabel,
        });
      }
      continue;
    }

    const trimmed = typeof rawValue === "string" ? rawValue.trim() : "";
    if (field.type === "source" || field.type === "files") {
      if (trimmed.length === 0 && attachedCount === 0) {
        errors.push({
          code: "missing_required_field",
          fieldId: field.id,
          fieldLabel: field.localizedLabel,
        });
      }
      continue;
    }

    if (trimmed.length === 0) {
      errors.push({
        code: "missing_required_field",
        fieldId: field.id,
        fieldLabel: field.localizedLabel,
      });
    }
  }

  return errors;
}

/**
 * Strips any upload metadata belonging to another computer so confirming on Computer B always
 * uploads fresh bytes only to Computer B (never reusing or touching Computer A).
 */
export function prepareLocalAttachmentForTargetUpload(
  local: TemplateLocalAttachment,
  targetEnvironmentId: EnvironmentId,
): DraftComposerAttachment {
  if (
    local.attachment.uploadEnvironmentId === targetEnvironmentId &&
    local.attachment.uploadedAttachmentId !== undefined
  ) {
    return local.attachment;
  }
  const {
    uploadedAttachmentId: _prevId,
    uploadEnvironmentId: _prevEnv,
    ...clean
  } = local.attachment;
  return clean as DraftComposerAttachment;
}

/** Builds the wire `OpenArtifactTemplateSubmitInput` payload after final confirmation uploads finish. */
export function buildTemplateSubmitInput(input: {
  readonly submissionId: string;
  readonly projectId: ProjectId;
  readonly modelSelection: ModelSelection;
  readonly template: InstalledTemplateRecord;
  readonly values: TemplateFormValues;
  readonly uploadedAttachments: readonly OpenArtifactTemplateAttachmentRef[];
}): OpenArtifactTemplateSubmitInput {
  const inputs: Record<string, string | boolean> = {};

  for (const field of input.template.inputs) {
    if (field.lockedValue !== undefined) {
      inputs[field.id] = field.lockedValue;
      continue;
    }
    const value = input.values.inputs[field.id];
    if (field.type === "boolean") {
      if (typeof value === "boolean") {
        inputs[field.id] = value;
      }
      continue;
    }
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (trimmed.length > 0) {
        inputs[field.id] = trimmed;
      }
    }
  }

  return {
    submissionId: input.submissionId,
    projectId: input.projectId,
    modelSelection: input.modelSelection,
    templateId: input.template.id,
    templateUid: input.template.uid,
    templateVersion: input.template.version,
    templateDigest: input.template.digest,
    modeId: input.template.modes.length > 0 ? input.values.modeId : null,
    inputs,
    userNotes: input.values.userNotes.trim(),
    attachments: [...input.uploadedAttachments],
  };
}

function extractTemplateErrorFields(failure: unknown): {
  readonly code?: OpenArtifactTemplateErrorCode;
  readonly message?: string;
  readonly currentVersion?: string;
  readonly currentDigest?: string;
} | null {
  if (typeof failure !== "object" || failure === null) return null;
  const record = failure as Record<string, unknown>;
  if (record._tag === "OpenArtifactTemplateError" && typeof record.code === "string") {
    return {
      code: record.code as OpenArtifactTemplateErrorCode,
      ...(typeof record.message === "string" ? { message: record.message } : {}),
      ...(typeof record.currentVersion === "string"
        ? { currentVersion: record.currentVersion }
        : {}),
      ...(typeof record.currentDigest === "string" ? { currentDigest: record.currentDigest } : {}),
    };
  }
  if ("cause" in record && record.cause !== failure) {
    return extractTemplateErrorFields(record.cause);
  }
  return null;
}

/** Classifies a submission failure into actionable UI recovery states without dropping form inputs. */
export function classifyTemplateSubmitError(
  failure: unknown,
  fallbackMessage: string,
): TemplateSubmitErrorKind {
  const structured = extractTemplateErrorFields(failure);
  if (structured?.code === "template_digest_changed") {
    return {
      kind: "template_digest_changed",
      message: structured.message?.trim() || fallbackMessage,
      ...(structured.currentVersion ? { currentVersion: structured.currentVersion } : {}),
      ...(structured.currentDigest ? { currentDigest: structured.currentDigest } : {}),
    };
  }
  if (structured?.code === "template_not_installed") {
    return {
      kind: "template_not_installed",
      message: structured.message?.trim() || fallbackMessage,
    };
  }
  if (structured?.code === "conflict") {
    return {
      kind: "conflict",
      message: structured.message?.trim() || fallbackMessage,
    };
  }
  if (structured?.code === "invalid_request") {
    return {
      kind: "invalid_request",
      message: structured.message?.trim() || fallbackMessage,
    };
  }
  const message =
    structured?.message?.trim() ||
    (failure instanceof Error && failure.message.trim().length > 0
      ? failure.message.trim()
      : fallbackMessage);
  return {
    kind: "transport_or_unavailable",
    message,
  };
}

/**
 * Decides how to recover after reconnecting and querying `getOpenArtifactTemplateSubmissionStatus`.
 * Never treats `not_found` from a different computer as permission to resend a prior host's submission.
 */
export function decideSubmissionRecovery(input: {
  readonly submittedEnvironmentId: EnvironmentId;
  readonly queriedEnvironmentId: EnvironmentId;
  readonly status: OpenArtifactTemplateSubmissionStatus;
}): TemplateSubmissionRecoveryAction {
  if (input.submittedEnvironmentId !== input.queriedEnvironmentId) {
    return { kind: "wrong_host" };
  }
  switch (input.status.phase) {
    case "artifact_created":
      return {
        kind: "open_thread",
        threadId: input.status.threadId,
        artifactId: input.status.artifactId,
      };
    case "message_accepted":
      return {
        kind: "open_thread",
        threadId: input.status.threadId,
      };
    case "launching":
      return {
        kind: "still_launching",
        threadId: input.status.threadId,
      };
    case "ended_without_artifact":
      return {
        kind: "ended_without_artifact",
        threadId: input.status.threadId,
        reason: input.status.reason,
      };
    case "not_found":
      return { kind: "safe_to_retry" };
  }
}

/**
 * Formats a compact bottom-bar destination label: shows `Host / Project` when multiple computers
 * are connected, or just `Project` on single-computer setups.
 */
export function formatTemplateDestinationLabel(input: {
  readonly projectTitle: string;
  readonly hostLabel: string;
  readonly multiHost: boolean;
}): string {
  return input.multiHost ? `${input.hostLabel} / ${input.projectTitle}` : input.projectTitle;
}

/** Formats a summary row list of configured option values for Step 2 review. */
export function summarizeTemplateReviewOptions(input: {
  readonly localized: LocalizedTemplateModel;
  readonly values: TemplateFormValues;
  readonly autoLabel: string;
  readonly yesLabel: string;
  readonly noLabel: string;
  readonly autoFallbackTag: string;
}): ReadonlyArray<{
  readonly fieldId: string;
  readonly label: string;
  readonly valueLabel: string;
  readonly isLocked: boolean;
}> {
  const rows: Array<{
    readonly fieldId: string;
    readonly label: string;
    readonly valueLabel: string;
    readonly isLocked: boolean;
  }> = [];

  for (const field of input.localized.optionInputs) {
    if (field.isLocked) {
      const display = field.lockedDisplayValue ?? String(field.lockedValue);
      rows.push({
        fieldId: field.id,
        label: field.localizedLabel,
        valueLabel: `${display} · ${input.autoFallbackTag}`,
        isLocked: true,
      });
      continue;
    }

    const raw = input.values.inputs[field.id];
    if (field.type === "boolean") {
      rows.push({
        fieldId: field.id,
        label: field.localizedLabel,
        valueLabel: raw === true ? input.yesLabel : input.noLabel,
        isLocked: false,
      });
      continue;
    }

    if (field.type === "select") {
      const str = typeof raw === "string" ? raw.trim() : "";
      rows.push({
        fieldId: field.id,
        label: field.localizedLabel,
        valueLabel: str.length > 0 ? (field.optionLabels[str] ?? str) : input.autoLabel,
        isLocked: false,
      });
      continue;
    }

    const str = typeof raw === "string" ? raw.trim() : "";
    if (str.length > 0) {
      rows.push({
        fieldId: field.id,
        label: field.localizedLabel,
        valueLabel: str,
        isLocked: false,
      });
    }
  }

  return rows;
}
