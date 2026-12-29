/**
 * [INPUT]: Composer references, supported artifact types, and App scopes.
 * [OUTPUT]: Message context records, the built-in skill catalog, and Open Artifact feedback and selections.
 * [POS]: The wire contract for composer context shared by clients and the host.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as Schema from "effect/Schema";

import { SnapShotSource } from "./chatAttachment.ts";

import { AssistantCitation } from "./assistantCitations.ts";
import {
  EnvironmentId,
  ForwardCompatibleArray,
  ForwardCompatibleOptional,
  GuestMessageId,
  GuestShareId,
  NonNegativeInt,
  PositiveInt,
  ThreadId,
  TrimmedNonEmptyString,
  TurnItemId,
} from "./baseSchemas.ts";
import {
  AppRef,
  // bottega: Share Bottega Design option schemas from the Bottega contract module.
  BottegaDesignOptions,
  // bottega: Stashed prompts retain portable attachments and their context records.
  PersistedComposerFileAttachment,
  PersistedComposerImageAttachment,
  PromptStashId,
  isOpenArtifactTypeId,
  OPEN_ARTIFACT_TYPE_IDS,
  OpenArtifactId,
  type OpenArtifactTypeId,
} from "./bottega.ts";
import type { ScopedProjectRef } from "./environment.ts";
import { GUEST_MESSAGE_MAX_LENGTH, GUEST_NAME_MAX_LENGTH } from "./guestShare.ts";

/** Image and file records reference `ChatAttachment` ids, never bytes. */

export const COMPOSER_CONTEXT_KINDS = [
  "image",
  "file",
  "terminal",
  "element",
  "preview-annotation",
  "review-comment",
  "mention",
  "skill",
  // bottega: Built-in skills are resolved by the host before a provider turn.
  "bottega-skill",
  // bottega: A reference carries no row values or source metadata.
  "base-selection",
  "thread",
  "environment",
  "response",
] as const;
export type KnownComposerContextKind = (typeof COMPOSER_CONTEXT_KINDS)[number];

const CONTEXT_ID_MAX_CHARS = 128;
const CONTEXT_ID_PATTERN = /^[a-z0-9_-]+$/i;
const CONTEXT_KIND_PATTERN = /^[a-z][a-z0-9-]{0,39}$/;
const KNOWN_KIND_PATTERN = new RegExp(`^(?!(?:${COMPOSER_CONTEXT_KINDS.join("|")})$)`);

export const COMPOSER_CONTEXT_LABEL_MAX_CHARS = 200;
export const COMPOSER_CONTEXT_TERMINAL_TEXT_MAX_CHARS = 64_000;
const COMPOSER_CONTEXT_ELEMENT_HTML_MAX_CHARS = 8_000;
export const COMPOSER_CONTEXT_ELEMENT_STYLES_MAX_CHARS = 8_000;
export const COMPOSER_CONTEXT_REVIEW_TEXT_MAX_CHARS = 16_000;
export const COMPOSER_CONTEXT_REVIEW_DIFF_MAX_CHARS = 32_000;
export const COMPOSER_CONTEXT_PREVIEW_COMMENT_MAX_CHARS = 8_000;
export const COMPOSER_CONTEXT_PAGE_URL_MAX_CHARS = 2_048;
export const COMPOSER_CONTEXT_PAGE_TITLE_MAX_CHARS = 2_048;
export const COMPOSER_CONTEXT_SHORT_STRING_MAX_CHARS = 2_048;
export const COMPOSER_CONTEXT_TAG_NAME_MAX_CHARS = 255;
export const COMPOSER_CONTEXT_PREVIEW_ELEMENTS_MAX = 50;
export const COMPOSER_CONTEXT_PREVIEW_STYLE_CHANGES_MAX = 200;

export const ComposerContextId = TrimmedNonEmptyString.check(
  Schema.isMaxLength(CONTEXT_ID_MAX_CHARS),
  Schema.isPattern(CONTEXT_ID_PATTERN),
).pipe(Schema.brand("ComposerContextId"));
export type ComposerContextId = typeof ComposerContextId.Type;

export const ComposerContextReferenceId = TrimmedNonEmptyString.check(
  Schema.isMaxLength(CONTEXT_ID_MAX_CHARS),
  Schema.isPattern(CONTEXT_ID_PATTERN),
).pipe(Schema.brand("ComposerContextReferenceId"));
export type ComposerContextReferenceId = typeof ComposerContextReferenceId.Type;

export const ComposerContextKind = TrimmedNonEmptyString.check(
  Schema.isPattern(CONTEXT_KIND_PATTERN),
);
export type ComposerContextKind = typeof ComposerContextKind.Type;

// Duplicates the private ChatAttachmentId rules to avoid an orchestration.ts import cycle.
const ContextAttachmentId = TrimmedNonEmptyString.check(
  Schema.isMaxLength(CONTEXT_ID_MAX_CHARS),
  Schema.isPattern(CONTEXT_ID_PATTERN),
);
const ContextLabel = Schema.String.check(Schema.isMaxLength(COMPOSER_CONTEXT_LABEL_MAX_CHARS));
const BoundedString = (max: number) => Schema.String.check(Schema.isMaxLength(max));
const ShortString = BoundedString(COMPOSER_CONTEXT_SHORT_STRING_MAX_CHARS);
const NullableShortString = Schema.NullOr(ShortString);
const PageUrl = BoundedString(COMPOSER_CONTEXT_PAGE_URL_MAX_CHARS);
const PageTitle = Schema.NullOr(BoundedString(COMPOSER_CONTEXT_PAGE_TITLE_MAX_CHARS));

export const PullRequestContextMetadata = Schema.Struct({
  number: PositiveInt,
  title: ShortString,
  url: ShortString,
  headBranch: ShortString,
  baseBranch: ShortString,
  state: Schema.Literals(["open", "closed", "merged"]),
  isDraft: Schema.Boolean,
});
export type PullRequestContextMetadata = typeof PullRequestContextMetadata.Type;

const recordBase = {
  version: Schema.Literal(1),
  contextId: ComposerContextId,
  label: ContextLabel,
} as const;

const attachmentBinding = {
  attachmentId: ContextAttachmentId,
  name: TrimmedNonEmptyString.check(Schema.isMaxLength(255)),
  mimeType: TrimmedNonEmptyString.check(Schema.isMaxLength(100)),
  sizeBytes: NonNegativeInt,
} as const;

export const ImageContextRecord = Schema.Struct({
  ...recordBase,
  kind: Schema.Literal("image"),
  ...attachmentBinding,
  source: Schema.optional(SnapShotSource),
});
export type ImageContextRecord = typeof ImageContextRecord.Type;

export const FileContextRecord = Schema.Struct({
  ...recordBase,
  kind: Schema.Literal("file"),
  ...attachmentBinding,
});
export type FileContextRecord = typeof FileContextRecord.Type;

export const TerminalContextRecord = Schema.Struct({
  ...recordBase,
  kind: Schema.Literal("terminal"),
  terminalId: TrimmedNonEmptyString.check(Schema.isMaxLength(255)),
  terminalLabel: TrimmedNonEmptyString.check(Schema.isMaxLength(255)),
  lineStart: NonNegativeInt,
  lineEnd: NonNegativeInt,
  text: BoundedString(COMPOSER_CONTEXT_TERMINAL_TEXT_MAX_CHARS),
}).check(Schema.makeFilter((record) => record.lineEnd >= record.lineStart));
export type TerminalContextRecord = typeof TerminalContextRecord.Type;

export const ElementContextSource = Schema.Struct({
  functionName: NullableShortString,
  fileName: NullableShortString,
  lineNumber: Schema.NullOr(NonNegativeInt),
  columnNumber: Schema.NullOr(NonNegativeInt),
});
export type ElementContextSource = typeof ElementContextSource.Type;

export const ElementContextDetails = Schema.Struct({
  pageUrl: PageUrl,
  pageTitle: PageTitle,
  tagName: TrimmedNonEmptyString.check(Schema.isMaxLength(COMPOSER_CONTEXT_TAG_NAME_MAX_CHARS)),
  selector: NullableShortString,
  htmlPreview: BoundedString(COMPOSER_CONTEXT_ELEMENT_HTML_MAX_CHARS),
  componentName: NullableShortString,
  source: Schema.NullOr(ElementContextSource),
  styles: BoundedString(COMPOSER_CONTEXT_ELEMENT_STYLES_MAX_CHARS),
});
export type ElementContextDetails = typeof ElementContextDetails.Type;

export const ElementContextRecord = Schema.Struct({
  ...recordBase,
  kind: Schema.Literal("element"),
  ...ElementContextDetails.fields,
});
export type ElementContextRecord = typeof ElementContextRecord.Type;

// `optionalKey` rejects explicit undefined within one record, so only that record is dropped.
export const PreviewAnnotationContextRecord = Schema.Struct({
  ...recordBase,
  kind: Schema.Literal("preview-annotation"),
  annotationId: ShortString,
  pageUrl: PageUrl,
  pageTitle: PageTitle,
  comment: BoundedString(COMPOSER_CONTEXT_PREVIEW_COMMENT_MAX_CHARS),
  targetSummary: ShortString,
  styleChanges: Schema.Array(ShortString).check(
    Schema.isMaxLength(COMPOSER_CONTEXT_PREVIEW_STYLE_CHANGES_MAX),
  ),
  elements: Schema.optionalKey(
    Schema.Array(ElementContextDetails).check(
      Schema.isMaxLength(COMPOSER_CONTEXT_PREVIEW_ELEMENTS_MAX),
    ),
  ),
  elementIds: Schema.optionalKey(
    Schema.Array(ShortString).check(Schema.isMaxLength(COMPOSER_CONTEXT_PREVIEW_ELEMENTS_MAX)),
  ),
  regionCount: Schema.optionalKey(NonNegativeInt),
  strokeCount: Schema.optionalKey(NonNegativeInt),
  styleChangeDetails: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        targetId: ShortString,
        selector: NullableShortString,
        property: ShortString,
        previousValue: BoundedString(COMPOSER_CONTEXT_ELEMENT_STYLES_MAX_CHARS),
        value: BoundedString(COMPOSER_CONTEXT_ELEMENT_STYLES_MAX_CHARS),
      }),
    ).check(Schema.isMaxLength(COMPOSER_CONTEXT_PREVIEW_STYLE_CHANGES_MAX)),
  ),
  screenshotContextId: Schema.optionalKey(ComposerContextId),
});
export type PreviewAnnotationContextRecord = typeof PreviewAnnotationContextRecord.Type;

export const ReviewCommentContextRecord = Schema.Struct({
  ...recordBase,
  kind: Schema.Literal("review-comment"),
  sectionId: Schema.NonEmptyString.check(Schema.isMaxLength(4_096)),
  sectionTitle: ShortString,
  filePath: Schema.NonEmptyString.check(Schema.isMaxLength(2_048)),
  startIndex: NonNegativeInt,
  endIndex: NonNegativeInt,
  rangeLabel: ShortString,
  text: BoundedString(COMPOSER_CONTEXT_REVIEW_TEXT_MAX_CHARS),
  diff: BoundedString(COMPOSER_CONTEXT_REVIEW_DIFF_MAX_CHARS),
  fenceLanguage: Schema.optionalKey(BoundedString(64)),
  pullRequest: Schema.optionalKey(PullRequestContextMetadata),
}).check(Schema.makeFilter((record) => record.endIndex >= record.startIndex));
export type ReviewCommentContextRecord = typeof ReviewCommentContextRecord.Type;

export const MentionContextRecord = Schema.Struct({
  ...recordBase,
  kind: Schema.Literal("mention"),
  path: Schema.NonEmptyString.check(Schema.isMaxLength(2_048)),
});
export type MentionContextRecord = typeof MentionContextRecord.Type;

export const SkillContextRecord = Schema.Struct({
  ...recordBase,
  kind: Schema.Literal("skill"),
  name: TrimmedNonEmptyString.check(Schema.isMaxLength(255)),
});
export type SkillContextRecord = typeof SkillContextRecord.Type;

// bottega: Design keeps its existing three-option skill. The other artifact IDs name creation skills.
const OPEN_ARTIFACT_CREATE_PREFIX = "open-artifact-create-";
export function openArtifactCreationKey<Type extends OpenArtifactTypeId>(
  type: Type,
): `${typeof OPEN_ARTIFACT_CREATE_PREFIX}${Type}` {
  return `${OPEN_ARTIFACT_CREATE_PREFIX}${type}`;
}

export type BottegaComposerSkillId =
  | "create-app"
  | "design-options"
  | "use-base"
  // bottega: Built-in UI journey review workflow (/review-ui).
  | "ui-review"
  | `${typeof OPEN_ARTIFACT_CREATE_PREFIX}${Exclude<OpenArtifactTypeId, "design">}`;

export const BOTTEGA_COMPOSER_SKILLS: ReadonlyArray<BottegaComposerSkillId> = [
  "create-app",
  ...OPEN_ARTIFACT_TYPE_IDS.map((type) =>
    type === "design" ? "design-options" : openArtifactCreationKey(type),
  ),
  "use-base",
  // bottega: Built-in UI journey review workflow (/review-ui).
  "ui-review",
];

export function openArtifactTypeForComposerSkill(skillId: string): OpenArtifactTypeId | undefined {
  if (skillId === "design-options") return "design";
  if (!skillId.startsWith(OPEN_ARTIFACT_CREATE_PREFIX)) return undefined;
  const type = skillId.slice(OPEN_ARTIFACT_CREATE_PREFIX.length);
  return type !== "design" && isOpenArtifactTypeId(type) ? type : undefined;
}

export const BottegaAppEditTarget = Schema.Struct({
  ...AppRef.fields,
  environmentId: EnvironmentId,
});
export type BottegaAppEditTarget = typeof BottegaAppEditTarget.Type;
export const BottegaSkillContextRecord = Schema.Struct({
  ...recordBase,
  kind: Schema.Literal("bottega-skill"),
  skillId: TrimmedNonEmptyString.check(Schema.isMaxLength(64)),
  // Older messages can display their chip, but the host requires both scope IDs to resolve it.
  target: Schema.optional(
    Schema.Struct({
      appId: AppRef.fields.appId,
      environmentId: Schema.optionalKey(BottegaAppEditTarget.fields.environmentId),
      projectId: Schema.optionalKey(AppRef.fields.projectId),
    }),
  ),
  // bottega: Optional design layout mode and style preset for the design-options skill.
  designOptions: Schema.optionalKey(BottegaDesignOptions),
});
export type BottegaSkillContextRecord = typeof BottegaSkillContextRecord.Type;

const bottegaSkillIds = new Set<string>(BOTTEGA_COMPOSER_SKILLS);
const isScopedAppEditTarget = Schema.is(BottegaAppEditTarget);

export function isBottegaSkillForProject(
  record: BottegaSkillContextRecord,
  project: ScopedProjectRef | undefined,
): boolean {
  if (!bottegaSkillIds.has(record.skillId)) return false;
  const target = record.target;
  return (
    target === undefined ||
    (record.skillId === "create-app" &&
      project !== undefined &&
      target.environmentId === project.environmentId &&
      target.projectId === project.projectId &&
      isScopedAppEditTarget(target))
  );
}

export const ThreadContextRecord = Schema.Struct({
  ...recordBase,
  kind: Schema.Literal("thread"),
  environmentId: EnvironmentId,
  threadId: ThreadId,
  title: ContextLabel,
});
export type ThreadContextRecord = typeof ThreadContextRecord.Type;

/**
 * One of the user's machines (a T3 Code environment), mentioned so the agent
 * links it or works there. Only identity travels: the agent links it by id,
 * and the user's client supplies its addresses.
 */
export const EnvironmentContextRecord = Schema.Struct({
  ...recordBase,
  kind: Schema.Literal("environment"),
  environmentId: EnvironmentId,
});
export type EnvironmentContextRecord = typeof EnvironmentContextRecord.Type;

/**
 * An earlier assistant response the user is replying to. Only its identity and opening travel:
 * the agent rereads the rest by item id, so a reply costs the same however long the response is.
 */
export const ResponseContextRecord = Schema.Struct({
  ...recordBase,
  kind: Schema.Literal("response"),
  /** Where the response is and how it starts, as the reader saw it. */
  citation: AssistantCitation,
  itemId: TurnItemId,
  /** The subagents whose results that response reported on. */
  subagents: Schema.optional(
    Schema.Array(
      Schema.Struct({
        threadId: ThreadId,
        title: ContextLabel,
        /** Set when the subagent's thread lives on a linked environment. */
        environmentId: Schema.optional(EnvironmentId),
      }),
    ).check(Schema.isMaxLength(20)),
  ),
});
export type ResponseContextRecord = typeof ResponseContextRecord.Type;

const isJson = Schema.is(Schema.Json);

/** Excludes known discriminators so malformed known records fail their own schema. */
export const UnknownContextRecord = Schema.Struct({
  ...recordBase,
  kind: ComposerContextKind.check(Schema.isPattern(KNOWN_KIND_PATTERN)),
  payload: Schema.Unknown.check(
    Schema.makeFilter((payload) => {
      let encoded: string | undefined;
      try {
        encoded = JSON.stringify(payload);
      } catch {
        return false;
      }
      return encoded !== undefined && encoded.length <= 64_000 && isJson(payload);
    }),
  ),
});
export type UnknownContextRecord = typeof UnknownContextRecord.Type;

// bottega: The host resolves the opaque reference in the original conversation.
export const BaseSelectionContextRecord = Schema.Struct({
  ...recordBase,
  kind: Schema.Literal("base-selection"),
});
export const KnownComposerContextRecord = Schema.Union([
  ImageContextRecord,
  FileContextRecord,
  TerminalContextRecord,
  ElementContextRecord,
  PreviewAnnotationContextRecord,
  ReviewCommentContextRecord,
  MentionContextRecord,
  SkillContextRecord,
  // bottega: Preserve built-in skill choices in the message history.
  BottegaSkillContextRecord,
  // bottega: A Base selection grants no access by itself.
  BaseSelectionContextRecord,
  ThreadContextRecord,
  EnvironmentContextRecord,
  ResponseContextRecord,
]);
export type KnownComposerContextRecord = typeof KnownComposerContextRecord.Type;

export const ComposerContextRecord = Schema.Union([
  ...KnownComposerContextRecord.members,
  UnknownContextRecord,
]);
export type ComposerContextRecord = typeof ComposerContextRecord.Type;

// bottega: Only finished entries travel between computers.
export const StashedPrompt = Schema.Struct({
  id: PromptStashId,
  createdAt: Schema.String,
  prompt: Schema.String,
  attachments: Schema.Array(PersistedComposerImageAttachment),
  files: Schema.optionalKey(Schema.Array(PersistedComposerFileAttachment)),
  droppedImageNames: Schema.Array(Schema.String),
  unreadableImageNames: Schema.optionalKey(Schema.Array(Schema.String)),
  records: Schema.optionalKey(ForwardCompatibleArray(ComposerContextRecord)),
});
export type StashedPrompt = typeof StashedPrompt.Type;
export const SharedStashedPrompt = StashedPrompt.check(
  Schema.makeFilter((entry) =>
    entry.attachments.every((image) => /^data:image\/[\w.+-]+;base64,/i.test(image.dataUrl)),
  ),
);

export const COMPOSER_CONTEXT_MAX_RECORDS = 200;
const COMPOSER_CONTEXT_MAX_SERIALIZED_CHARS = 16_000_000;

/**
 * Marks a user message as a guest's, sent by the owner. The message `text` keeps the attributed
 * form the agent reads; clients show `text` here with `name` beside it. Only the server sets it.
 */
export const GuestMessageAttribution = Schema.Struct({
  guestMessageId: GuestMessageId,
  name: TrimmedNonEmptyString.check(Schema.isMaxLength(GUEST_NAME_MAX_LENGTH)),
  text: Schema.String.check(Schema.isMaxLength(GUEST_MESSAGE_MAX_LENGTH)),
  /** The link the guest used. Only that link's guest may load the message's files. */
  shareId: Schema.optional(GuestShareId),
});
export type GuestMessageAttribution = typeof GuestMessageAttribution.Type;

const OpenArtifactFeedbackLabel = Schema.NonEmptyString.check(Schema.isMaxLength(200));
const LegacyDesignSelection = Schema.Struct({
  kind: Schema.Literals(["elements", "artboards"]),
  count: PositiveInt,
  artboards: Schema.Array(OpenArtifactFeedbackLabel).check(Schema.isMaxLength(5)),
  items: Schema.Array(
    Schema.Struct({
      kind: Schema.Literals(["text", "image", "shape", "line", "other", "artboard"]),
      label: Schema.optionalKey(OpenArtifactFeedbackLabel),
    }),
  ).check(Schema.isMaxLength(5)),
});

// bottega: The daemon normalizes these snapshots to the upstream 4 KiB wire budget.
export const OpenArtifactSelectionSnapshot = Schema.Struct({
  kind: Schema.NonEmptyString,
  label: Schema.NonEmptyString,
  count: PositiveInt,
  items: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        id: Schema.NonEmptyString,
        kind: Schema.optionalKey(Schema.NonEmptyString),
        label: Schema.optionalKey(Schema.NonEmptyString),
      }),
    ).check(Schema.isMaxLength(20)),
  ),
  where: Schema.optionalKey(Schema.NonEmptyString),
  text: Schema.optionalKey(Schema.NonEmptyString),
}).check(
  Schema.makeFilter(
    (snapshot) => new TextEncoder().encode(JSON.stringify(snapshot)).length <= 4096,
  ),
);

export const OpenArtifactFeedbackEntry = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("note"),
    note: Schema.NonEmptyString,
    selection: ForwardCompatibleOptional(
      Schema.Union([OpenArtifactSelectionSnapshot, LegacyDesignSelection]),
    ),
  }),
  Schema.Struct({
    kind: Schema.Literal("action"),
    action: Schema.Literals(["design-repair", "sheet-import", "sheet-refresh"]),
  }),
  Schema.Struct({ kind: Schema.Literal("legacy") }),
]);
export type OpenArtifactFeedbackEntry = typeof OpenArtifactFeedbackEntry.Type;

/** The authenticated host sets this snapshot. The original prompt remains in message text. */
export const OpenArtifactFeedback = Schema.Struct({
  artifactId: OpenArtifactId,
  title: OpenArtifactFeedbackLabel,
  sourceCard: Schema.optionalKey(Schema.Struct({ threadId: ThreadId, itemId: TurnItemId })),
  entries: Schema.Array(OpenArtifactFeedbackEntry).check(Schema.isMinLength(1)),
});
export type OpenArtifactFeedback = typeof OpenArtifactFeedback.Type;

/** Structured context riding on a user message. Undecodable records are dropped, not fatal. */
export const OrchestrationMessageContext = Schema.Struct({
  version: Schema.Literal(1),
  guest: Schema.optional(GuestMessageAttribution),
  // bottega: Carry the host's display snapshot separately from the agent prompt.
  artifactFeedback: ForwardCompatibleOptional(OpenArtifactFeedback),
  records: Schema.Array(Schema.Unknown)
    .check(
      Schema.isMaxLength(COMPOSER_CONTEXT_MAX_RECORDS),
      Schema.makeFilter((records) => {
        try {
          return JSON.stringify(records).length <= COMPOSER_CONTEXT_MAX_SERIALIZED_CHARS;
        } catch {
          return false;
        }
      }),
    )
    .pipe(Schema.decodeTo(ForwardCompatibleArray(ComposerContextRecord)))
    .check(
      Schema.makeFilter(
        (records) => new Set(records.map((record) => record.contextId)).size === records.length,
      ),
    ),
});
export type OrchestrationMessageContext = typeof OrchestrationMessageContext.Type;
