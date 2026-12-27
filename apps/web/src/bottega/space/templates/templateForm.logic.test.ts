/**
 * [INPUT]: Synthetic installed templates, marketplace catalog entries, form values, and multi-host snapshots.
 * [OUTPUT]: Unit test coverage for i18n resolution, F2-D two-section partitioning, validation, digest-change reconciliation, 5-state aggregation, filtering, and cross-host recovery guards.
 * [POS]: Fast unit test suite for `templateForm.logic.ts`.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { InstalledTemplateRecord, MarketplaceTemplateEntry } from "@t3tools/contracts/bottega";
import { describe, expect, it } from "vite-plus/test";
import {
  aggregateTemplatesCatalog,
  buildInitialTemplateFormState,
  buildTemplateSubmitInputs,
  canPollTemplateSubmissionOnHost,
  countActiveTemplateFilters,
  extractTemplateError,
  filterAggregatedTemplates,
  partitionTemplateInputs,
  reconcileTemplateFormState,
  resolveTemplateDisplayText,
  resolveTemplateFieldCopy,
  resolveTemplateModeLabel,
  resolveTemplateOptionLabel,
  validateTemplateForm,
  type HostCatalogSnapshot,
  type TemplateLocalFile,
} from "./templateForm.logic";

const ENV_MACBOOK = EnvironmentId.make("env-macbook");
const ENV_MINI = EnvironmentId.make("env-mini");

function makeInstalledTemplate(
  overrides: Partial<InstalledTemplateRecord> = {},
): InstalledTemplateRecord {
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
    tags: ["podcast", "audio"],
    related: [],
    inputs: [
      {
        id: "source",
        label: "Video URL or transcript",
        type: "source",
        required: true,
        placeholder: "Paste URL or attach subtitle",
      },
      {
        id: "language",
        label: "Output language",
        type: "select",
        options: ["auto", "en", "zh"],
      },
      {
        id: "depth",
        label: "Digest depth",
        type: "select",
        options: ["brief", "standard", "deep"],
        default: "standard",
      },
      {
        id: "intro",
        label: "Opening overview",
        type: "boolean",
        default: true,
      },
      {
        id: "voice",
        label: "Voice",
        type: "select",
        options: ["captions", "narrator"],
        lockedValue: "captions",
        lockedReason: "No speech generator configured on this computer.",
      },
    ],
    modes: [
      { id: "both", label: "Digest & Transcript" },
      { id: "transcript", label: "Structured Transcript" },
      { id: "digest", label: "Highlights Digest" },
    ],
    i18n: {
      "zh-CN": {
        name: "播客精华与文稿",
        summary: "将播客整理为精华摘要与分章节文稿。",
        templates: {
          both: { name: "精华 + 逐字稿" },
          transcript: { name: "仅结构化逐字稿" },
        },
        inputs: {
          source: {
            label: "音频链接或字幕文稿",
            placeholder: "粘贴链接或添加本地字幕",
          },
          depth: {
            label: "摘要篇幅",
            options: {
              brief: "精简",
              standard: "标准",
              deep: "深度",
            },
          },
        },
      },
    },
    voiceoverCapability: "none",
    cachedIconDataUrl: null,
    marketplace: { name: "open-artifacts", slug: "podcast-digest" },
    installedFrom: "podcast-digest@open-artifacts",
    ...overrides,
  };
}

function makeCatalogEntry(
  overrides: Partial<MarketplaceTemplateEntry> = {},
): MarketplaceTemplateEntry {
  return {
    entryKey: "podcast-digest@open-artifacts",
    marketplace: "open-artifacts",
    slug: "podcast-digest",
    uid: "open-artifacts:podcast-digest",
    name: "Podcast Digest",
    title: "Podcast Digest & Transcript",
    summary: "Turn podcasts into highlights and transcripts.",
    description: "Official podcast template.",
    version: "2.8.0",
    digest: "digest-280",
    base: "docs",
    category: "writing",
    tags: ["podcast"],
    needs: [],
    related: [],
    author: "Open Artifacts",
    license: "MIT",
    homepage: null,
    iconPath: "icon.svg",
    previewPaths: [],
    inputs: [],
    modes: [],
    fileCount: 4,
    totalBytes: 12_000,
    installed: false,
    installedVersion: null,
    installedDigest: null,
    updateAvailable: false,
    compatibility: { status: "compatible" },
    ...overrides,
  };
}

describe("templateForm.logic", () => {
  it("resolves template i18n across zh / zh-Hans / zh-CN and falls back to English", () => {
    const template = makeInstalledTemplate();

    expect(resolveTemplateDisplayText(template, "zh").name).toBe("播客精华与文稿");
    expect(resolveTemplateDisplayText(template, "zh-Hans").summary).toBe(
      "将播客整理为精华摘要与分章节文稿。",
    );
    expect(resolveTemplateDisplayText(template, "en").name).toBe("Podcast Digest & Transcript");

    expect(resolveTemplateModeLabel(template.modes[1]!, template.i18n, "zh-Hans")).toBe(
      "仅结构化逐字稿",
    );
    expect(resolveTemplateModeLabel(template.modes[2]!, template.i18n, "zh-Hans")).toBe(
      "Highlights Digest",
    );

    const depthField = template.inputs.find((field) => field.id === "depth")!;
    expect(resolveTemplateFieldCopy(depthField, template.i18n, "zh").label).toBe("摘要篇幅");
    expect(resolveTemplateOptionLabel(depthField, "deep", template.i18n, "zh")).toBe("深度");
    expect(resolveTemplateOptionLabel(depthField, "deep", template.i18n, "en")).toBe("deep");
  });

  it("partitions F2-D primary inputs and optional template options deterministically", () => {
    const template = makeInstalledTemplate({
      inputs: [
        { id: "source", label: "Source", type: "source", required: true },
        { id: "notes_body", label: "Long text", type: "longtext" },
        { id: "attachments", label: "Files", type: "files" },
        { id: "req_url", label: "Required URL", type: "url", required: true },
        { id: "lang", label: "Language", type: "select", options: ["en", "zh"] },
        { id: "flag", label: "Include intro", type: "boolean", default: false },
        { id: "tag", label: "Tag", type: "text" },
        { id: "ref_url", label: "Optional URL", type: "url" },
      ],
    });

    const { primaryFields, optionFields } = partitionTemplateInputs(template.inputs);
    expect(primaryFields.map((field) => field.id)).toEqual([
      "source",
      "notes_body",
      "attachments",
      "req_url",
    ]);
    expect(optionFields.map((field) => field.id)).toEqual(["lang", "flag", "tag", "ref_url"]);
  });

  it("initializes Auto selects empty, enforces lockedValue, and validates source text or files", () => {
    const template = makeInstalledTemplate();
    const initial = buildInitialTemplateFormState(template);

    expect(initial.modeId).toBe("both");
    expect(initial.values.language).toBe("");
    expect(initial.values.depth).toBe("standard");
    expect(initial.values.intro).toBe(true);
    expect(initial.values.voice).toBe("captions");

    // Empty source text + no files -> invalid
    expect(
      validateTemplateForm({
        template,
        modeId: initial.modeId,
        values: initial.values,
        localFiles: [],
      }),
    ).toEqual({
      valid: false,
      missingMode: false,
      missingFieldIds: ["source"],
    });

    // Empty source text + attached local file for `source` -> valid
    expect(
      validateTemplateForm({
        template,
        modeId: "transcript",
        values: initial.values,
        localFiles: [{ inputKey: "source" }],
      }).valid,
    ).toBe(true);

    // Payload omits unset Auto select (`language`) and forces locked `voice`
    const payload = buildTemplateSubmitInputs(template, {
      ...initial.values,
      source: "  https://example.com/ep104  ",
      voice: "narrator",
    });
    expect(payload).toEqual({
      source: "https://example.com/ep104",
      depth: "standard",
      intro: true,
      voice: "captions",
    });
  });

  it("reconciles user inputs and local files cleanly when template_digest_changed occurs", () => {
    const nextTemplate = makeInstalledTemplate({
      version: "2.8.0",
      digest: "digest-280",
      modes: [
        { id: "both", label: "Digest & Transcript" },
        { id: "transcript", label: "Structured Transcript" },
      ],
      inputs: [
        { id: "source", label: "Source", type: "source", required: true },
        {
          id: "depth",
          label: "Depth",
          type: "select",
          options: ["brief", "standard"],
          default: "brief",
        },
        {
          id: "voice",
          label: "Voice",
          type: "select",
          options: ["captions"],
          lockedValue: "captions",
        },
      ],
    });

    const subtitleFile: TemplateLocalFile = {
      id: "file-1",
      inputKey: "source",
      file: new File(["1\n00:00:01 --> 00:00:02\nHi"], "ep104.srt", { type: "text/plain" }),
      name: "ep104.srt",
      mimeType: "text/plain",
      sizeBytes: 24,
      type: "file",
    };
    const obsoleteFile: TemplateLocalFile = {
      ...subtitleFile,
      id: "file-2",
      inputKey: "removed_field",
    };

    const reconciled = reconcileTemplateFormState(nextTemplate, {
      modeId: "transcript",
      values: {
        source: "Episode 104 notes",
        depth: "deep", // removed option -> should reset to new default "brief"
        voice: "narrator", // locked -> forced to "captions"
      },
      localFiles: [subtitleFile, obsoleteFile],
    });

    expect(reconciled.modeId).toBe("transcript");
    expect(reconciled.values.source).toBe("Episode 104 notes");
    expect(reconciled.values.depth).toBe("brief");
    expect(reconciled.values.voice).toBe("captions");
    expect(reconciled.localFiles.map((file) => file.id)).toEqual(["file-1"]);
  });

  it("aggregates all 5 marketplace states and live-reconciles installed/update status across hosts", () => {
    const emptyHosts: HostCatalogSnapshot[] = [
      {
        environmentId: ENV_MACBOOK,
        environmentLabel: "MacBook Pro",
        writable: true,
        catalog: {
          entries: [],
          cachedAt: null,
          fetchError: null,
          sourceLabel: "Official",
          repo: "openartifactsai/open-artifacts-templates",
        },
        installed: [],
        installedLoaded: true,
        refreshing: false,
        initialLoading: false,
      },
    ];
    expect(aggregateTemplatesCatalog(emptyHosts, null).mode).toBe("empty_first_entry");

    const errorEmptyHosts: HostCatalogSnapshot[] = [
      {
        ...emptyHosts[0]!,
        catalog: {
          ...emptyHosts[0]!.catalog!,
          fetchError: "GitHub unreachable",
        },
      },
    ];
    expect(aggregateTemplatesCatalog(errorEmptyHosts, null).mode).toBe("error_empty");

    const entryPodcast = makeCatalogEntry();
    const entryXhs = makeCatalogEntry({
      entryKey: "xhs-book-cards@open-artifacts",
      slug: "xhs-book-cards",
      uid: "open-artifacts:xhs-book-cards",
      name: "XHS Book Cards",
      base: "design",
      version: "2.6.0",
      compatibility: {
        status: "incompatible",
        reasonCode: "starter_contains_script_or_external_resource",
        reasonMessage: "Contains starter scripts and external font links.",
      },
    });
    const multiHosts: HostCatalogSnapshot[] = [
      {
        environmentId: ENV_MACBOOK,
        environmentLabel: "MacBook Pro",
        writable: true,
        catalog: {
          entries: [entryPodcast, entryXhs],
          cachedAt: "2026-12-26T10:00:00.000Z",
          fetchError: "Offline fallback",
          sourceLabel: "Official",
          repo: "openartifactsai/open-artifacts-templates",
        },
        installed: [makeInstalledTemplate({ version: "2.7.0", digest: "digest-270" })],
        installedLoaded: true,
        refreshing: false,
        initialLoading: false,
      },
      {
        environmentId: ENV_MINI,
        environmentLabel: "Mac mini",
        writable: true,
        catalog: {
          entries: [entryPodcast, entryXhs],
          cachedAt: "2026-12-26T10:00:00.000Z",
          fetchError: null,
          sourceLabel: "Official",
          repo: "openartifactsai/open-artifacts-templates",
        },
        installed: [],
        installedLoaded: true,
        refreshing: false,
        initialLoading: false,
      },
    ];

    const aggAll = aggregateTemplatesCatalog(multiHosts, null);
    expect(aggAll.mode).toBe("offline_cached");
    expect(aggAll.templates).toHaveLength(2);
    const podcastAgg = aggAll.templates.find((item) => item.slug === "podcast-digest")!;
    expect(podcastAgg.installedCount).toBe(1);
    expect(podcastAgg.updateCount).toBe(1);
    expect(podcastAgg.totalHosts).toBe(2);

    expect(
      filterAggregatedTemplates(aggAll.templates, { status: "updates", type: "all" }).map(
        (item) => item.slug,
      ),
    ).toEqual(["podcast-digest"]);
    expect(
      filterAggregatedTemplates(aggAll.templates, { status: "all", type: "design" }).map(
        (item) => item.slug,
      ),
    ).toEqual(["xhs-book-cards"]);
    expect(countActiveTemplateFilters({ status: "updates", type: "docs" })).toBe(2);

    const refreshingHosts = multiHosts.map((host) => ({
      ...host,
      catalog: { ...host.catalog!, fetchError: null },
      refreshing: true,
    }));
    const aggRefreshing = aggregateTemplatesCatalog(refreshingHosts, null);
    expect(aggRefreshing.mode).toBe("refreshing");
    expect(aggRefreshing.templates).toHaveLength(2);
  });

  it("enforces cross-host submission recovery guards and extracts OpenArtifactTemplateError metadata", () => {
    const bound = { environmentId: ENV_MACBOOK, submissionId: "sub-123" };
    expect(canPollTemplateSubmissionOnHost(bound, ENV_MACBOOK)).toBe(true);
    expect(canPollTemplateSubmissionOnHost(bound, ENV_MINI)).toBe(false);
    expect(canPollTemplateSubmissionOnHost(null, ENV_MACBOOK)).toBe(false);

    expect(
      extractTemplateError({
        _tag: "OpenArtifactTemplateError",
        code: "template_digest_changed",
        message: "Digest updated on host",
        currentVersion: "2.8.0",
        currentDigest: "digest-280",
      }),
    ).toEqual({
      code: "template_digest_changed",
      message: "Digest updated on host",
      currentVersion: "2.8.0",
      currentDigest: "digest-280",
    });
  });
});
