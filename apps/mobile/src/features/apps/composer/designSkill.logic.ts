/**
 * [INPUT]: ComposerContextRecord values, draft keys, project ./DESIGN.md status, and Design/Slides option updates.
 * [OUTPUT]: Pure helpers that identify Design and Slides skill records, format compact chip labels, normalize skill options, patch draft record lists, reset project/environment-scoped options on retarget, detect option edits, and scope pasted artifact and Design System targets.
 * [POS]: Logic layer shared between Mobile composer skills, drafts, clipboard import, queued edit recovery, chip presentation, and unit tests.
 * [PROTOCOL]: Update this header when making changes.
 */

import { parseScopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { BottegaDesignOptions } from "@t3tools/contracts/bottega";
import type {
  BottegaComposerSkillId,
  BottegaSkillContextRecord,
  ComposerContextRecord,
  OrchestrationMessageContext,
} from "@t3tools/contracts/composerContext";
import { serializeBottegaDesignOptions } from "@t3tools/shared/bottega/designOptions";
import { formatBottegaDesignChipLabel } from "@t3tools/shared/bottega/designOptionsCopy";
import * as Equal from "effect/Equal";

export function isDesignOptionsSkillRecord(
  record: ComposerContextRecord | undefined,
): record is BottegaSkillContextRecord {
  return (
    record !== undefined &&
    record.kind === "bottega-skill" &&
    "skillId" in record &&
    record.skillId === "design-options"
  );
}

export function isDesignOptionsCarrierRecord(
  record: ComposerContextRecord | undefined,
): record is BottegaSkillContextRecord & {
  readonly skillId: "design-options" | "open-artifact-create-slides";
} {
  return (
    record !== undefined &&
    record.kind === "bottega-skill" &&
    "skillId" in record &&
    (record.skillId === "design-options" || record.skillId === "open-artifact-create-slides")
  );
}

export function normalizeDesignOptionsForSkill(
  skillId: BottegaComposerSkillId,
  options: BottegaDesignOptions | null | undefined,
): BottegaDesignOptions | undefined {
  const serialized = serializeBottegaDesignOptions(options);
  if (!serialized) return undefined;
  if (skillId === "design-options") return serialized;
  if (skillId === "open-artifact-create-slides") {
    return serializeBottegaDesignOptions({
      ...(serialized.artifactId !== undefined ? { artifactId: serialized.artifactId } : {}),
      ...(serialized.designSystemId !== undefined
        ? { designSystemId: serialized.designSystemId }
        : {}),
    });
  }
  return undefined;
}

export function formatMobileDesignSkillChipLabel(
  record: ComposerContextRecord | undefined,
  hasProjectDesignFile: boolean | undefined,
  translate: (message: string) => string,
): string | null {
  if (!isDesignOptionsSkillRecord(record)) return null;
  return formatBottegaDesignChipLabel(record.designOptions, hasProjectDesignFile, translate);
}

export function updateDesignOptionsRecords(
  records: ReadonlyArray<ComposerContextRecord>,
  contextId: string,
  designOptions: BottegaDesignOptions | undefined,
): { readonly changed: boolean; readonly records: ReadonlyArray<ComposerContextRecord> } {
  let changed = false;
  const nextRecords = records.map((record) => {
    if (!isDesignOptionsSkillRecord(record) || record.contextId !== contextId) {
      return record;
    }
    changed = true;
    const { designOptions: _previous, ...base } = record;
    return designOptions ? { ...base, designOptions } : base;
  });
  return { changed, records: nextRecords };
}

export function resetProjectRelativeDesignStyleInContext(
  context: OrchestrationMessageContext | undefined,
  options?: { readonly stripEnvironmentScopedIds?: boolean },
): OrchestrationMessageContext | undefined {
  if (!context) return undefined;
  const stripEnvIds = options?.stripEnvironmentScopedIds === true;
  return {
    ...context,
    records: context.records.map((record) => {
      if (!isDesignOptionsCarrierRecord(record) || !record.designOptions) {
        return record;
      }
      const current = record.designOptions;
      const dropProjectStyle =
        record.skillId === "design-options" &&
        (current.style === "project" || current.style === "none");
      const dropEnvIds =
        stripEnvIds && (current.artifactId !== undefined || current.designSystemId !== undefined);
      if (!dropProjectStyle && !dropEnvIds) {
        return record;
      }
      const { designOptions: _previous, ...base } = record;
      const nextRaw: BottegaDesignOptions = {
        ...(current.mode !== undefined ? { mode: current.mode } : {}),
        ...(!dropProjectStyle && current.style !== undefined ? { style: current.style } : {}),
        ...(!stripEnvIds && current.artifactId !== undefined
          ? { artifactId: current.artifactId }
          : {}),
        ...(!stripEnvIds && current.designSystemId !== undefined
          ? { designSystemId: current.designSystemId }
          : {}),
      };
      const normalized = normalizeDesignOptionsForSkill(record.skillId, nextRaw);
      return normalized ? { ...base, designOptions: normalized } : base;
    }),
  };
}

export function designOptionsRecordsChanged(
  originalRecords: ReadonlyArray<ComposerContextRecord> | undefined,
  editedRecords: ReadonlyArray<ComposerContextRecord> | undefined,
): boolean {
  for (const skillId of ["design-options", "open-artifact-create-slides"] as const) {
    const matchSkill = (record: ComposerContextRecord): record is BottegaSkillContextRecord =>
      record.kind === "bottega-skill" && "skillId" in record && record.skillId === skillId;
    const original = originalRecords?.find(matchSkill)?.designOptions ?? null;
    const edited = editedRecords?.find(matchSkill)?.designOptions ?? null;
    if (!Equal.equals(original, edited)) return true;
  }
  return false;
}

const QUEUED_EDIT_DRAFT_MARKER = "~queued-edit~";

export function threadIdFromMobileDraftKey(
  draftKey: string | null | undefined,
  environmentId: EnvironmentId | undefined,
): ThreadId | undefined {
  if (!draftKey || !environmentId) return undefined;
  const markerIndex = draftKey.indexOf(QUEUED_EDIT_DRAFT_MARKER);
  const baseKey = markerIndex >= 0 ? draftKey.slice(0, markerIndex) : draftKey;
  const parsed = parseScopedThreadKey(baseKey);
  if (!parsed || parsed.environmentId !== environmentId) return undefined;
  return parsed.threadId;
}

export function sanitizeImportedDesignSkillRecord(
  record: ComposerContextRecord,
  scope: {
    readonly sourceEnvironmentId: EnvironmentId;
    readonly sourceThreadId?: ThreadId | undefined;
    readonly destinationEnvironmentId?: EnvironmentId | undefined;
    readonly destinationThreadId?: ThreadId | undefined;
  },
): ComposerContextRecord {
  if (!isDesignOptionsCarrierRecord(record) || !record.designOptions) {
    return record;
  }
  const sameEnvironment =
    scope.destinationEnvironmentId !== undefined &&
    scope.sourceEnvironmentId === scope.destinationEnvironmentId;
  const sameConversation =
    sameEnvironment &&
    scope.destinationThreadId !== undefined &&
    scope.sourceThreadId !== undefined &&
    scope.sourceThreadId === scope.destinationThreadId;
  const { designOptions, ...base } = record;
  const { artifactId, designSystemId, ...rest } = designOptions;
  const normalized = normalizeDesignOptionsForSkill(record.skillId, {
    ...rest,
    ...(sameConversation && artifactId !== undefined ? { artifactId } : {}),
    ...(sameEnvironment && designSystemId !== undefined ? { designSystemId } : {}),
  });
  return normalized ? { ...base, designOptions: normalized } : base;
}
