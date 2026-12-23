/**
 * [INPUT]: An App edit reference and projects that share a name or host.
 * [OUTPUT]: Checks that fresh and restored references only edit the original App.
 * [POS]: Unit tests for composer scope when preparing a message.
 * [PROTOCOL]: Update this header when making changes.
 */

import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { OpenArtifactId } from "@t3tools/contracts/bottega";
import {
  formatComposerContextReference,
  toKindScopedComposerContextId,
} from "@t3tools/shared/composerContextReferences";
import { expect, it } from "vite-plus/test";
import {
  DESIGN_SKILL_CONTEXT_ID,
  appSkillPrompt,
  applyRestoredDesignOptions,
  composerSkillRecords,
  designSkillClipboardRecord,
  designSkillStashRecords,
} from "./composerSkills";

it("keeps an App edit reference scoped to its original host and project", () => {
  const primary = EnvironmentId.make("local");
  const projectId = ProjectId.make("workspace");
  const project = scopeProjectRef(primary, projectId);
  const target = { ...project, appId: "ledger" };
  const prompt = appSkillPrompt("Edit Ledger", target);
  const records = composerSkillRecords(prompt, project);

  expect(records).toMatchObject([{ skillId: "create-app", target }]);
  const otherHost = scopeProjectRef(EnvironmentId.make("remote"), projectId);
  const otherProject = scopeProjectRef(primary, ProjectId.make("other-workspace"));
  for (const other of [otherHost, otherProject]) {
    expect(composerSkillRecords(prompt, other)).toEqual([]);
    expect(composerSkillRecords(prompt, other, records)).toEqual([]);
  }
  expect(composerSkillRecords(prompt, project, records)).toEqual(records);
});

it("resolves a ui-review chip reference into a BottegaSkillContextRecord", () => {
  const prompt = `${formatComposerContextReference({
    kind: "bottega-skill",
    contextId: toKindScopedComposerContextId("bottega-skill", "ui-review"),
    label: "Review UI",
  })} Review the onboarding screens`;
  expect(composerSkillRecords(prompt)).toMatchObject([
    {
      kind: "bottega-skill",
      skillId: "ui-review",
      label: "Review UI",
    },
  ]);
});

it("serializes explicit Design options independently of probe state and exports clipboard records", () => {
  const prompt = `${formatComposerContextReference({
    kind: "bottega-skill",
    contextId: DESIGN_SKILL_CONTEXT_ID,
    label: "Design",
  })} Redesign settings`;

  expect(composerSkillRecords(prompt, undefined, [], null)[0]?.designOptions).toBeUndefined();
  expect(composerSkillRecords(prompt, undefined, [], { style: "none" })[0]?.designOptions).toEqual({
    style: "none",
  });
  expect(
    composerSkillRecords(prompt, undefined, [], { mode: "ui-journey", style: "linear" })[0]
      ?.designOptions,
  ).toEqual({ mode: "ui-journey", style: "linear" });

  const artifactId = OpenArtifactId.make("art_0mxoc39mfb10ace4f81d977f1");
  expect(
    designSkillClipboardRecord({
      wanted: new Set([DESIGN_SKILL_CONTEXT_ID]),
      designOptions: { mode: "options", style: "apple", artifactId },
      label: "Design",
    }),
  ).toMatchObject({
    kind: "bottega-skill",
    skillId: "design-options",
    designOptions: { mode: "options", style: "apple", artifactId },
  });
  // Default Design chip still emits a clipboard record so pasting clears stale draft options.
  expect(
    designSkillClipboardRecord({
      wanted: new Set([DESIGN_SKILL_CONTEXT_ID]),
      designOptions: null,
      label: "Design",
    }),
  ).toEqual({
    version: 1,
    kind: "bottega-skill",
    contextId: DESIGN_SKILL_CONTEXT_ID,
    label: "Design",
    skillId: "design-options",
  });
  // Stash records keep mode/style but drop conversation-scoped artifactId.
  expect(
    designSkillStashRecords(prompt, { mode: "ui-journey", style: "stripe", artifactId })[0]
      ?.designOptions,
  ).toEqual({ mode: "ui-journey", style: "stripe" });

  // Restoration keeps artifactId only for the same environment+thread, keeps designSystemId only for the same environment, strips both across environments, and clears stale options on default chip restore.
  const envA = EnvironmentId.make("env-a");
  const envB = EnvironmentId.make("env-b");
  const threadA = ThreadId.make("thread-a");
  const threadB = ThreadId.make("thread-b");
  const designSystemId = OpenArtifactId.make("art_dsrestore0001");
  let saved: unknown = "unset";
  applyRestoredDesignOptions({
    target: { environmentId: envA, threadId: threadA },
    incomingHasDesignChip: true,
    incomingOptions: { style: "apple", artifactId, designSystemId },
    currentPrompt: "",
    currentOptions: { style: "stripe" },
    sourceEnvironmentId: envA,
    sourceThreadId: threadA,
    setDesignOptions: (_t, next) => {
      saved = next;
    },
  });
  expect(saved).toEqual({ style: "apple", artifactId, designSystemId });

  applyRestoredDesignOptions({
    target: { environmentId: envA, threadId: threadB },
    incomingHasDesignChip: true,
    incomingOptions: { style: "apple", artifactId, designSystemId },
    currentPrompt: "",
    currentOptions: null,
    sourceEnvironmentId: envA,
    sourceThreadId: threadA,
    setDesignOptions: (_t, next) => {
      saved = next;
    },
  });
  expect(saved).toEqual({ style: "apple", designSystemId });

  applyRestoredDesignOptions({
    target: { environmentId: envB, threadId: threadB },
    incomingHasDesignChip: true,
    incomingOptions: { style: "apple", artifactId, designSystemId },
    currentPrompt: "",
    currentOptions: null,
    sourceEnvironmentId: envA,
    sourceThreadId: threadA,
    setDesignOptions: (_t, next) => {
      saved = next;
    },
  });
  expect(saved).toEqual({ style: "apple" });

  applyRestoredDesignOptions({
    target: { environmentId: envA, threadId: threadA },
    incomingHasDesignChip: true,
    incomingOptions: null,
    currentPrompt: "",
    currentOptions: { style: "stripe" },
    sourceEnvironmentId: envA,
    sourceThreadId: threadA,
    setDesignOptions: (_t, next) => {
      saved = next;
    },
  });
  expect(saved).toBeNull();
});

it("preserves artifactId and designSystemId on outgoing Design and Slides skill records", () => {
  const artifactId = OpenArtifactId.make("art_target000001");
  const designSystemId = OpenArtifactId.make("art_dsbrand00001");

  const designPrompt = `${formatComposerContextReference({
    kind: "bottega-skill",
    contextId: DESIGN_SKILL_CONTEXT_ID,
    label: "Design",
  })} Build the homepage`;
  expect(
    composerSkillRecords(designPrompt, undefined, [], {
      mode: "ui-journey",
      artifactId,
      designSystemId,
    }),
  ).toMatchObject([
    {
      kind: "bottega-skill",
      skillId: "design-options",
      designOptions: {
        mode: "ui-journey",
        artifactId,
        designSystemId,
      },
    },
  ]);

  const slidesPrompt = `${formatComposerContextReference({
    kind: "bottega-skill",
    contextId: toKindScopedComposerContextId("bottega-skill", "open-artifact-create-slides"),
    label: "Slides",
  })} Build the launch deck`;
  const slidesRecords = composerSkillRecords(slidesPrompt, undefined, [], {
    mode: "ui-journey",
    style: "apple",
    artifactId,
    designSystemId,
  });
  expect(slidesRecords).toHaveLength(1);
  expect(slidesRecords[0]?.skillId).toBe("open-artifact-create-slides");
  expect(slidesRecords[0]?.designOptions).toEqual({
    artifactId,
    designSystemId,
  });
});
