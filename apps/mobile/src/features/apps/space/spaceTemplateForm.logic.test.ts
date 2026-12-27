/**
 * [INPUT]: Pure template form logic helpers and realistic official template fixtures (`podcast-digest`, `explainer-video`, and all 7 manifest input types).
 * [OUTPUT]: Unit test coverage for F2-D grouping, locale i18n resolution, voice="captions" auto fallback, cross-host 0-byte preservation and not-installed blocking, and reconnect/digest/ended_without_artifact recovery.
 * [POS]: Unit test suite for `spaceTemplateForm.logic.ts`.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  EnvironmentId,
  MessageId,
  ProjectId,
  RunId,
  ThreadId,
} from "@t3tools/contracts/baseSchemas";
import {
  OpenArtifactTemplateError,
  type InstalledTemplateRecord,
} from "@t3tools/contracts/bottega";
import { ChatAttachmentId } from "@t3tools/contracts/chatAttachment";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { describe, expect, it } from "vite-plus/test";

import {
  buildInitialTemplateFormValues,
  buildTemplateSubmitInput,
  classifyTemplateSubmitError,
  decideSubmissionRecovery,
  prepareLocalAttachmentForTargetUpload,
  reconcileTemplateFormValues,
  resolveLocalizedTemplate,
  resolveTargetTemplateAvailability,
  summarizeTemplateReviewOptions,
  switchTemplateTargetProject,
  validateTemplateForm,
  type TemplateLocalAttachment,
} from "./spaceTemplateForm.logic";

const ENV_A = EnvironmentId.make("env-macbook");
const ENV_B = EnvironmentId.make("env-macmini");
const PROJ_A = ProjectId.make("proj-a");
const PROJ_B = ProjectId.make("proj-b");
const MODEL = { instanceId: ProviderInstanceId.make("codex"), model: "gpt-5.4" };

function makePodcastDigestTemplate(
  overrides: Partial<InstalledTemplateRecord> = {},
): InstalledTemplateRecord {
  return {
    id: "podcast-digest",
    uid: "uid-podcast-digest",
    version: "2.7.0",
    digest: "digest-270",
    sha256: "a".repeat(64),
    base: "docs",
    name: "Podcast Digest",
    title: "Podcast Digest & Transcript",
    summary: "Turn podcast audio or transcripts into a polished digest.",
    description: "Create a digest or cleaned transcript from a podcast episode.",
    author: "Open Artifacts",
    category: "writing",
    tags: ["podcast"],
    related: [],
    modes: [
      { id: "both", label: "Digest & transcript" },
      { id: "transcript", label: "Transcript only" },
      { id: "digest", label: "Digest only" },
    ],
    inputs: [
      {
        id: "source",
        label: "Episode source",
        type: "source",
        required: true,
        placeholder: "Paste link or drop subtitle file",
        help: "Supports links, pasted text, or .srt/.vtt subtitles.",
      },
      {
        id: "language",
        label: "Output language",
        type: "select",
        options: ["en", "zh", "ja"],
      },
      {
        id: "include_intro",
        label: "Include opening summary",
        type: "boolean",
        default: true,
      },
      {
        id: "reference_url",
        label: "Show notes link",
        type: "url",
        placeholder: "https://example.com/episode",
      },
      {
        id: "speaker_names",
        label: "Speaker names",
        type: "text",
        placeholder: "Host, Guest",
      },
    ],
    i18n: {
      "zh-Hans": {
        name: "播客精华与文稿",
        description: "把播客字幕或文稿整理成精编笔记与逐字稿。",
        templates: {
          both: { name: "精华 + 逐字稿" },
          transcript: { name: "仅逐字稿" },
          digest: { name: "仅精华笔记" },
        },
        inputs: {
          source: {
            label: "播客来源",
            placeholder: "粘贴链接或添加字幕文件",
            help: "支持链接、文本或 .srt/.vtt 字幕。",
          },
          language: {
            label: "输出语言",
            options: { en: "英文", zh: "中文", ja: "日文" },
          },
          include_intro: {
            label: "文稿开头附导读",
          },
        },
      },
    },
    voiceoverCapability: "none",
    cachedIconDataUrl: null,
    marketplace: { name: "open-artifacts", slug: "podcast-digest" },
    installedFrom: "open-artifacts",
    ...overrides,
  };
}

function makeExplainerVideoTemplate(): InstalledTemplateRecord {
  return {
    id: "explainer-video",
    uid: "uid-explainer-video",
    version: "1.1.0",
    digest: "digest-video-110",
    sha256: "b".repeat(64),
    base: "motion",
    name: "Explainer Video",
    title: "Explainer Video",
    summary: "Create a short animated explainer video.",
    description: "Animated motion explainer.",
    author: "Open Artifacts",
    category: "video",
    tags: ["motion"],
    related: [],
    modes: [],
    inputs: [
      {
        id: "topic",
        label: "Topic or script",
        type: "longtext",
        required: true,
        placeholder: "Describe what to explain",
      },
      {
        id: "assets",
        label: "Reference files",
        type: "files",
      },
      {
        id: "format",
        label: "Aspect ratio",
        type: "select",
        options: ["vertical-30s", "wide-60s"],
        default: "vertical-30s",
      },
      {
        id: "voice",
        label: "Voiceover",
        type: "select",
        options: ["ai-voice", "captions"],
        default: "captions",
        lockedValue: "captions",
        lockedReason:
          "Voiceover generation is unavailable in this environment; captions-only mode is selected automatically.",
        help: "Voiceover generation is unavailable in this environment; captions-only mode is selected automatically.",
      },
    ],
    i18n: {
      zh: {
        name: "讲解视频",
        inputs: {
          topic: { label: "讲解主题或脚本", placeholder: "输入想讲清楚的概念" },
          format: {
            label: "画面比例",
            options: { "vertical-30s": "竖版 30 秒 (9:16)", "wide-60s": "横版 60 秒 (16:9)" },
          },
          voice: {
            label: "配音方式",
            options: { "ai-voice": "AI 配音", captions: "仅生成字幕" },
            help: "当前环境暂无可用语音生成能力，已自动切换为「仅生成字幕」。",
          },
        },
      },
    },
    voiceoverCapability: "none",
    cachedIconDataUrl: null,
    marketplace: { name: "open-artifacts", slug: "explainer-video" },
    installedFrom: "open-artifacts",
  };
}

function makeAllSevenInputTypesTemplate(): InstalledTemplateRecord {
  return {
    ...makePodcastDigestTemplate({ id: "all-seven", uid: "uid-all-seven", modes: [] }),
    inputs: [
      { id: "f_source", label: "Source", type: "source" },
      { id: "f_files", label: "Files", type: "files" },
      { id: "f_longtext", label: "Long text", type: "longtext" },
      { id: "f_req_text", label: "Required text", type: "text", required: true },
      { id: "f_req_url", label: "Required URL", type: "url", required: true },
      { id: "f_opt_select", label: "Optional select", type: "select", options: ["a", "b"] },
      { id: "f_opt_bool", label: "Optional boolean", type: "boolean", default: false },
      { id: "f_opt_text", label: "Optional text", type: "text" },
      { id: "f_opt_url", label: "Optional URL", type: "url" },
    ],
  };
}

function makeLocalSrtAttachment(): TemplateLocalAttachment {
  return {
    id: "local-1",
    inputKey: "source",
    attachment: {
      id: "att-local-1",
      type: "file",
      name: "ep104-interview.srt",
      mimeType: "application/x-subrip",
      sizeBytes: 145_408,
      fileUri: "file:///documents/t3-composer/ep104-interview.srt",
    },
  };
}

describe("spaceTemplateForm.logic", () => {
  it("groups all 7 upstream ManifestInputType fields into F2-D primary and option sections", () => {
    const localized = resolveLocalizedTemplate(makeAllSevenInputTypesTemplate(), "en");

    expect(localized.primaryInputs.map((f) => `${f.id}:${f.type}`)).toEqual([
      "f_source:source",
      "f_files:files",
      "f_longtext:longtext",
      "f_req_text:text",
      "f_req_url:url",
    ]);
    expect(localized.optionInputs.map((f) => `${f.id}:${f.type}`)).toEqual([
      "f_opt_select:select",
      "f_opt_bool:boolean",
      "f_opt_text:text",
      "f_opt_url:url",
    ]);
    expect(localized.hasOptionsSection).toBe(true);
    expect(localized.modeDisplayStyle).toBe("none");

    // Hides options section completely when no optional non-primary fields exist.
    const primaryOnly = resolveLocalizedTemplate(
      makePodcastDigestTemplate({
        inputs: [{ id: "source", label: "Source", type: "source", required: true }],
      }),
      "en",
    );
    expect(primaryOnly.hasOptionsSection).toBe(false);
    expect(primaryOnly.modeDisplayStyle).toBe("radio");
  });

  it("resolves template.i18n for Simplified Chinese locales and falls back to English", () => {
    const podcast = makePodcastDigestTemplate();
    const zh = resolveLocalizedTemplate(podcast, "zh-CN");
    expect(zh.name).toBe("播客精华与文稿");
    expect(zh.modes.map((m) => `${m.id}:${m.localizedLabel}`)).toEqual([
      "both:精华 + 逐字稿",
      "transcript:仅逐字稿",
      "digest:仅精华笔记",
    ]);
    const sourceField = zh.primaryInputs.find((f) => f.id === "source")!;
    expect(sourceField.localizedLabel).toBe("播客来源");
    expect(sourceField.localizedPlaceholder).toBe("粘贴链接或添加字幕文件");
    expect(sourceField.localizedHelp).toBe("支持链接、文本或 .srt/.vtt 字幕。");

    const langField = zh.optionInputs.find((f) => f.id === "language")!;
    expect(langField.optionLabels).toEqual({ en: "英文", zh: "中文", ja: "日文" });

    // Missing locale falls back cleanly to English source labels.
    const fr = resolveLocalizedTemplate(podcast, "fr-FR");
    expect(fr.name).toBe("Podcast Digest & Transcript");
    expect(fr.modes[1]?.localizedLabel).toBe("Transcript only");
    expect(fr.optionInputs.find((f) => f.id === "language")?.optionLabels).toEqual({
      en: "en",
      zh: "zh",
      ja: "ja",
    });
  });

  it("enforces voice='captions' auto fallback on explainer-video without Settings -> Models copy", () => {
    const video = makeExplainerVideoTemplate();
    const localizedZh = resolveLocalizedTemplate(video, "zh-Hans");
    const initial = buildInitialTemplateFormValues(video);

    expect(initial.inputs.voice).toBe("captions");
    expect(initial.inputs.format).toBe("vertical-30s");

    const voiceField = localizedZh.optionInputs.find((f) => f.id === "voice")!;
    expect(voiceField.isLocked).toBe(true);
    expect(voiceField.lockedDisplayValue).toBe("仅生成字幕");
    expect(voiceField.localizedHelp).toContain("仅生成字幕");
    expect(voiceField.localizedHelp).not.toMatch(/Settings\s*(?:→|->)\s*Models/i);

    // Even if user state somehow held another value, submit payload forces lockedValue="captions".
    const payload = buildTemplateSubmitInput({
      submissionId: "sub-video-1",
      projectId: PROJ_A,
      modelSelection: MODEL,
      template: video,
      values: {
        ...initial,
        inputs: { ...initial.inputs, topic: "ISS gravity", voice: "ai-voice" },
      },
      uploadedAttachments: [],
    });
    expect(payload.inputs.voice).toBe("captions");

    const summary = summarizeTemplateReviewOptions({
      localized: localizedZh,
      values: initial,
      autoLabel: "自动",
      yesLabel: "是",
      noLabel: "否",
      autoFallbackTag: "自动降级",
    });
    expect(summary).toContainEqual({
      fieldId: "voice",
      label: "配音方式",
      valueLabel: "仅生成字幕 · 自动降级",
      isLocked: true,
    });
  });

  it("leaves optional select without default as empty ('Auto') and omits it from submit payload", () => {
    const podcast = makePodcastDigestTemplate();
    const initial = buildInitialTemplateFormValues(podcast);
    expect(initial.inputs.language).toBe("");
    expect(initial.inputs.include_intro).toBe(true);

    const payload = buildTemplateSubmitInput({
      submissionId: "sub-1",
      projectId: PROJ_A,
      modelSelection: MODEL,
      template: podcast,
      values: { ...initial, modeId: "transcript" },
      uploadedAttachments: [
        {
          inputKey: "source",
          id: ChatAttachmentId.make("uploaded-1"),
          type: "file",
          name: "ep104-interview.srt",
          mimeType: "application/x-subrip",
          sizeBytes: 145_408,
        },
      ],
    });
    expect(payload.modeId).toBe("transcript");
    expect(payload.inputs).not.toHaveProperty("language");
    expect(payload.inputs.include_intro).toBe(true);
  });

  it("preserves local inputs and files with 0 pre-upload across Computer A -> B switch and blocks when B lacks the template without auto-reverting", () => {
    const podcast = makePodcastDigestTemplate();
    const localSrt = makeLocalSrtAttachment();

    const initialState = {
      targetEnvironmentId: ENV_A,
      targetProjectKey: `${ENV_A}:${PROJ_A}`,
      modelSelection: MODEL,
      values: {
        modeId: "transcript",
        inputs: { source: "", language: "zh", include_intro: true },
        userNotes: "Keep speaker timestamps",
      },
      localAttachments: [localSrt],
      submissionId: "sub-initial",
      submittedEnvironmentId: null,
    };

    // Switch from Computer A to Computer B where podcast-digest is NOT installed.
    const switched = switchTemplateTargetProject({
      state: initialState,
      nextProject: { environmentId: ENV_B, key: `${ENV_B}:${PROJ_B}` },
      nextInstalledTemplate: null,
      createSubmissionId: () => "sub-rotated",
    });

    // Target stays on Computer B (never auto-reverts to A), and local inputs/files stay intact.
    expect(switched.targetEnvironmentId).toBe(ENV_B);
    expect(switched.targetProjectKey).toBe(`${ENV_B}:${PROJ_B}`);
    expect(switched.modelSelection).toBeNull();
    expect(switched.values.modeId).toBe("transcript");
    expect(switched.values.userNotes).toBe("Keep speaker timestamps");
    expect(switched.localAttachments).toEqual([localSrt]);
    expect(switched.localAttachments[0]?.attachment.uploadedAttachmentId).toBeUndefined();

    const availability = resolveTargetTemplateAvailability({
      templateId: "podcast-digest",
      targetEnvironmentId: ENV_B,
      installedByEnvironment: new Map([
        [ENV_A, [podcast]],
        [ENV_B, []],
      ]),
      readyEnvironmentIds: new Set([ENV_A, ENV_B]),
      deviceLabels: new Map([
        [ENV_A, "MacBook Pro"],
        [ENV_B, "Mac mini"],
      ]),
      operableEnvironmentIds: new Set([ENV_A, ENV_B]),
    });

    expect(availability).toEqual({
      status: "not_installed",
      hostLabel: "Mac mini",
      installedHosts: [{ environmentId: ENV_A, hostLabel: "MacBook Pro" }],
    });

    const validationErrors = validateTemplateForm({
      targetProject: { environmentId: ENV_B, projectId: PROJ_B },
      availability,
      localized: resolveLocalizedTemplate(podcast, "zh"),
      modelSelection: MODEL,
      modelUnavailable: false,
      values: switched.values,
      localAttachments: switched.localAttachments,
    });
    expect(validationErrors).toContainEqual({
      code: "template_not_installed",
      hostLabel: "Mac mini",
    });

    // Source field is satisfied by a local subtitle attachment alone (no pasted text needed).
    const readyOnA = resolveTargetTemplateAvailability({
      templateId: "podcast-digest",
      targetEnvironmentId: ENV_A,
      installedByEnvironment: new Map([[ENV_A, [podcast]]]),
      readyEnvironmentIds: new Set([ENV_A]),
      deviceLabels: new Map([[ENV_A, "MacBook Pro"]]),
      operableEnvironmentIds: new Set([ENV_A]),
    });
    expect(
      validateTemplateForm({
        targetProject: { environmentId: ENV_A, projectId: PROJ_A },
        availability: readyOnA,
        localized: resolveLocalizedTemplate(podcast, "zh"),
        modelSelection: MODEL,
        modelUnavailable: false,
        values: initialState.values,
        localAttachments: initialState.localAttachments,
      }),
    ).toEqual([]);

    // Uploading to Computer B strips any prior Computer A upload metadata.
    const withHostAUpload: TemplateLocalAttachment = {
      ...localSrt,
      attachment: {
        ...localSrt.attachment,
        uploadedAttachmentId: "att-on-a",
        uploadEnvironmentId: ENV_A,
      },
    };
    const preparedForB = prepareLocalAttachmentForTargetUpload(withHostAUpload, ENV_B);
    expect(preparedForB.uploadedAttachmentId).toBeUndefined();
    expect(preparedForB.uploadEnvironmentId).toBeUndefined();
  });

  it("handles template_digest_changed reconciliation and cross-host reconnect recovery safely", () => {
    const v27 = makePodcastDigestTemplate({ version: "2.7.0", digest: "digest-270" });
    const v28 = makePodcastDigestTemplate({
      version: "2.8.0",
      digest: "digest-280",
      modes: [
        { id: "both", label: "Digest & transcript" },
        { id: "digest", label: "Digest only" },
      ],
    });

    const digestErr = new OpenArtifactTemplateError({
      code: "template_digest_changed",
      message: "Template updated to 2.8.0",
      currentVersion: "2.8.0",
      currentDigest: "digest-280",
    });
    expect(classifyTemplateSubmitError(digestErr, "fallback")).toEqual({
      kind: "template_digest_changed",
      message: "Template updated to 2.8.0",
      currentVersion: "2.8.0",
      currentDigest: "digest-280",
    });

    // Reconciling preserves user notes and still-valid inputs, falling back removed modeId safely.
    const reconciled = reconcileTemplateFormValues(v28, {
      modeId: "transcript",
      inputs: { source: "https://podcast.example/ep104", language: "zh", include_intro: false },
      userNotes: "Keep chapter headings",
    });
    expect(reconciled.modeId).toBe("both");
    expect(reconciled.inputs.source).toBe("https://podcast.example/ep104");
    expect(reconciled.inputs.language).toBe("zh");
    expect(reconciled.inputs.include_intro).toBe(false);
    expect(reconciled.userNotes).toBe("Keep chapter headings");

    // Cross-host not_found MUST NEVER trigger resending a submission owned by Computer A.
    expect(
      decideSubmissionRecovery({
        submittedEnvironmentId: ENV_A,
        queriedEnvironmentId: ENV_B,
        status: { phase: "not_found", submissionId: "sub-1" },
      }),
    ).toEqual({ kind: "wrong_host" });

    // Same-host reconnect recovers without creating duplicate threads.
    const threadId = ThreadId.make("thread-99");
    const runId = RunId.make("run-99");
    const messageId = MessageId.make("msg-99");
    expect(
      decideSubmissionRecovery({
        submittedEnvironmentId: ENV_A,
        queriedEnvironmentId: ENV_A,
        status: {
          phase: "message_accepted",
          submissionId: "sub-1",
          threadId,
          runId,
          messageId,
        },
      }),
    ).toEqual({ kind: "open_thread", threadId });

    // ended_without_artifact preserves inputs and exposes threadId + reason for retry/inspection.
    expect(
      decideSubmissionRecovery({
        submittedEnvironmentId: ENV_A,
        queriedEnvironmentId: ENV_A,
        status: {
          phase: "ended_without_artifact",
          submissionId: "sub-1",
          threadId,
          runId,
          reason: "The agent finished without creating an artifact.",
        },
      }),
    ).toEqual({
      kind: "ended_without_artifact",
      threadId,
      reason: "The agent finished without creating an artifact.",
    });

    // Same-host not_found allows safe retry.
    expect(
      decideSubmissionRecovery({
        submittedEnvironmentId: ENV_A,
        queriedEnvironmentId: ENV_A,
        status: { phase: "not_found", submissionId: "sub-1" },
      }),
    ).toEqual({ kind: "safe_to_retry" });

    expect(v27.digest).not.toBe(v28.digest);
  });
});
