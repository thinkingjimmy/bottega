/**
 * [INPUT]: Open Artifact template submit payloads, installed template metadata, pending uploaded attachments, `ThreadMessageIntake.launchThread`, and Orchestration V2 command receipts / run state.
 * [OUTPUT]: Durable atomic `template-submissions.json` ledger, two-stage idempotent submission flow (`launching` / `message_accepted` / `artifact_created` / `ended_without_artifact` / `not_found`), 409 conflict checks, crash recovery across 3 failure points, and publish-time digest/dedup hooks.
 * [POS]: Coordinates template form submission and first-artifact creation without duplicate threads, lost attachments, or stuck in-progress states.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Persists template submission bindings atomically alongside the Open Artifact daemon home.
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import { CommandId, MessageId, ProjectId, RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  OpenArtifactId,
  OpenArtifactTemplateError,
  type InstalledTemplateRecord,
  type OpenArtifactTemplateAttachmentRef,
  type OpenArtifactTemplateSubmissionStatus,
  type OpenArtifactTemplateSubmitInput,
  type OpenArtifactTemplateSubmitResult,
} from "@t3tools/contracts/bottega";
import { canonicalJsonDigest } from "@t3tools/contracts/canonicalDigest";
import type { ChatAttachment } from "@t3tools/contracts/chatAttachment";
import type { RuntimeMode } from "@t3tools/contracts/providerPolicy";
import * as KeyedLock from "@t3tools/shared/KeyedLock";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as ServerConfig from "../config.ts";
import * as ThreadLaunch from "../orchestration-v2/ThreadLaunchService.ts";
import * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";
import * as ThreadMessageIntake from "../orchestration-v2/ThreadMessageIntake.ts";
import * as DocumentText from "../provider/DocumentText.ts";

const MAX_SUBMISSION_RECORDS = 1_000;

export const TemplateSubmissionRecordSchema = Schema.Struct({
  submissionId: Schema.String,
  projectId: ProjectId,
  threadId: ThreadId,
  commandId: CommandId,
  messageId: MessageId,
  contentHash: Schema.String,
  templateId: Schema.String,
  templateUid: Schema.String,
  templateVersion: Schema.String,
  templateDigest: Schema.String,
  runId: Schema.NullOr(RunId),
  artifactId: Schema.NullOr(OpenArtifactId),
  createdAt: Schema.String,
  updatedAt: Schema.String,
});
export type TemplateSubmissionRecord = typeof TemplateSubmissionRecordSchema.Type;

const SubmissionLedgerFileSchema = Schema.Struct({
  version: Schema.Literal(1),
  records: Schema.Array(TemplateSubmissionRecordSchema),
});

const decodeLedgerFile = Schema.decodeUnknownOption(SubmissionLedgerFileSchema);
const encodeLedgerFile = Schema.encodeSync(SubmissionLedgerFileSchema);

export interface TemplateSubmissionTestHooks {
  readonly onBeforeLedgerWrite?: (
    submissionId: string,
  ) => Effect.Effect<void, OpenArtifactTemplateError>;
  readonly onLedgerWrite?: (
    filePath: string,
    records: ReadonlyMap<string, TemplateSubmissionRecord>,
  ) => Promise<void>;
  readonly onAfterLedgerBeforeLaunch?: (
    submissionId: string,
  ) => Effect.Effect<void, OpenArtifactTemplateError>;
  readonly onAfterLaunchBeforeRunIdBackfill?: (
    submissionId: string,
    runId: RunId,
  ) => Effect.Effect<void, OpenArtifactTemplateError>;
}

export interface TemplateSubmissionDeps {
  readonly filePath: string;
  readonly getInstalledTemplate: (
    templateId: string,
  ) => Effect.Effect<InstalledTemplateRecord | null, OpenArtifactTemplateError>;
  readonly resolveProjectRuntimeMode?: (
    projectId: ProjectId,
  ) => Effect.Effect<RuntimeMode, OpenArtifactTemplateError>;
  readonly findArtifactIdBySubmissionId?: (
    submissionId: string,
  ) => Effect.Effect<typeof OpenArtifactId.Type | null, OpenArtifactTemplateError>;
  readonly testHooks?: TemplateSubmissionTestHooks | undefined;
}

export type TemplateSubmissionPublishPrep =
  | { readonly kind: "none" }
  | {
      readonly kind: "attach";
      readonly submissionId: string;
      readonly existingArtifactId: typeof OpenArtifactId.Type | null;
    }
  | {
      readonly kind: "reject";
      readonly code: "template_digest_changed" | "template_uninstalled";
      readonly message: string;
    };

export interface TemplateSubmissionStore {
  readonly submit: (
    input: OpenArtifactTemplateSubmitInput,
  ) => Effect.Effect<OpenArtifactTemplateSubmitResult, OpenArtifactTemplateError>;
  readonly getStatus: (
    submissionId: string,
  ) => Effect.Effect<OpenArtifactTemplateSubmissionStatus, OpenArtifactTemplateError>;
  readonly findByRunId: (runId: RunId) => Effect.Effect<TemplateSubmissionRecord | null>;
  readonly prepareSubmissionPublish: (input: {
    readonly threadId: ThreadId;
    readonly runId: RunId;
    readonly templateId?: string | undefined;
  }) => Effect.Effect<TemplateSubmissionPublishPrep>;
  readonly recordArtifactCreated: (input: {
    readonly submissionId: string;
    readonly artifactId: typeof OpenArtifactId.Type;
  }) => Effect.Effect<void>;
}

function computeTemplateSubmissionContentHash(input: OpenArtifactTemplateSubmitInput): string {
  const sortedInputs = Object.fromEntries(
    Object.entries(input.inputs).toSorted(([a], [b]) => a.localeCompare(b)),
  );
  const canonicalPayload = {
    projectId: input.projectId,
    templateId: input.templateId,
    templateUid: input.templateUid,
    templateVersion: input.templateVersion,
    templateDigest: input.templateDigest,
    modeId: input.modeId,
    inputs: sortedInputs,
    userNotes: input.userNotes,
    attachments: input.attachments.map((att) => ({
      inputKey: att.inputKey,
      id: att.id,
      type: att.type,
      name: att.name,
      mimeType: att.mimeType,
      sizeBytes: att.sizeBytes,
    })),
  };
  return canonicalJsonDigest(canonicalPayload);
}

function toChatAttachments(
  refs: ReadonlyArray<OpenArtifactTemplateAttachmentRef>,
): ReadonlyArray<ChatAttachment> {
  return refs.map((ref) =>
    ref.type === "image"
      ? {
          type: "image",
          id: ref.id,
          name: ref.name,
          mimeType: ref.mimeType,
          sizeBytes: ref.sizeBytes,
        }
      : {
          type: "file",
          id: ref.id,
          name: ref.name,
          mimeType: ref.mimeType,
          sizeBytes: ref.sizeBytes,
        },
  );
}

function validateTemplateInputs(
  installed: InstalledTemplateRecord,
  input: OpenArtifactTemplateSubmitInput,
): OpenArtifactTemplateError | null {
  if (installed.modes.length > 0) {
    if (input.modeId === null) {
      return new OpenArtifactTemplateError({
        code: "invalid_request",
        message: "Please choose a creation mode for this template.",
      });
    }
    if (!installed.modes.some((mode) => mode.id === input.modeId)) {
      return new OpenArtifactTemplateError({
        code: "invalid_request",
        message: `Unknown template creation mode "${input.modeId}".`,
      });
    }
  } else if (input.modeId !== null) {
    return new OpenArtifactTemplateError({
      code: "invalid_request",
      message: `Template "${installed.id}" does not declare creation mode "${input.modeId}".`,
    });
  }

  const attachmentsByKey = new Map<string, OpenArtifactTemplateAttachmentRef[]>();
  for (const attachment of input.attachments) {
    const existing = attachmentsByKey.get(attachment.inputKey) ?? [];
    existing.push(attachment);
    attachmentsByKey.set(attachment.inputKey, existing);
  }

  for (const field of installed.inputs) {
    const rawValue = Object.hasOwn(input.inputs, field.id) ? input.inputs[field.id] : undefined;
    const attached = attachmentsByKey.get(field.id) ?? [];

    if (
      field.lockedValue !== undefined &&
      rawValue !== undefined &&
      rawValue !== field.lockedValue
    ) {
      return new OpenArtifactTemplateError({
        code: "invalid_request",
        message: `Field "${field.label}" is locked to "${String(field.lockedValue)}" in this environment.`,
      });
    }

    if (field.type === "boolean") {
      if (rawValue !== undefined && typeof rawValue !== "boolean") {
        return new OpenArtifactTemplateError({
          code: "invalid_request",
          message: `Field "${field.label}" must be true or false.`,
        });
      }
      if (field.required === true && typeof rawValue !== "boolean") {
        return new OpenArtifactTemplateError({
          code: "invalid_request",
          message: `Field "${field.label}" is required.`,
        });
      }
      continue;
    }

    if (rawValue !== undefined && typeof rawValue !== "string") {
      return new OpenArtifactTemplateError({
        code: "invalid_request",
        message: `Field "${field.label}" must be a string.`,
      });
    }

    const trimmed = typeof rawValue === "string" ? rawValue.trim() : "";

    if (field.type === "source" || field.type === "files") {
      if (field.required === true && trimmed.length === 0 && attached.length === 0) {
        return new OpenArtifactTemplateError({
          code: "invalid_request",
          message: `Field "${field.label}" requires text, a link, or an attached file.`,
        });
      }
      continue;
    }

    if (field.type === "select") {
      if (field.required === true && trimmed.length === 0) {
        return new OpenArtifactTemplateError({
          code: "invalid_request",
          message: `Field "${field.label}" is required.`,
        });
      }
      if (
        trimmed.length > 0 &&
        field.options !== undefined &&
        field.options.length > 0 &&
        !field.options.includes(trimmed)
      ) {
        return new OpenArtifactTemplateError({
          code: "invalid_request",
          message: `Field "${field.label}" received unsupported option "${trimmed}".`,
        });
      }
      continue;
    }

    if (field.required === true && trimmed.length === 0) {
      return new OpenArtifactTemplateError({
        code: "invalid_request",
        message: `Field "${field.label}" is required.`,
      });
    }
  }

  return null;
}

/**
 * Formats the initial thread message sent to the agent.
 * Keeps template execution reference and user material clearly separated; the template's
 * own SKILL.md and THIRD_PARTY_NOTICE continue to be delivered by the daemon.
 */
function buildTemplateSubmissionPrompt(
  installed: InstalledTemplateRecord,
  input: OpenArtifactTemplateSubmitInput,
): string {
  const lines: string[] = [
    `Create an artifact using installed template \`open-artifact://type/${installed.id}\` (${installed.name} v${installed.version}).`,
    `Publish directly with \`type_url: "open-artifact://type/${installed.id}"\` and create exactly one artifact for this request.`,
  ];

  const selectedMode =
    input.modeId !== null ? installed.modes.find((mode) => mode.id === input.modeId) : undefined;
  if (selectedMode !== undefined) {
    lines.push(`Mode: ${selectedMode.label} (id: \`${selectedMode.id}\`)`);
    if (selectedMode.prompt && selectedMode.prompt.trim().length > 0) {
      lines.push(`Mode guidance: ${selectedMode.prompt.trim()}`);
    }
  }

  const effectiveInputs: Record<string, string | boolean> = { ...input.inputs };
  let appliedCaptionsFallback = false;
  for (const field of installed.inputs) {
    if (field.lockedValue !== undefined) {
      effectiveInputs[field.id] = field.lockedValue;
      if (field.id === "voice" && field.lockedValue === "captions") {
        appliedCaptionsFallback = true;
      }
    }
  }
  if (
    installed.voiceoverCapability === "none" &&
    (installed.id === "explainer-video" || appliedCaptionsFallback)
  ) {
    effectiveInputs.voice = "captions";
    lines.push(
      "Host environment note: Bottega does not have a Settings -> Models page and has no voiceover generator configured here. Use captions-only (`voice: captions`) without asking the user to configure Settings -> Models.",
    );
  }

  const inputLines: string[] = [];
  for (const field of installed.inputs) {
    const val = Object.hasOwn(effectiveInputs, field.id) ? effectiveInputs[field.id] : undefined;
    if (typeof val === "boolean") {
      inputLines.push(`- ${field.label} (\`${field.id}\`): ${val ? "true" : "false"}`);
    } else if (typeof val === "string" && val.trim().length > 0) {
      inputLines.push(`- ${field.label} (\`${field.id}\`): ${val.trim()}`);
    }
  }
  if (inputLines.length > 0) {
    lines.push("", "User form inputs:", ...inputLines);
  }

  if (input.attachments.length > 0) {
    lines.push(
      "",
      "Attached user files:",
      ...input.attachments.map(
        (attachment) =>
          `- [${attachment.inputKey}] ${attachment.name} (${attachment.mimeType}, ${attachment.sizeBytes} bytes)`,
      ),
    );
  }

  if (input.userNotes.trim().length > 0) {
    lines.push("", "User notes:", input.userNotes.trim());
  }

  return lines.join("\n");
}

async function readLedgerFromDisk(
  filePath: string,
): Promise<Map<string, TemplateSubmissionRecord>> {
  const records = new Map<string, TemplateSubmissionRecord>();
  let raw: string;
  try {
    raw = await NodeFSP.readFile(filePath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException | null)?.code === "ENOENT") {
      return records;
    }
    throw error;
  }
  const parsed: unknown = JSON.parse(raw);
  const decoded = decodeLedgerFile(parsed);
  if (Option.isNone(decoded)) {
    return records;
  }
  for (const record of decoded.value.records.slice(-MAX_SUBMISSION_RECORDS)) {
    records.set(record.submissionId, record);
  }
  return records;
}

async function writeLedgerAtomic(
  filePath: string,
  records: ReadonlyMap<string, TemplateSubmissionRecord>,
): Promise<void> {
  await NodeFSP.mkdir(NodePath.dirname(filePath), { recursive: true });
  const encoded = encodeLedgerFile({
    version: 1,
    records: [...records.values()].slice(-MAX_SUBMISSION_RECORDS),
  });
  const tempPath = `${filePath}.tmp-${NodeCrypto.randomBytes(6).toString("hex")}`;
  const handle = await NodeFSP.open(tempPath, "w", 0o600);
  try {
    await handle.writeFile(`${JSON.stringify(encoded, null, 2)}\n`, "utf8");
    await handle.sync();
  } finally {
    await handle.close();
  }
  await NodeFSP.rename(tempPath, filePath);
}

export const makeTemplateSubmissionStore = Effect.fn("TemplateSubmissionStore.make")(function* (
  deps: TemplateSubmissionDeps,
): Effect.fn.Return<
  TemplateSubmissionStore,
  never,
  | ServerConfig.ServerConfig
  | FileSystem.FileSystem
  | DocumentText.DocumentText
  | ThreadLaunch.ThreadLaunchService
  | ThreadManagement.ThreadManagementService
> {
  const serverConfig = yield* ServerConfig.ServerConfig;
  const fileSystem = yield* FileSystem.FileSystem;
  const documentText = yield* DocumentText.DocumentText;
  const threadLaunch = yield* ThreadLaunch.ThreadLaunchService;
  const threads = yield* ThreadManagement.ThreadManagementService;

  const persistGate = yield* Semaphore.make(1);
  const submissionLocks = yield* KeyedLock.make<string>();
  const activeFlights = new Map<string, ThreadId>();

  const records = yield* Effect.tryPromise({
    try: () => readLedgerFromDisk(deps.filePath),
    catch: (cause) =>
      new OpenArtifactTemplateError({
        code: "unavailable",
        message:
          cause instanceof Error
            ? cause.message
            : "Could not read template submission ledger from disk.",
      }),
  }).pipe(
    Effect.catch((error) =>
      Effect.logWarning("Could not load template submission ledger; starting empty.", {
        filePath: deps.filePath,
        error: error.message,
      }).pipe(Effect.as(new Map<string, TemplateSubmissionRecord>())),
    ),
  );

  const writeSnapshot = (snapshot: ReadonlyMap<string, TemplateSubmissionRecord>) =>
    Effect.tryPromise({
      try: () =>
        deps.testHooks?.onLedgerWrite
          ? deps.testHooks.onLedgerWrite(deps.filePath, snapshot)
          : writeLedgerAtomic(deps.filePath, snapshot),
      catch: (cause) =>
        new OpenArtifactTemplateError({
          code: "unavailable",
          message:
            cause instanceof Error
              ? `Could not persist template submission state: ${cause.message}`
              : "Could not persist template submission state.",
        }),
    });

  const upsertRecord = Effect.fn("TemplateSubmissionStore.upsertRecord")(function* (
    record: TemplateSubmissionRecord,
  ) {
    return yield* persistGate.withPermit(
      Effect.gen(function* () {
        const nextRecords = new Map(records);
        let evictedKey: string | undefined;
        if (nextRecords.size >= MAX_SUBMISSION_RECORDS && !nextRecords.has(record.submissionId)) {
          evictedKey = nextRecords.keys().next().value;
          if (evictedKey !== undefined) nextRecords.delete(evictedKey);
        }
        nextRecords.set(record.submissionId, record);
        // Commit in-memory mutation strictly after atomic persistence succeeds.
        yield* writeSnapshot(nextRecords);
        if (evictedKey !== undefined) records.delete(evictedKey);
        records.set(record.submissionId, record);
        return record;
      }),
    );
  });

  const deleteRecordIfUnaccepted = Effect.fn("TemplateSubmissionStore.deleteRecordIfUnaccepted")(
    function* (submissionId: string) {
      const existing = records.get(submissionId);
      if (!existing) return;
      const accepted = yield* threads
        .hasAcceptedReceipt(existing.commandId)
        .pipe(Effect.orElseSucceed(() => true));
      if (accepted) return;
      yield* persistGate
        .withPermit(
          Effect.gen(function* () {
            if (!records.has(submissionId)) return;
            const nextRecords = new Map(records);
            nextRecords.delete(submissionId);
            yield* writeSnapshot(nextRecords);
            records.delete(submissionId);
          }),
        )
        .pipe(Effect.ignore);
    },
  );

  const checkAcceptedReceipt = (commandId: CommandId) =>
    threads.hasAcceptedReceipt(commandId).pipe(
      Effect.tapError((cause) =>
        Effect.logWarning("Could not verify template submission receipt.", { commandId, cause }),
      ),
      Effect.mapError(
        () =>
          new OpenArtifactTemplateError({
            code: "unavailable",
            message: "Could not verify template submission receipt. Try again.",
          }),
      ),
    );

  const recoverPersistedArtifact = Effect.fn("TemplateSubmissionStore.recoverPersistedArtifact")(
    function* (record: TemplateSubmissionRecord) {
      if (record.artifactId !== null) return record;
      if (!deps.findArtifactIdBySubmissionId) return record;
      const persistedId = yield* deps.findArtifactIdBySubmissionId(record.submissionId);
      if (persistedId === null) return record;
      const nowIso = DateTime.formatIso(yield* DateTime.now);
      return yield* upsertRecord({
        ...record,
        artifactId: persistedId,
        updatedAt: nowIso,
      }).pipe(Effect.orElseSucceed(() => ({ ...record, artifactId: persistedId })));
    },
  );

  const resolveAcceptedPhase = Effect.fn("TemplateSubmissionStore.resolveAcceptedPhase")(function* (
    record: TemplateSubmissionRecord,
    options?: { readonly checkPersistedArtifact?: boolean },
  ): Effect.fn.Return<OpenArtifactTemplateSubmitResult, OpenArtifactTemplateError> {
    if (record.artifactId !== null) {
      return {
        phase: "artifact_created",
        submissionId: record.submissionId,
        threadId: record.threadId,
        runId: record.runId,
        artifactId: record.artifactId,
      };
    }

    const threadRecords = yield* threads
      .getThreadRecords(record.threadId, ["runs"], {
        runForMessageId: record.messageId,
      })
      .pipe(
        Effect.tapError((cause) =>
          Effect.logWarning("Could not read template conversation status.", {
            threadId: record.threadId,
            cause,
          }),
        ),
        Effect.mapError(
          () =>
            new OpenArtifactTemplateError({
              code: "unavailable",
              message: "Could not read template conversation status. Try again.",
            }),
        ),
      );
    let matchedRun = threadRecords.runs.find(
      (candidate) =>
        (record.runId !== null && candidate.id === record.runId) ||
        candidate.userMessageId === record.messageId,
    );
    if (matchedRun === undefined) {
      const fallbackRecords = yield* threads.getThreadRecords(record.threadId, ["runs"]).pipe(
        Effect.tapError((cause) =>
          Effect.logWarning("Could not read template conversation runs.", {
            threadId: record.threadId,
            cause,
          }),
        ),
        Effect.mapError(
          () =>
            new OpenArtifactTemplateError({
              code: "unavailable",
              message: "Could not read template conversation status. Try again.",
            }),
        ),
      );
      matchedRun = fallbackRecords.runs.find(
        (candidate) =>
          (record.runId !== null && candidate.id === record.runId) ||
          candidate.userMessageId === record.messageId,
      );
    }

    let currentRecord = record;
    if (matchedRun !== undefined && currentRecord.runId !== matchedRun.id) {
      const nowIso = DateTime.formatIso(yield* DateTime.now);
      currentRecord = yield* upsertRecord({
        ...currentRecord,
        runId: matchedRun.id,
        updatedAt: nowIso,
      });
    }

    // Perform at most one authoritative persisted-artifact lookup per status/recovery check,
    // and ALWAYS before returning a terminal negative result (even on a fast-finishing fresh submit).
    const shouldCheckPersistedArtifact =
      options?.checkPersistedArtifact !== false ||
      (matchedRun !== undefined && ThreadManagement.isTerminalRunStatus(matchedRun.status));
    if (shouldCheckPersistedArtifact) {
      currentRecord = yield* recoverPersistedArtifact(currentRecord);
      if (currentRecord.artifactId !== null) {
        return {
          phase: "artifact_created",
          submissionId: currentRecord.submissionId,
          threadId: currentRecord.threadId,
          runId: matchedRun?.id ?? currentRecord.runId,
          artifactId: currentRecord.artifactId,
        };
      }
    }

    if (matchedRun === undefined) {
      return yield* new OpenArtifactTemplateError({
        code: "unavailable",
        message: "The template conversation run is not available yet. Try checking status again.",
      });
    }

    if (ThreadManagement.isTerminalRunStatus(matchedRun.status)) {
      const reason =
        matchedRun.status === "failed"
          ? "The agent run failed before creating an artifact."
          : matchedRun.status === "cancelled" || matchedRun.status === "interrupted"
            ? "The run ended before an artifact was created."
            : "The agent finished without creating an artifact.";
      return {
        phase: "ended_without_artifact",
        submissionId: currentRecord.submissionId,
        threadId: currentRecord.threadId,
        runId: matchedRun.id,
        reason,
      };
    }

    return {
      phase: "message_accepted",
      submissionId: currentRecord.submissionId,
      threadId: currentRecord.threadId,
      runId: matchedRun.id,
      messageId: currentRecord.messageId,
    };
  });

  const submit: TemplateSubmissionStore["submit"] = Effect.fn("TemplateSubmissionStore.submit")(
    function* (input) {
      const contentHash = computeTemplateSubmissionContentHash(input);

      // Fast-path conflict & in-flight check before awaiting per-submission lock.
      const preExisting = records.get(input.submissionId);
      if (preExisting !== undefined) {
        if (preExisting.projectId !== input.projectId || preExisting.contentHash !== contentHash) {
          return yield* new OpenArtifactTemplateError({
            code: "conflict",
            message:
              "This submissionId was already used with a different project or template payload.",
          });
        }
        const inFlightThreadId = activeFlights.get(input.submissionId);
        if (inFlightThreadId !== undefined) {
          return {
            phase: "launching",
            submissionId: input.submissionId,
            threadId: inFlightThreadId,
          } satisfies OpenArtifactTemplateSubmitResult;
        }
      }

      return yield* submissionLocks.withLock(
        input.submissionId,
        Effect.gen(function* () {
          const existing = records.get(input.submissionId);
          if (existing !== undefined) {
            if (existing.projectId !== input.projectId || existing.contentHash !== contentHash) {
              return yield* new OpenArtifactTemplateError({
                code: "conflict",
                message:
                  "This submissionId was already used with a different project or template payload.",
              });
            }

            // Authoritative receipt check: recovers transparently after crashes even if the
            // template was subsequently upgraded or uninstalled.
            const alreadyAccepted = yield* checkAcceptedReceipt(existing.commandId);
            if (alreadyAccepted || existing.artifactId !== null) {
              return yield* resolveAcceptedPhase(existing);
            }
          }

          // New submission or crash before orchestration accepted the launch command.
          const installed = yield* deps.getInstalledTemplate(input.templateId);
          if (installed === null) {
            return yield* new OpenArtifactTemplateError({
              code: "template_not_installed",
              message: `Template "${input.templateId}" is not installed on this computer.`,
            });
          }
          if (
            installed.uid !== input.templateUid ||
            installed.digest !== input.templateDigest ||
            installed.version !== input.templateVersion
          ) {
            return yield* new OpenArtifactTemplateError({
              code: "template_digest_changed",
              message: `Template "${installed.name}" changed on this computer. Review the latest options before sending.`,
              currentVersion: installed.version,
              currentDigest: installed.digest,
            });
          }

          const validationError = validateTemplateInputs(installed, input);
          if (validationError !== null) {
            return yield* validationError;
          }

          if (deps.testHooks?.onBeforeLedgerWrite) {
            yield* deps.testHooks.onBeforeLedgerWrite(input.submissionId);
          }

          const nowIso = DateTime.formatIso(yield* DateTime.now);
          const commandId =
            existing?.commandId ?? CommandId.make(`oa-template:${input.submissionId}`);
          const messageId =
            existing?.messageId ?? MessageId.make(`oa-template-msg:${input.submissionId}`);
          const threadId = existing?.threadId ?? ThreadId.make(NodeCrypto.randomUUID());

          const record: TemplateSubmissionRecord = existing ?? {
            submissionId: input.submissionId,
            projectId: input.projectId,
            threadId,
            commandId,
            messageId,
            contentHash,
            templateId: installed.id,
            templateUid: installed.uid,
            templateVersion: installed.version,
            templateDigest: installed.digest,
            runId: null,
            artifactId: null,
            createdAt: nowIso,
            updatedAt: nowIso,
          };

          if (existing === undefined) {
            yield* upsertRecord(record);
          }

          if (deps.testHooks?.onAfterLedgerBeforeLaunch) {
            yield* deps.testHooks.onAfterLedgerBeforeLaunch(input.submissionId);
          }

          const promptText = buildTemplateSubmissionPrompt(installed, input);
          const threadTitle = installed.name.trim().slice(0, 80) || installed.id;
          const resolvedRuntimeMode =
            input.runtimeMode ??
            (deps.resolveProjectRuntimeMode
              ? yield* deps.resolveProjectRuntimeMode(input.projectId)
              : yield* new OpenArtifactTemplateError({
                  code: "unavailable",
                  message: "Could not read project permission settings.",
                }));

          activeFlights.set(input.submissionId, threadId);
          const launched = yield* ThreadMessageIntake.launchThread({
            commandId,
            threadId,
            projectId: input.projectId,
            title: threadTitle,
            modelSelection: input.modelSelection,
            runtimeMode: resolvedRuntimeMode,
            interactionMode: input.interactionMode ?? "default",
            workspaceStrategy: { type: "root" },
            createdBy: "user",
            creationSource: "server",
            initialMessage: {
              messageId,
              text: promptText,
              attachments: toChatAttachments(input.attachments),
            },
          }).pipe(
            Effect.provideService(ServerConfig.ServerConfig, serverConfig),
            Effect.provideService(FileSystem.FileSystem, fileSystem),
            Effect.provideService(DocumentText.DocumentText, documentText),
            Effect.provideService(ThreadLaunch.ThreadLaunchService, threadLaunch),
            Effect.provideService(ThreadManagement.ThreadManagementService, threads),
            Effect.ensuring(
              Effect.sync(() => {
                activeFlights.delete(input.submissionId);
              }),
            ),
            Effect.tapError((error) =>
              error._tag === "AttachmentClaimError"
                ? deleteRecordIfUnaccepted(input.submissionId)
                : Effect.void,
            ),
            Effect.mapError((error) => {
              if (error._tag === "AttachmentClaimError") {
                return new OpenArtifactTemplateError({
                  code: "invalid_request",
                  message: error.message,
                });
              }
              return new OpenArtifactTemplateError({
                code: "unavailable",
                message:
                  "message" in error && typeof error.message === "string"
                    ? error.message
                    : "Could not start the template conversation.",
              });
            }),
          );

          const runId =
            launched.projection.runs.find((run) => run.userMessageId === messageId)?.id ?? null;

          if (runId !== null && deps.testHooks?.onAfterLaunchBeforeRunIdBackfill) {
            yield* deps.testHooks.onAfterLaunchBeforeRunIdBackfill(input.submissionId, runId);
          }

          if (runId !== null) {
            const updatedAt = DateTime.formatIso(yield* DateTime.now);
            const updated = yield* upsertRecord({
              ...record,
              runId,
              updatedAt,
            });
            return yield* resolveAcceptedPhase(updated, { checkPersistedArtifact: false });
          }

          return yield* resolveAcceptedPhase(record, { checkPersistedArtifact: false });
        }),
      );
    },
  );

  const getStatus: TemplateSubmissionStore["getStatus"] = Effect.fn(
    "TemplateSubmissionStore.getStatus",
  )(function* (submissionId) {
    const inFlightThreadId = activeFlights.get(submissionId);
    if (inFlightThreadId !== undefined) {
      return {
        phase: "launching",
        submissionId,
        threadId: inFlightThreadId,
      } satisfies OpenArtifactTemplateSubmissionStatus;
    }

    const record = records.get(submissionId);
    if (record === undefined) {
      return { phase: "not_found", submissionId } satisfies OpenArtifactTemplateSubmissionStatus;
    }

    if (record.artifactId !== null) {
      return {
        phase: "artifact_created",
        submissionId: record.submissionId,
        threadId: record.threadId,
        runId: record.runId,
        artifactId: record.artifactId,
      } satisfies OpenArtifactTemplateSubmissionStatus;
    }

    const accepted = yield* checkAcceptedReceipt(record.commandId);
    if (!accepted) {
      return { phase: "not_found", submissionId } satisfies OpenArtifactTemplateSubmissionStatus;
    }

    return yield* resolveAcceptedPhase(record, { checkPersistedArtifact: true });
  });

  const findByRunId: TemplateSubmissionStore["findByRunId"] = (runId) =>
    Effect.sync(() => {
      for (const record of records.values()) {
        if (record.runId === runId) return record;
      }
      return null;
    });

  const prepareSubmissionPublish: TemplateSubmissionStore["prepareSubmissionPublish"] = Effect.fn(
    "TemplateSubmissionStore.prepareSubmissionPublish",
  )(function* ({ threadId, runId, templateId }) {
    let matched: TemplateSubmissionRecord | undefined;
    for (const record of records.values()) {
      if (record.threadId !== threadId) continue;
      if (record.runId === runId) {
        matched = record;
        break;
      }
      if (record.runId === null) {
        const threadRecords = yield* threads
          .getThreadRecords(threadId, ["runs"], { runForMessageId: record.messageId })
          .pipe(Effect.orElseSucceed(() => null));
        const resolvedRun = threadRecords?.runs.find(
          (candidate) => candidate.userMessageId === record.messageId,
        );
        if (resolvedRun?.id === runId) {
          const nowIso = DateTime.formatIso(yield* DateTime.now);
          matched = yield* upsertRecord({
            ...record,
            runId,
            updatedAt: nowIso,
          }).pipe(Effect.orElseSucceed(() => ({ ...record, runId })));
          break;
        }
      }
    }

    if (matched === undefined) {
      return { kind: "none" } satisfies TemplateSubmissionPublishPrep;
    }
    if (templateId !== undefined && templateId !== matched.templateId) {
      return { kind: "none" } satisfies TemplateSubmissionPublishPrep;
    }
    if (matched.artifactId !== null) {
      return {
        kind: "attach",
        submissionId: matched.submissionId,
        existingArtifactId: matched.artifactId,
      } satisfies TemplateSubmissionPublishPrep;
    }

    const installed = yield* deps
      .getInstalledTemplate(matched.templateId)
      .pipe(Effect.orElseSucceed(() => null));
    if (installed === null) {
      return {
        kind: "reject",
        code: "template_uninstalled",
        message: `Template "${matched.templateId}" was uninstalled before the artifact was created.`,
      } satisfies TemplateSubmissionPublishPrep;
    }
    if (installed.uid !== matched.templateUid || installed.digest !== matched.templateDigest) {
      return {
        kind: "reject",
        code: "template_digest_changed",
        message: `Template "${matched.templateId}" changed on this computer while queued (expected digest ${matched.templateDigest.slice(0, 12)}, found ${installed.digest.slice(0, 12)}).`,
      } satisfies TemplateSubmissionPublishPrep;
    }

    return {
      kind: "attach",
      submissionId: matched.submissionId,
      existingArtifactId: null,
    } satisfies TemplateSubmissionPublishPrep;
  });

  const recordArtifactCreated: TemplateSubmissionStore["recordArtifactCreated"] = Effect.fn(
    "TemplateSubmissionStore.recordArtifactCreated",
  )(function* ({ submissionId, artifactId }) {
    const existing = records.get(submissionId);
    if (existing === undefined || existing.artifactId === artifactId) return;
    const updatedAt = DateTime.formatIso(yield* DateTime.now);
    yield* upsertRecord({
      ...existing,
      artifactId,
      updatedAt,
    }).pipe(Effect.ignore);
  });

  return {
    submit,
    getStatus,
    findByRunId,
    prepareSubmissionPublish,
    recordArtifactCreated,
  };
});
