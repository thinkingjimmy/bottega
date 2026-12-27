/**
 * [INPUT]: Shared `openArtifactTemplateForm` helpers and representative installed template fixtures.
 * [OUTPUT]: Single-layer unit tests for template i18n locale resolution, F2-D primary/option partitioning, Auto select omission, locked host fallback enforcement, and digest-update reconciliation.
 * [POS]: Shared form-rule test suite in `@t3tools/client-runtime`, replacing duplicated assertions across Web and Mobile.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { InstalledTemplateRecord } from "@t3tools/contracts/bottega";
import { describe, expect, it } from "vite-plus/test";
import {
  buildInitialTemplateInputState,
  buildNormalizedTemplateSubmitInputs,
  isPrimaryTemplateInput,
  reconcileTemplateInputState,
  resolveTemplateI18nLocale,
} from "./openArtifactTemplateForm.ts";

function makeTemplate(overrides: Partial<InstalledTemplateRecord> = {}): InstalledTemplateRecord {
  return {
    id: "podcast-digest",
    uid: "open-artifacts:podcast-digest",
    version: "2.7.0",
    digest: "digest-270",
    sha256: "a".repeat(64),
    base: "docs",
    name: "Podcast Digest",
    title: "Podcast Digest & Transcript",
    summary: "Turn podcasts into highlights and chaptered transcripts.",
    description: "Long description for podcast digest.",
    author: "Open Artifacts",
    category: "writing",
    tags: ["podcast"],
    related: [],
    inputs: [
      { id: "source", label: "Source", type: "source", required: true },
      { id: "notes_body", label: "Long text", type: "longtext" },
      { id: "attachments", label: "Files", type: "files" },
      { id: "req_url", label: "Required URL", type: "url", required: true },
      { id: "language", label: "Language", type: "select", options: ["en", "zh", "ja"] },
      {
        id: "depth",
        label: "Depth",
        type: "select",
        options: ["brief", "standard"],
        default: "standard",
      },
      { id: "intro", label: "Include intro", type: "boolean", default: true },
      { id: "tag", label: "Tag", type: "text" },
      { id: "ref_url", label: "Optional URL", type: "url" },
      {
        id: "voice",
        label: "Voice",
        type: "select",
        options: ["narrate", "captions"],
        lockedValue: "captions",
        lockedReason: "Voiceover generation is unavailable in this environment.",
      },
    ],
    modes: [
      { id: "both", label: "Digest & Transcript" },
      { id: "transcript", label: "Structured Transcript" },
      { id: "digest", label: "Highlights Digest" },
    ],
    i18n: {
      "zh-CN": { name: "播客精华与文稿" },
      "zh-TW": { name: "播客精華與文稿" },
    },
    voiceoverCapability: "none",
    cachedIconDataUrl: null,
    marketplace: { name: "open-artifacts", slug: "podcast-digest" },
    installedFrom: "podcast-digest@open-artifacts",
    ...overrides,
  };
}

describe("openArtifactTemplateForm", () => {
  it("resolves Simplified/Traditional Chinese aliases and base language fallbacks", () => {
    const { i18n } = makeTemplate();
    expect(resolveTemplateI18nLocale(i18n, "zh-Hans")?.name).toBe("播客精华与文稿");
    expect(resolveTemplateI18nLocale(i18n, "zh")?.name).toBe("播客精华与文稿");
    expect(resolveTemplateI18nLocale(i18n, "zh-Hant")?.name).toBe("播客精華與文稿");
    expect(resolveTemplateI18nLocale(i18n, "fr-FR")).toBeNull();
  });

  it("partitions F2-D primary inputs and optional secondary fields deterministically", () => {
    const template = makeTemplate();
    const primary = template.inputs.filter(isPrimaryTemplateInput).map((f) => f.id);
    const options = template.inputs.filter((f) => !isPrimaryTemplateInput(f)).map((f) => f.id);
    expect(primary).toEqual(["source", "notes_body", "attachments", "req_url"]);
    expect(options).toEqual(["language", "depth", "intro", "tag", "ref_url", "voice"]);
  });

  it("initializes Auto selects empty, enforces locked values on submit, and reconciles digest updates", () => {
    const template = makeTemplate();
    const initial = buildInitialTemplateInputState(template);
    expect(initial.modeId).toBe("both");
    expect(initial.inputs.language).toBe("");
    expect(initial.inputs.depth).toBe("standard");
    expect(initial.inputs.intro).toBe(true);
    expect(initial.inputs.voice).toBe("captions");

    const submitted = buildNormalizedTemplateSubmitInputs(template, {
      ...initial.inputs,
      source: "  https://example.com/ep104  ",
      voice: "narrate",
    });
    expect(submitted).toEqual({
      source: "https://example.com/ep104",
      depth: "standard",
      intro: true,
      voice: "captions",
    });

    const upgraded = makeTemplate({
      version: "2.8.0",
      digest: "digest-280",
      modes: [
        { id: "both", label: "Digest & Transcript" },
        { id: "digest", label: "Highlights Digest" },
      ],
      inputs: [
        { id: "source", label: "Source", type: "source", required: true },
        {
          id: "depth",
          label: "Depth",
          type: "select",
          options: ["brief", "deep"],
          default: "brief",
        },
        { id: "intro", label: "Include intro", type: "boolean", default: true },
      ],
    });
    const reconciled = reconcileTemplateInputState(upgraded, {
      modeId: "transcript",
      inputs: { source: "ep104", depth: "standard", intro: false },
    });
    expect(reconciled.modeId).toBe("both");
    expect(reconciled.inputs).toEqual({ source: "ep104", depth: "brief", intro: false });
    expect([...reconciled.validFileInputKeys]).toEqual(["source"]);
  });
});
