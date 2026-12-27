/**
 * [INPUT]: Effect Schema, shared orchestration/attachment/model identifiers, and the bundled Open Artifact type catalog.
 * [OUTPUT]: Shared wire contracts for official Open Artifact template browsing, preview/install/update/uninstall, two-stage submission, and in-chat install request cards.
 * [POS]: Single source of truth for `openArtifacts.templates.*` RPCs and `template_install_request` turn-item status schemas shared by host, Web, Desktop, and Mobile.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as Schema from "effect/Schema";
import {
  MessageId,
  NonNegativeInt,
  ProjectId,
  RunId,
  ThreadId,
  TrimmedNonEmptyString,
  TurnItemId,
} from "./baseSchemas.ts";
import { ChatAttachmentId } from "./chatAttachment.ts";
import { ModelSelection } from "./modelSelection.ts";
import { OPEN_ARTIFACT_TYPE_IDS } from "./openArtifactTypes.ts";
import { ProviderInteractionMode, RuntimeMode } from "./providerPolicy.ts";

const TemplateBaseTypeSchema = Schema.Literals(OPEN_ARTIFACT_TYPE_IDS);
const TemplateArtifactIdSchema = Schema.String.check(Schema.isPattern(/^art_[0-9a-z]{10,40}$/));
const TemplateSha256Schema = Schema.String.check(Schema.isPattern(/^[0-9a-f]{64}$/));

export const OPEN_ARTIFACT_TEMPLATE_INPUT_TYPES = [
  "text",
  "longtext",
  "select",
  "boolean",
  "files",
  "url",
  "source",
] as const;

export const OpenArtifactTemplateInputType = Schema.Literals(OPEN_ARTIFACT_TEMPLATE_INPUT_TYPES);
export type OpenArtifactTemplateInputType = typeof OpenArtifactTemplateInputType.Type;

export const OpenArtifactTemplateFetchMode = Schema.Literals([
  "cache_only",
  "initial_if_empty",
  "refresh",
]);
export type OpenArtifactTemplateFetchMode = typeof OpenArtifactTemplateFetchMode.Type;

export const OpenArtifactTemplateImageFetchMode = Schema.Literals([
  "cache_only",
  "initial_if_empty",
]);
export type OpenArtifactTemplateImageFetchMode = typeof OpenArtifactTemplateImageFetchMode.Type;

export const OpenArtifactTemplateVoiceoverCapability = Schema.Literals(["none", "available"]);
export type OpenArtifactTemplateVoiceoverCapability =
  typeof OpenArtifactTemplateVoiceoverCapability.Type;

export const OpenArtifactTemplateIncompatibilityReasonCode = Schema.Literals([
  "non_official_source",
  "non_relative_ref",
  "unsupported_base",
  "multiple_bases",
  "declares_network",
  "declares_capabilities",
  "not_a_template",
  "has_custom_entry",
  "package_contains_script_file",
  "starter_contains_script_or_external_resource",
  "invalid_manifest",
]);
export type OpenArtifactTemplateIncompatibilityReasonCode =
  typeof OpenArtifactTemplateIncompatibilityReasonCode.Type;

export const OpenArtifactTemplateCompatibility = Schema.Union([
  Schema.Struct({
    status: Schema.Literal("compatible"),
  }),
  Schema.Struct({
    status: Schema.Literal("incompatible"),
    reasonCode: OpenArtifactTemplateIncompatibilityReasonCode,
    reasonMessage: Schema.String,
  }),
]);
export type OpenArtifactTemplateCompatibility = typeof OpenArtifactTemplateCompatibility.Type;

export const OpenArtifactTemplateInputField = Schema.Struct({
  id: TrimmedNonEmptyString.check(Schema.isMaxLength(64)),
  label: TrimmedNonEmptyString.check(Schema.isMaxLength(120)),
  type: OpenArtifactTemplateInputType,
  required: Schema.optionalKey(Schema.Boolean),
  options: Schema.optionalKey(Schema.Array(Schema.String)),
  default: Schema.optionalKey(Schema.Union([Schema.String, Schema.Boolean])),
  placeholder: Schema.optionalKey(Schema.String),
  help: Schema.optionalKey(Schema.String),
  lockedValue: Schema.optionalKey(Schema.Union([Schema.String, Schema.Boolean])),
  lockedReason: Schema.optionalKey(Schema.String),
});
export type OpenArtifactTemplateInputField = typeof OpenArtifactTemplateInputField.Type;

export const OpenArtifactTemplateMode = Schema.Struct({
  id: TrimmedNonEmptyString.check(Schema.isMaxLength(64)),
  label: TrimmedNonEmptyString.check(Schema.isMaxLength(120)),
  prompt: Schema.optionalKey(Schema.String),
  base: Schema.optionalKey(TemplateBaseTypeSchema),
});
export type OpenArtifactTemplateMode = typeof OpenArtifactTemplateMode.Type;

export const OpenArtifactTemplateI18nInput = Schema.Struct({
  label: Schema.optionalKey(Schema.String),
  placeholder: Schema.optionalKey(Schema.String),
  help: Schema.optionalKey(Schema.String),
  options: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
});
export type OpenArtifactTemplateI18nInput = typeof OpenArtifactTemplateI18nInput.Type;

export const OpenArtifactTemplateI18nMode = Schema.Struct({
  name: Schema.optionalKey(Schema.String),
});
export type OpenArtifactTemplateI18nMode = typeof OpenArtifactTemplateI18nMode.Type;

export const OpenArtifactTemplateI18nLocale = Schema.Struct({
  name: Schema.optionalKey(Schema.String),
  title: Schema.optionalKey(Schema.String),
  summary: Schema.optionalKey(Schema.String),
  description: Schema.optionalKey(Schema.String),
  gallery: Schema.optionalKey(
    Schema.Struct({
      title: Schema.optionalKey(Schema.String),
      summary: Schema.optionalKey(Schema.String),
      tags: Schema.optionalKey(Schema.Array(Schema.String)),
    }),
  ),
  inputs: Schema.optionalKey(Schema.Record(Schema.String, OpenArtifactTemplateI18nInput)),
  templates: Schema.optionalKey(Schema.Record(Schema.String, OpenArtifactTemplateI18nMode)),
});
export type OpenArtifactTemplateI18nLocale = typeof OpenArtifactTemplateI18nLocale.Type;

export const OpenArtifactTemplateI18n = Schema.Record(
  Schema.String,
  OpenArtifactTemplateI18nLocale,
);
export type OpenArtifactTemplateI18n = typeof OpenArtifactTemplateI18n.Type;

export const MarketplaceTemplateEntry = Schema.Struct({
  entryKey: TrimmedNonEmptyString.check(Schema.isMaxLength(128)),
  marketplace: TrimmedNonEmptyString.check(Schema.isMaxLength(64)),
  slug: TrimmedNonEmptyString.check(Schema.isMaxLength(64)),
  uid: TrimmedNonEmptyString.check(Schema.isMaxLength(100)),
  name: TrimmedNonEmptyString.check(Schema.isMaxLength(120)),
  title: Schema.NullOr(Schema.String),
  summary: Schema.NullOr(Schema.String),
  description: Schema.String,
  version: TrimmedNonEmptyString.check(Schema.isMaxLength(40)),
  digest: Schema.NullOr(Schema.String),
  base: TemplateBaseTypeSchema,
  category: Schema.NullOr(Schema.String),
  tags: Schema.Array(Schema.String),
  needs: Schema.Array(Schema.String),
  related: Schema.Array(Schema.String),
  author: Schema.NullOr(Schema.String),
  license: Schema.NullOr(Schema.String),
  homepage: Schema.NullOr(Schema.String),
  iconPath: Schema.NullOr(Schema.String),
  previewPaths: Schema.Array(Schema.String),
  inputs: Schema.Array(OpenArtifactTemplateInputField),
  modes: Schema.Array(OpenArtifactTemplateMode),
  i18n: Schema.optionalKey(OpenArtifactTemplateI18n),
  fileCount: NonNegativeInt,
  totalBytes: NonNegativeInt,
  installed: Schema.Boolean,
  installedVersion: Schema.NullOr(Schema.String),
  installedDigest: Schema.NullOr(Schema.String),
  updateAvailable: Schema.Boolean,
  compatibility: OpenArtifactTemplateCompatibility,
});
export type MarketplaceTemplateEntry = typeof MarketplaceTemplateEntry.Type;

export const InstalledTemplateMarketplaceRef = Schema.Struct({
  name: Schema.String,
  slug: Schema.String,
  at: Schema.optionalKey(Schema.String),
});
export type InstalledTemplateMarketplaceRef = typeof InstalledTemplateMarketplaceRef.Type;

export const InstalledTemplateRecord = Schema.Struct({
  id: TrimmedNonEmptyString.check(Schema.isMaxLength(64)),
  uid: TrimmedNonEmptyString.check(Schema.isMaxLength(100)),
  version: TrimmedNonEmptyString.check(Schema.isMaxLength(40)),
  digest: TrimmedNonEmptyString.check(Schema.isMaxLength(128)),
  sha256: Schema.NullOr(Schema.String),
  base: TemplateBaseTypeSchema,
  name: TrimmedNonEmptyString.check(Schema.isMaxLength(120)),
  title: Schema.NullOr(Schema.String),
  summary: Schema.NullOr(Schema.String),
  description: Schema.String,
  author: Schema.NullOr(Schema.String),
  category: Schema.NullOr(Schema.String),
  tags: Schema.Array(Schema.String),
  related: Schema.Array(Schema.String),
  inputs: Schema.Array(OpenArtifactTemplateInputField),
  modes: Schema.Array(OpenArtifactTemplateMode),
  i18n: Schema.optionalKey(OpenArtifactTemplateI18n),
  voiceoverCapability: OpenArtifactTemplateVoiceoverCapability,
  cachedIconDataUrl: Schema.NullOr(Schema.String),
  marketplace: Schema.NullOr(InstalledTemplateMarketplaceRef),
  installedFrom: Schema.NullOr(Schema.String),
});
export type InstalledTemplateRecord = typeof InstalledTemplateRecord.Type;

export const OpenArtifactTemplatesCatalogInput = Schema.Struct({
  fetchMode: Schema.optionalKey(OpenArtifactTemplateFetchMode),
});
export type OpenArtifactTemplatesCatalogInput = typeof OpenArtifactTemplatesCatalogInput.Type;

export const OpenArtifactTemplatesCatalogResult = Schema.Struct({
  entries: Schema.Array(MarketplaceTemplateEntry),
  cachedAt: Schema.NullOr(Schema.String),
  fetchError: Schema.NullOr(Schema.String),
  sourceLabel: Schema.String,
  repo: Schema.String,
});
export type OpenArtifactTemplatesCatalogResult = typeof OpenArtifactTemplatesCatalogResult.Type;

export const OpenArtifactTemplatesInstalledInput = Schema.Struct({});
export type OpenArtifactTemplatesInstalledInput = typeof OpenArtifactTemplatesInstalledInput.Type;

export const OpenArtifactTemplatesInstalledResult = Schema.Struct({
  templates: Schema.Array(InstalledTemplateRecord),
});
export type OpenArtifactTemplatesInstalledResult = typeof OpenArtifactTemplatesInstalledResult.Type;

export const OpenArtifactTemplatesImageInput = Schema.Struct({
  slug: TrimmedNonEmptyString.check(Schema.isMaxLength(64)),
  path: TrimmedNonEmptyString.check(Schema.isMaxLength(256)),
  fetchMode: Schema.optionalKey(OpenArtifactTemplateImageFetchMode),
});
export type OpenArtifactTemplatesImageInput = typeof OpenArtifactTemplatesImageInput.Type;

export const OpenArtifactTemplatesImageResult = Schema.Struct({
  dataUrl: Schema.NullOr(Schema.String),
});
export type OpenArtifactTemplatesImageResult = typeof OpenArtifactTemplatesImageResult.Type;

export const OpenArtifactTemplateSkillSummary = Schema.Struct({
  path: Schema.String,
  chars: NonNegativeInt,
  lines: NonNegativeInt,
  excerpt: Schema.optionalKey(Schema.String),
});
export type OpenArtifactTemplateSkillSummary = typeof OpenArtifactTemplateSkillSummary.Type;

export const OpenArtifactTemplatesPreviewInstallInput = Schema.Struct({
  entryKey: TrimmedNonEmptyString.check(Schema.isMaxLength(128)),
});
export type OpenArtifactTemplatesPreviewInstallInput =
  typeof OpenArtifactTemplatesPreviewInstallInput.Type;

export const OpenArtifactTemplatesPreviewInstallResult = Schema.Struct({
  allowed: Schema.Boolean,
  reasonCode: Schema.optionalKey(OpenArtifactTemplateIncompatibilityReasonCode),
  reasonMessage: Schema.optionalKey(Schema.String),
  sha256: Schema.optionalKey(TemplateSha256Schema),
  id: Schema.String,
  uid: Schema.String,
  name: Schema.String,
  version: Schema.String,
  digest: Schema.String,
  base: Schema.NullOr(TemplateBaseTypeSchema),
  bases: Schema.Array(Schema.String),
  source: Schema.String,
  starterFiles: Schema.Array(Schema.String),
  skillSummary: Schema.NullOr(OpenArtifactTemplateSkillSummary),
  warnings: Schema.Array(Schema.String),
});
export type OpenArtifactTemplatesPreviewInstallResult =
  typeof OpenArtifactTemplatesPreviewInstallResult.Type;

export const OpenArtifactTemplatesInstallInput = Schema.Struct({
  sha256: TemplateSha256Schema,
});
export type OpenArtifactTemplatesInstallInput = typeof OpenArtifactTemplatesInstallInput.Type;

export const OpenArtifactTemplatesInstallResult = Schema.Struct({
  installed: InstalledTemplateRecord,
});
export type OpenArtifactTemplatesInstallResult = typeof OpenArtifactTemplatesInstallResult.Type;

export const OpenArtifactTemplateUpdateChanges = Schema.Struct({
  capabilitiesAdded: Schema.Array(Schema.String),
  capabilitiesRemoved: Schema.Array(Schema.String),
  networkAdded: Schema.Array(Schema.String),
  networkRemoved: Schema.Array(Schema.String),
  skillChanged: Schema.Boolean,
  manifestChanged: Schema.Boolean,
  summary: Schema.Array(Schema.String),
});
export type OpenArtifactTemplateUpdateChanges = typeof OpenArtifactTemplateUpdateChanges.Type;

export const OpenArtifactTemplatesPreviewUpdateInput = Schema.Struct({
  id: TrimmedNonEmptyString.check(Schema.isMaxLength(64)),
});
export type OpenArtifactTemplatesPreviewUpdateInput =
  typeof OpenArtifactTemplatesPreviewUpdateInput.Type;

export const OpenArtifactTemplatesPreviewUpdateResult = Schema.Struct({
  allowed: Schema.Boolean,
  reasonCode: Schema.optionalKey(OpenArtifactTemplateIncompatibilityReasonCode),
  reasonMessage: Schema.optionalKey(Schema.String),
  upToDate: Schema.optionalKey(Schema.Boolean),
  sha256: Schema.optionalKey(TemplateSha256Schema),
  id: Schema.String,
  uid: Schema.String,
  name: Schema.String,
  fromVersion: Schema.String,
  toVersion: Schema.String,
  fromDigest: Schema.String,
  toDigest: Schema.String,
  base: Schema.NullOr(TemplateBaseTypeSchema),
  starterFiles: Schema.Array(Schema.String),
  changes: Schema.NullOr(OpenArtifactTemplateUpdateChanges),
  warnings: Schema.Array(Schema.String),
});
export type OpenArtifactTemplatesPreviewUpdateResult =
  typeof OpenArtifactTemplatesPreviewUpdateResult.Type;

export const OpenArtifactTemplatesApplyUpdateInput = Schema.Struct({
  id: TrimmedNonEmptyString.check(Schema.isMaxLength(64)),
  sha256: TemplateSha256Schema,
});
export type OpenArtifactTemplatesApplyUpdateInput =
  typeof OpenArtifactTemplatesApplyUpdateInput.Type;

export const OpenArtifactTemplatesApplyUpdateResult = Schema.Struct({
  installed: InstalledTemplateRecord,
});
export type OpenArtifactTemplatesApplyUpdateResult =
  typeof OpenArtifactTemplatesApplyUpdateResult.Type;

export const OpenArtifactTemplatesUninstallInput = Schema.Struct({
  id: TrimmedNonEmptyString.check(Schema.isMaxLength(64)),
});
export type OpenArtifactTemplatesUninstallInput = typeof OpenArtifactTemplatesUninstallInput.Type;

export const OpenArtifactTemplatesUninstallResult = Schema.Struct({
  uninstalledId: TrimmedNonEmptyString,
});
export type OpenArtifactTemplatesUninstallResult = typeof OpenArtifactTemplatesUninstallResult.Type;

export const OpenArtifactTemplateAttachmentRef = Schema.Struct({
  inputKey: TrimmedNonEmptyString.check(Schema.isMaxLength(64)),
  id: ChatAttachmentId,
  type: Schema.Literals(["image", "file"]),
  name: TrimmedNonEmptyString.check(Schema.isMaxLength(255)),
  mimeType: TrimmedNonEmptyString.check(Schema.isMaxLength(128)),
  sizeBytes: NonNegativeInt,
});
export type OpenArtifactTemplateAttachmentRef = typeof OpenArtifactTemplateAttachmentRef.Type;

export const OpenArtifactTemplateSubmitInput = Schema.Struct({
  submissionId: TrimmedNonEmptyString.check(Schema.isMaxLength(128)),
  projectId: ProjectId,
  modelSelection: ModelSelection,
  runtimeMode: Schema.optional(RuntimeMode),
  interactionMode: Schema.optional(ProviderInteractionMode),
  templateId: TrimmedNonEmptyString.check(Schema.isMaxLength(64)),
  templateUid: TrimmedNonEmptyString.check(Schema.isMaxLength(100)),
  templateVersion: TrimmedNonEmptyString.check(Schema.isMaxLength(40)),
  templateDigest: TrimmedNonEmptyString.check(Schema.isMaxLength(128)),
  modeId: Schema.NullOr(TrimmedNonEmptyString.check(Schema.isMaxLength(64))),
  inputs: Schema.Record(Schema.String, Schema.Union([Schema.String, Schema.Boolean])),
  userNotes: Schema.String.check(Schema.isMaxLength(16_000)),
  attachments: Schema.Array(OpenArtifactTemplateAttachmentRef).check(Schema.isMaxLength(20)),
});
export type OpenArtifactTemplateSubmitInput = typeof OpenArtifactTemplateSubmitInput.Type;

export const OpenArtifactTemplateSubmitResult = Schema.Union([
  Schema.Struct({
    phase: Schema.Literal("launching"),
    submissionId: Schema.String,
    threadId: ThreadId,
  }),
  Schema.Struct({
    phase: Schema.Literal("message_accepted"),
    submissionId: Schema.String,
    threadId: ThreadId,
    runId: RunId,
    messageId: MessageId,
  }),
  Schema.Struct({
    phase: Schema.Literal("artifact_created"),
    submissionId: Schema.String,
    threadId: ThreadId,
    runId: Schema.NullOr(RunId),
    artifactId: TemplateArtifactIdSchema,
  }),
  Schema.Struct({
    phase: Schema.Literal("ended_without_artifact"),
    submissionId: Schema.String,
    threadId: ThreadId,
    runId: Schema.NullOr(RunId),
    reason: Schema.String,
  }),
]);
export type OpenArtifactTemplateSubmitResult = typeof OpenArtifactTemplateSubmitResult.Type;

export const OpenArtifactTemplateSubmissionStatusInput = Schema.Struct({
  submissionId: TrimmedNonEmptyString.check(Schema.isMaxLength(128)),
});
export type OpenArtifactTemplateSubmissionStatusInput =
  typeof OpenArtifactTemplateSubmissionStatusInput.Type;

export const OpenArtifactTemplateSubmissionStatus = Schema.Union([
  Schema.Struct({
    phase: Schema.Literal("launching"),
    submissionId: Schema.String,
    threadId: ThreadId,
  }),
  Schema.Struct({
    phase: Schema.Literal("message_accepted"),
    submissionId: Schema.String,
    threadId: ThreadId,
    runId: RunId,
    messageId: MessageId,
  }),
  Schema.Struct({
    phase: Schema.Literal("artifact_created"),
    submissionId: Schema.String,
    threadId: ThreadId,
    runId: Schema.NullOr(RunId),
    artifactId: TemplateArtifactIdSchema,
  }),
  Schema.Struct({
    phase: Schema.Literal("ended_without_artifact"),
    submissionId: Schema.String,
    threadId: ThreadId,
    runId: Schema.NullOr(RunId),
    reason: Schema.String,
  }),
  Schema.Struct({
    phase: Schema.Literal("not_found"),
    submissionId: Schema.String,
  }),
]);
export type OpenArtifactTemplateSubmissionStatus = typeof OpenArtifactTemplateSubmissionStatus.Type;

export const OpenArtifactTemplateInstallRequestStatus = Schema.Literals([
  "pending",
  "installed",
  "auto_installed",
  "declined",
  "cancelled",
  "failed",
]);
export type OpenArtifactTemplateInstallRequestStatus =
  typeof OpenArtifactTemplateInstallRequestStatus.Type;

export const OpenArtifactTemplateInstallDecision = Schema.Literals(["install", "decline"]);
export type OpenArtifactTemplateInstallDecision = typeof OpenArtifactTemplateInstallDecision.Type;

export const OpenArtifactTemplateAnswerInstallRequestInput = Schema.Struct({
  threadId: ThreadId,
  turnItemId: TurnItemId,
  decision: OpenArtifactTemplateInstallDecision,
});
export type OpenArtifactTemplateAnswerInstallRequestInput =
  typeof OpenArtifactTemplateAnswerInstallRequestInput.Type;

export const OpenArtifactTemplateAnswerInstallRequestResult = Schema.Struct({
  status: Schema.Literals(["installed", "declined"]),
  installedVersion: Schema.optionalKey(Schema.String),
});
export type OpenArtifactTemplateAnswerInstallRequestResult =
  typeof OpenArtifactTemplateAnswerInstallRequestResult.Type;

export const OpenArtifactTemplateErrorCode = Schema.Literals([
  "unavailable",
  "not_found",
  "invalid_request",
  "conflict",
  "incompatible",
  "template_not_installed",
  "template_digest_changed",
  "already_answered",
  "agent_stopped",
  "install_failed",
]);
export type OpenArtifactTemplateErrorCode = typeof OpenArtifactTemplateErrorCode.Type;

export class OpenArtifactTemplateError extends Schema.TaggedError<OpenArtifactTemplateError>()(
  "OpenArtifactTemplateError",
  {
    code: OpenArtifactTemplateErrorCode,
    message: Schema.String,
    reasonCode: Schema.optionalKey(OpenArtifactTemplateIncompatibilityReasonCode),
    currentVersion: Schema.optionalKey(Schema.String),
    currentDigest: Schema.optionalKey(Schema.String),
  },
) {}
