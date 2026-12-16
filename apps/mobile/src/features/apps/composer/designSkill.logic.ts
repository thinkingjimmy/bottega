/**
 * [INPUT]: ComposerContextRecord values, draft keys, project ./DESIGN.md status, and Design option updates.
 * [OUTPUT]: Pure helpers that identify Design skill records, format compact chip labels, patch draft record lists, reset project-relative styles on retarget, detect Design option edits, and scope pasted artifact targets to their source conversation.
 * [POS]: Logic layer shared between Mobile composer skills, drafts, clipboard import, queued edit recovery, chip presentation, and unit tests.
 * [PROTOCOL]: Update this header when making changes.
 */

import { parseScopedThreadKey } from "@t3tools/client-runtime/environment";
import type {
  BottegaDesignOptions,
  BottegaSkillContextRecord,
  ComposerContextRecord,
  EnvironmentId,
  OrchestrationMessageContext,
  ThreadId,
} from "@t3tools/contracts";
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
): OrchestrationMessageContext | undefined {
  if (!context) return undefined;
  return {
    ...context,
    records: context.records.map((record) => {
      if (
        !isDesignOptionsSkillRecord(record) ||
        !record.designOptions?.style ||
        (record.designOptions.style !== "project" && record.designOptions.style !== "none")
      ) {
        return record;
      }
      const { designOptions, ...base } = record;
      const { style: _droppedStyle, ...remaining } = designOptions;
      return remaining.mode !== undefined || remaining.artifactId !== undefined
        ? { ...base, designOptions: remaining }
        : base;
    }),
  };
}

export function designOptionsRecordsChanged(
  originalRecords: ReadonlyArray<ComposerContextRecord> | undefined,
  editedRecords: ReadonlyArray<ComposerContextRecord> | undefined,
): boolean {
  const original = originalRecords?.find(isDesignOptionsSkillRecord)?.designOptions ?? null;
  const edited = editedRecords?.find(isDesignOptionsSkillRecord)?.designOptions ?? null;
  return !Equal.equals(original, edited);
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
  if (!isDesignOptionsSkillRecord(record) || !record.designOptions?.artifactId) {
    return record;
  }
  const sameConversation =
    scope.destinationEnvironmentId !== undefined &&
    scope.destinationThreadId !== undefined &&
    scope.sourceEnvironmentId === scope.destinationEnvironmentId &&
    scope.sourceThreadId !== undefined &&
    scope.sourceThreadId === scope.destinationThreadId;
  if (sameConversation) return record;
  const { designOptions, ...base } = record;
  const { artifactId: _droppedArtifactId, ...remaining } = designOptions;
  const serialized = serializeBottegaDesignOptions(remaining);
  return serialized ? { ...base, designOptions: serialized } : base;
}
