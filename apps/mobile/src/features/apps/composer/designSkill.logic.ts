/**
 * [INPUT]: ComposerContextRecord values, project ./DESIGN.md status, and Design option updates.
 * [OUTPUT]: Pure helpers that identify Design skill records, format compact chip labels, patch draft record lists, reset project-relative styles on retarget, and detect Design option edits.
 * [POS]: Logic layer shared between Mobile composer skills, drafts, queued edit recovery, chip presentation, and unit tests.
 * [PROTOCOL]: Update this header when making changes.
 */

import type {
  BottegaDesignOptions,
  BottegaSkillContextRecord,
  ComposerContextRecord,
  OrchestrationMessageContext,
} from "@t3tools/contracts";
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
