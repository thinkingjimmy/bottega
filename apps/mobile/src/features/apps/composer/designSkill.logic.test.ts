/**
 * [INPUT]: Design skill ComposerContextRecord fixtures and BottegaDesignOptions updates.
 * [OUTPUT]: Unit tests for Mobile Design skill record updates and option-change detection.
 * [POS]: Covers Mobile Design record patching without repeating shared formatting tests.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { OpenArtifactId } from "@t3tools/contracts/bottega";
import type { BottegaSkillContextRecord } from "@t3tools/contracts/composerContext";
import { toKindScopedComposerContextId } from "@t3tools/shared/composerContextReferences";
import { describe, expect, it } from "vite-plus/test";
import {
  designOptionsRecordsChanged,
  normalizeDesignOptionsForSkill,
  resetProjectRelativeDesignStyleInContext,
  sanitizeImportedDesignSkillRecord,
  updateDesignOptionsRecords,
} from "./designSkill.logic";

const ENV_A = EnvironmentId.make("env-a");
const ENV_B = EnvironmentId.make("env-b");
const THREAD_1 = ThreadId.make("thread-1");
const THREAD_2 = ThreadId.make("thread-2");
const ART_ID = OpenArtifactId.make("art_0mxoc39mfb10ace4f81d977f1");
const DS_ID = OpenArtifactId.make("art_0mxoc39mfb10ace4f81d977f2");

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

function makeSlidesRecord(
  designOptions?: BottegaSkillContextRecord["designOptions"],
): BottegaSkillContextRecord {
  return {
    version: 1,
    kind: "bottega-skill",
    contextId: toKindScopedComposerContextId("bottega-skill", "open-artifact-create-slides"),
    label: "Slides",
    skillId: "open-artifact-create-slides",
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

    // Also detects Slides designOptions edits.
    expect(
      designOptionsRecordsChanged(
        [makeSlidesRecord({ artifactId: ART_ID })],
        [makeSlidesRecord({ artifactId: ART_ID, designSystemId: DS_ID })],
      ),
    ).toBe(true);
  });

  it("scopes Design and Slides artifactId and designSystemId across conversations and environments", () => {
    expect(
      normalizeDesignOptionsForSkill("open-artifact-create-slides", {
        mode: "ui-journey",
        style: "apple",
        artifactId: ART_ID,
        designSystemId: DS_ID,
      }),
    ).toEqual({ artifactId: ART_ID, designSystemId: DS_ID });

    const designRecord = makeDesignRecord({
      mode: "ui-journey",
      style: "linear",
      artifactId: ART_ID,
      designSystemId: DS_ID,
    });
    const slidesRecord = makeSlidesRecord({
      artifactId: ART_ID,
      designSystemId: DS_ID,
    });

    // Same environment, same thread -> preserves both artifactId and designSystemId.
    expect(
      sanitizeImportedDesignSkillRecord(slidesRecord, {
        sourceEnvironmentId: ENV_A,
        sourceThreadId: THREAD_1,
        destinationEnvironmentId: ENV_A,
        destinationThreadId: THREAD_1,
      }),
    ).toEqual(slidesRecord);

    // Same environment, different thread -> strips artifactId, keeps designSystemId.
    expect(
      sanitizeImportedDesignSkillRecord(designRecord, {
        sourceEnvironmentId: ENV_A,
        sourceThreadId: THREAD_1,
        destinationEnvironmentId: ENV_A,
        destinationThreadId: THREAD_2,
      }),
    ).toEqual(
      makeDesignRecord({
        mode: "ui-journey",
        style: "linear",
        designSystemId: DS_ID,
      }),
    );
    expect(
      sanitizeImportedDesignSkillRecord(slidesRecord, {
        sourceEnvironmentId: ENV_A,
        sourceThreadId: THREAD_1,
        destinationEnvironmentId: ENV_A,
        destinationThreadId: THREAD_2,
      }),
    ).toEqual(makeSlidesRecord({ designSystemId: DS_ID }));

    // Different environment -> strips both artifactId and designSystemId.
    expect(
      sanitizeImportedDesignSkillRecord(designRecord, {
        sourceEnvironmentId: ENV_A,
        sourceThreadId: THREAD_1,
        destinationEnvironmentId: ENV_B,
        destinationThreadId: THREAD_1,
      }),
    ).toEqual(
      makeDesignRecord({
        mode: "ui-journey",
        style: "linear",
      }),
    );
    expect(
      sanitizeImportedDesignSkillRecord(slidesRecord, {
        sourceEnvironmentId: ENV_A,
        sourceThreadId: THREAD_1,
        destinationEnvironmentId: ENV_B,
        destinationThreadId: THREAD_1,
      }),
    ).toEqual(makeSlidesRecord());
  });

  it("resets project-relative Design style while keeping same-env designSystemId and stripping it across environments", () => {
    const context = {
      version: 1 as const,
      records: [
        makeDesignRecord({ style: "project", designSystemId: DS_ID }),
        makeSlidesRecord({ artifactId: ART_ID, designSystemId: DS_ID }),
      ],
    };

    // Same-environment project switch drops style:"project" but preserves designSystemId.
    const sameEnv = resetProjectRelativeDesignStyleInContext(context, {
      stripEnvironmentScopedIds: false,
    });
    expect(sameEnv?.records).toEqual([
      makeDesignRecord({ designSystemId: DS_ID }),
      makeSlidesRecord({ artifactId: ART_ID, designSystemId: DS_ID }),
    ]);

    // Cross-environment retarget strips both project-relative style and environment-scoped IDs.
    const crossEnv = resetProjectRelativeDesignStyleInContext(context, {
      stripEnvironmentScopedIds: true,
    });
    expect(crossEnv?.records).toEqual([makeDesignRecord(), makeSlidesRecord()]);
  });
});
