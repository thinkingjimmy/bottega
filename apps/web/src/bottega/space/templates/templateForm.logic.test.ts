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
  canPollTemplateSubmissionOnHost,
  countActiveTemplateFilters,
  extractTemplateError,
  filterAggregatedTemplates,
  reconcileTemplateFormState,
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
  it("validates required source fields against text or attached local files and drops obsolete files on digest change", () => {
    const template = makeInstalledTemplate();
    const initial = buildInitialTemplateFormState(template);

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

    expect(
      validateTemplateForm({
        template,
        modeId: "transcript",
        values: initial.values,
        localFiles: [{ inputKey: "source" }],
      }).valid,
    ).toBe(true);

    const nextTemplate = makeInstalledTemplate({
      version: "2.8.0",
      digest: "digest-280",
      inputs: [{ id: "source", label: "Source", type: "source", required: true }],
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
      values: { source: "Episode 104 notes" },
      localFiles: [subtitleFile, obsoleteFile],
    });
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

    // An installed template blocked/disabled by the host is omitted from usable `installed`
    // records (blocking creation) while staying marked installed so uninstall remains available.
    const blockedInstalledEntry = makeCatalogEntry({
      entryKey: "legacy-motion@open-artifacts",
      slug: "legacy-motion",
      uid: "open-artifacts:legacy-motion",
      name: "Legacy Motion",
      base: "motion",
      version: "1.0.0",
      installed: true,
      installedVersion: "1.0.0",
      installedDigest: "digest-100",
      compatibility: {
        status: "incompatible",
        reasonCode: "starter_contains_script_or_external_resource",
        reasonMessage: "Blocked by host scriptless policy.",
      },
    });
    const blockedAgg = aggregateTemplatesCatalog(
      [
        {
          ...multiHosts[0]!,
          catalog: { ...multiHosts[0]!.catalog!, entries: [blockedInstalledEntry] },
          installed: [],
        },
        {
          ...multiHosts[1]!,
          catalog: null,
          installed: [],
        },
      ],
      null,
    );
    expect(blockedAgg.templates[0]?.installedCount).toBe(1);
    expect(blockedAgg.templates[0]?.hostStates[0]).toMatchObject({
      environmentId: ENV_MACBOOK,
      installed: true,
      installedRecord: null,
      compatible: false,
      updateAvailable: false,
    });
    expect(blockedAgg.templates[0]?.hostStates[1]).toMatchObject({
      environmentId: ENV_MINI,
      installed: false,
      installedRecord: null,
      updateAvailable: false,
    });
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
