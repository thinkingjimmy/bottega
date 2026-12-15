/**
 * [INPUT]: Design skill ComposerContextRecord fixtures and BottegaDesignOptions updates.
 * [OUTPUT]: Unit tests for Mobile Design skill record updates and option-change detection.
 * [POS]: Covers Mobile Design record patching without repeating shared formatting tests.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { BottegaSkillContextRecord } from "@t3tools/contracts";
import { toKindScopedComposerContextId } from "@t3tools/shared/composerContextReferences";
import { describe, expect, it } from "vite-plus/test";
import { designOptionsRecordsChanged, updateDesignOptionsRecords } from "./designSkill.logic";

function makeDesignRecord(
  designOptions?: BottegaSkillContextRecord["designOptions"],
): BottegaSkillContextRecord {
  return {
    version: 1,
    kind: "bottega-skill",
    contextId: toKindScopedComposerContextId("bottega-skill", "design-options"),
    label: "Design",
    skillId: "design-options",
    ...(designOptions ? { designOptions } : {}),
  };
}

describe("mobile designSkill.logic", () => {
  it("updates or clears designOptions on matching design-options records while leaving others intact", () => {
    const design = makeDesignRecord();
    const other: BottegaSkillContextRecord = {
      version: 1,
      kind: "bottega-skill",
      contextId: toKindScopedComposerContextId("bottega-skill", "ui-review"),
      label: "UI review",
      skillId: "ui-review",
    };

    const setResult = updateDesignOptionsRecords([other, design], design.contextId, {
      mode: "ui-journey",
      style: "apple",
    });
    expect(setResult.changed).toBe(true);
    expect(setResult.records[0]).toBe(other);
    expect(setResult.records[1]).toEqual({
      ...design,
      designOptions: { mode: "ui-journey", style: "apple" },
    });
    expect(designOptionsRecordsChanged([design], setResult.records)).toBe(true);
    expect(designOptionsRecordsChanged(setResult.records, setResult.records)).toBe(false);

    const cleared = updateDesignOptionsRecords(setResult.records, design.contextId, undefined);
    expect(cleared.changed).toBe(true);
    expect(cleared.records[1]).toEqual(design);

    const noop = updateDesignOptionsRecords([other], design.contextId, { style: "stripe" });
    expect(noop.changed).toBe(false);
    expect(noop.records).toEqual([other]);
  });
});
