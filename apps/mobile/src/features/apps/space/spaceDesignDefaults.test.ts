/**
 * [INPUT]: Mobile Space Design/Slides creation options, pending cache operations, and composer draft store targets.
 * [OUTPUT]: Unit tests verifying pending Design/Slides option resolution and first Ask agent composer draft seeding.
 * [POS]: Guards Mobile Ask agent preservation of selected/inherited Design System and target artifactId without overwriting user drafts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { OpenArtifactId } from "@t3tools/contracts/bottega";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { scopedThreadKey } from "../../../lib/scopedEntities";
import {
  clearComposerDraft,
  getComposerDraftSnapshot,
  setComposerDraftText,
} from "../../../state/use-composer-drafts";
import {
  consumePendingSpaceDesignOptions,
  resolveEffectiveMobileCreateDesignOptions,
  savePendingSpaceDesignOptions,
  seedSpaceArtifactDesignDraft,
} from "./spaceDesignDefaults";

const ENV_1 = EnvironmentId.make("env-mobile-1");
const THREAD_DESIGN = ThreadId.make("thread-design-1");
const THREAD_SLIDES = ThreadId.make("thread-slides-1");
const THREAD_EXISTING = ThreadId.make("thread-existing-1");
const ART_DESIGN = OpenArtifactId.make("art_design0000001");
const ART_SLIDES = OpenArtifactId.make("art_slides0000002");
const DS_BRAND = OpenArtifactId.make("art_dsbrand000003");
const DS_FOLDER = OpenArtifactId.make("art_dsfolder00004");

afterEach(() => {
  clearComposerDraft(scopedThreadKey(ENV_1, THREAD_DESIGN));
  clearComposerDraft(scopedThreadKey(ENV_1, THREAD_SLIDES));
  clearComposerDraft(scopedThreadKey(ENV_1, THREAD_EXISTING));
  consumePendingSpaceDesignOptions(ENV_1, ART_DESIGN);
  consumePendingSpaceDesignOptions(ENV_1, ART_SLIDES);
});

describe("mobile spaceDesignDefaults", () => {
  it("resolves effective pending Design and Slides options for explicit, inherited, and opted-out Design Systems", () => {
    expect(
      resolveEffectiveMobileCreateDesignOptions({
        artifactType: "design",
        artifactId: ART_DESIGN,
        submittedDesignSystemId: DS_BRAND,
        folderDefaultDesignSystemId: DS_FOLDER,
      }),
    ).toEqual({ designSystemId: DS_BRAND, artifactId: ART_DESIGN });

    expect(
      resolveEffectiveMobileCreateDesignOptions({
        artifactType: "design",
        artifactId: ART_DESIGN,
        submittedDesignSystemId: undefined,
        folderDefaultDesignSystemId: DS_FOLDER,
      }),
    ).toEqual({ designSystemId: DS_FOLDER, artifactId: ART_DESIGN });

    expect(
      resolveEffectiveMobileCreateDesignOptions({
        artifactType: "design",
        artifactId: ART_DESIGN,
        submittedDesignSystemId: null,
        folderDefaultDesignSystemId: DS_FOLDER,
      }),
    ).toEqual({ artifactId: ART_DESIGN });

    expect(
      resolveEffectiveMobileCreateDesignOptions({
        artifactType: "slides",
        artifactId: ART_SLIDES,
        submittedDesignSystemId: undefined,
        folderDefaultDesignSystemId: DS_FOLDER,
      }),
    ).toEqual({ designSystemId: DS_FOLDER, artifactId: ART_SLIDES });

    expect(
      resolveEffectiveMobileCreateDesignOptions({
        artifactType: "slides",
        artifactId: ART_SLIDES,
        submittedDesignSystemId: null,
        folderDefaultDesignSystemId: DS_FOLDER,
      }),
    ).toEqual({ artifactId: ART_SLIDES });

    expect(
      resolveEffectiveMobileCreateDesignOptions({
        artifactType: "slides",
        artifactId: ART_SLIDES,
        submittedDesignSystemId: undefined,
        folderDefaultDesignSystemId: null,
      }),
    ).toEqual({ artifactId: ART_SLIDES });
  });

  it("seeds Design and Slides composer drafts with skill chips and target/DS options without clobbering existing text", () => {
    savePendingSpaceDesignOptions(ENV_1, ART_DESIGN, {
      designSystemId: DS_BRAND,
      artifactId: ART_DESIGN,
    });
    const consumedDesign = consumePendingSpaceDesignOptions(ENV_1, ART_DESIGN);
    expect(consumedDesign).toEqual({ designSystemId: DS_BRAND, artifactId: ART_DESIGN });
    expect(consumePendingSpaceDesignOptions(ENV_1, ART_DESIGN)).toBeNull();

    expect(
      seedSpaceArtifactDesignDraft({
        environmentId: ENV_1,
        threadId: THREAD_DESIGN,
        artifactType: "design",
        designOptions: consumedDesign!,
        chipLabel: "Design",
      }),
    ).toBe(true);
    const designDraft = getComposerDraftSnapshot(scopedThreadKey(ENV_1, THREAD_DESIGN));
    expect(designDraft.text).toContain("t3-context://v1/bottega-skill/");
    expect(designDraft.context?.records).toEqual([
      expect.objectContaining({
        kind: "bottega-skill",
        skillId: "design-options",
        label: "Design",
        designOptions: { designSystemId: DS_BRAND, artifactId: ART_DESIGN },
      }),
    ]);

    expect(
      seedSpaceArtifactDesignDraft({
        environmentId: ENV_1,
        threadId: THREAD_SLIDES,
        artifactType: "slides",
        designOptions: {
          mode: "ui-journey",
          style: "apple",
          designSystemId: DS_FOLDER,
          artifactId: ART_SLIDES,
        },
        chipLabel: "Slides",
      }),
    ).toBe(true);
    const slidesDraft = getComposerDraftSnapshot(scopedThreadKey(ENV_1, THREAD_SLIDES));
    expect(slidesDraft.context?.records).toEqual([
      expect.objectContaining({
        kind: "bottega-skill",
        skillId: "open-artifact-create-slides",
        label: "Slides",
        designOptions: { designSystemId: DS_FOLDER, artifactId: ART_SLIDES },
      }),
    ]);

    // Slides without a Design System still preserves its target artifactId in the seeded draft.
    clearComposerDraft(scopedThreadKey(ENV_1, THREAD_SLIDES));
    expect(
      seedSpaceArtifactDesignDraft({
        environmentId: ENV_1,
        threadId: THREAD_SLIDES,
        artifactType: "slides",
        designOptions: { artifactId: ART_SLIDES },
        chipLabel: "Slides",
      }),
    ).toBe(true);
    expect(
      getComposerDraftSnapshot(scopedThreadKey(ENV_1, THREAD_SLIDES)).context?.records,
    ).toEqual([
      expect.objectContaining({
        kind: "bottega-skill",
        skillId: "open-artifact-create-slides",
        label: "Slides",
        designOptions: { artifactId: ART_SLIDES },
      }),
    ]);

    // Never overwrite a thread draft that already has user text.
    const existingKey = scopedThreadKey(ENV_1, THREAD_EXISTING);
    setComposerDraftText(existingKey, "Already typing here");
    expect(
      seedSpaceArtifactDesignDraft({
        environmentId: ENV_1,
        threadId: THREAD_EXISTING,
        artifactType: "design",
        designOptions: { designSystemId: DS_BRAND, artifactId: ART_DESIGN },
        chipLabel: "Design",
      }),
    ).toBe(false);
    expect(getComposerDraftSnapshot(existingKey).text).toBe("Already typing here");
  });
});
