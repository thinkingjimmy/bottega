/**
 * [INPUT]: An App edit reference and projects that share a name or host.
 * [OUTPUT]: Checks that fresh and restored references only edit the original App.
 * [POS]: Unit tests for composer scope when preparing a message.
 * [PROTOCOL]: Update this header when making changes.
 */

import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ProjectId } from "@t3tools/contracts";
import {
  formatComposerContextReference,
  toKindScopedComposerContextId,
} from "@t3tools/shared/composerContextReferences";
import { expect, it } from "vite-plus/test";
import { appSkillPrompt, composerSkillRecords } from "./composerSkills";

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
