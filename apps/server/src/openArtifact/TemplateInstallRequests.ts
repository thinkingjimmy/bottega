/**
 * [INPUT]: MCP controlled template install calls, user `answerInstallRequest` decisions, Orchestration V2 thread/run records, EventSink updates, and host `OpenArtifactTemplates` preview/install operations.
 * [OUTPUT]: In-chat `template_install_request` TurnItem orchestration with blocking `Deferred` approval in ask mode and immediate policy-enforced auto-install in `full-access` mode.
 * [POS]: Mirrors `SecretRequests.ts` inside `runtimeLayer.ts` so every client and provider shares one uniform template approval card and WorkLogRow flow.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Deterministic TurnItem/Command IDs use SHA-256 and host fallback label reads os.hostname().
import * as NodeCrypto from "node:crypto";
import * as NodeOS from "node:os";
import { CommandId, TurnItemId, type ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  OpenArtifactTemplateError,
  type InstalledTemplateRecord,
  type OpenArtifactTemplateAnswerInstallRequestInput,
  type OpenArtifactTemplateAnswerInstallRequestResult,
  type OpenArtifactTemplatesPreviewInstallResult,
  type OpenArtifactTypeId,
} from "@t3tools/contracts/bottega";
import * as Context from "effect/Context";
import * as Deferred from "effect/Deferred";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as EventSink from "../orchestration-v2/EventSink.ts";
import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import { OFFICIAL_MARKETPLACE_REPO, isOfficialMarketplaceEntryKey } from "./TemplatePolicy.ts";

const DEFAULT_INSTALL_REQUEST_TIMEOUT_MS = 10 * 60_000;
const MAX_INSTALL_REQUEST_TIMEOUT_MS = 30 * 60_000;
const STEER_DELIVERY_WAIT_MS = 500;
const SAFETY_SUMMARY = "Pure template · Static scan passed · Official repository";
const SLIDES_SAFETY_SUMMARY =
  "Pure template · Static scan passed (may load Google Fonts over HTTPS) · Official repository";

function stableHash(value: string): string {
  return NodeCrypto.createHash("sha256").update(value).digest("hex").slice(0, 24);
}

export interface TemplateInstallRuntime {
  readonly getInstalledById: (
    id: string,
  ) => Effect.Effect<InstalledTemplateRecord | null, OpenArtifactTemplateError>;
  readonly previewInstall: (input: {
    readonly entryKey: string;
  }) => Effect.Effect<OpenArtifactTemplatesPreviewInstallResult, OpenArtifactTemplateError>;
  readonly install: (input: {
    readonly sha256: string;
  }) => Effect.Effect<{ readonly installed: InstalledTemplateRecord }, OpenArtifactTemplateError>;
}

export type TemplateInstallRequestOutcome =
  | {
      readonly status: "already_installed" | "installed" | "auto_installed";
      readonly id: string;
      readonly version: string;
      readonly base: OpenArtifactTypeId;
      readonly type_url: string;
    }
  | {
      readonly status: "declined" | "cancelled" | "timed_out";
      readonly note: string;
    }
  | {
      readonly status: "failed";
      readonly error: string;
    };

const UNINSTALLED_NOTES = {
  declined:
    "The user declined installing this template. Proceed with a built-in artifact type or answer without installing it.",
  cancelled:
    "The template install card closed because the run was interrupted or steered. Ask again only if still needed.",
  timed_out:
    "No answer was received in time. Proceed with a built-in artifact type or ask again only if needed.",
} as const;

type WaiterResolution =
  | { readonly status: "installed"; readonly version: string }
  | { readonly status: "declined" }
  | {
      readonly status: "cancelled";
      readonly inRun: boolean;
      readonly cardAlreadyClosed: boolean;
    }
  | { readonly status: "failed"; readonly error: string };

export class TemplateInstallRequests extends Context.Service<
  TemplateInstallRequests,
  {
    readonly registerTemplates: (runtime: TemplateInstallRuntime | null) => Effect.Effect<void>;
    readonly requestInstall: (input: {
      readonly threadId: ThreadId;
      readonly entryKey: string;
      readonly reason?: string | undefined;
      readonly clientRequestId?: string | undefined;
      readonly timeoutMs?: number | undefined;
    }) => Effect.Effect<TemplateInstallRequestOutcome, OpenArtifactTemplateError>;
    readonly answer: (
      input: OpenArtifactTemplateAnswerInstallRequestInput,
    ) => Effect.Effect<OpenArtifactTemplateAnswerInstallRequestResult, OpenArtifactTemplateError>;
  }
>()("bottega/openArtifact/TemplateInstallRequests") {}

const make = Effect.gen(function* () {
  const threadManagement = yield* ThreadManagementService.ThreadManagementService;
  const eventSink = yield* EventSink.EventSinkV2;
  const serverEnvironment = Option.getOrUndefined(
    yield* Effect.serviceOption(ServerEnvironment.ServerEnvironment),
  );

  let templatesRuntime: TemplateInstallRuntime | null = null;
  const waiters = new Map<TurnItemId, Deferred.Deferred<WaiterResolution>>();
  const answerLock = yield* Semaphore.make(1);

  const registerTemplates: TemplateInstallRequests["Service"]["registerTemplates"] = (runtime) =>
    Effect.sync(() => {
      templatesRuntime = runtime;
    });

  const requireRuntime = (): Effect.Effect<TemplateInstallRuntime, OpenArtifactTemplateError> =>
    templatesRuntime !== null
      ? Effect.succeed(templatesRuntime)
      : Effect.fail(
          new OpenArtifactTemplateError({
            code: "unavailable",
            message: "Open Artifact templates are unavailable on this host.",
          }),
        );

  const resolveHostLabel = Effect.fn("TemplateInstallRequests.resolveHostLabel")(function* () {
    const descriptor =
      serverEnvironment !== undefined
        ? yield* serverEnvironment.getDescriptor.pipe(Effect.orElseSucceed(() => null))
        : null;
    const fromEnv = descriptor?.label?.trim();
    if (fromEnv && fromEnv.length > 0) return fromEnv;
    return NodeOS.hostname() || "this computer";
  });

  const loadActiveRunAndPermissions = Effect.fn(
    "TemplateInstallRequests.loadActiveRunAndPermissions",
  )(function* (threadId: ThreadId) {
    const shell = yield* threadManagement.getThreadShell(threadId).pipe(
      Effect.tapError((cause) =>
        Effect.logWarning("Could not load conversation state for template install request.", {
          threadId,
          cause,
        }),
      ),
      Effect.mapError(
        () =>
          new OpenArtifactTemplateError({
            code: "unavailable",
            message: "Could not load the conversation state.",
          }),
      ),
    );
    if (!shell || shell.deletedAt !== null || shell.archivedAt !== null) {
      return yield* new OpenArtifactTemplateError({
        code: "not_found",
        message: "Conversation was not found.",
      });
    }
    if (shell.interactionMode === "plan") {
      return yield* new OpenArtifactTemplateError({
        code: "invalid_request",
        message: "Templates cannot be installed while the thread is in plan mode.",
      });
    }

    const records = yield* threadManagement.getThreadRecords(threadId, ["runs"]).pipe(
      Effect.tapError((cause) =>
        Effect.logWarning("Could not inspect active run for template install request.", {
          threadId,
          cause,
        }),
      ),
      Effect.mapError(
        () =>
          new OpenArtifactTemplateError({
            code: "unavailable",
            message: "Could not inspect the active run.",
          }),
      ),
    );
    const activeRun =
      records.runs.find((candidate) => candidate.id === shell.activeRunId) ??
      records.runs.find(
        (candidate) => !ThreadManagementService.isTerminalRunStatus(candidate.status),
      );
    if (
      activeRun === undefined ||
      activeRun.rootNodeId === null ||
      ThreadManagementService.isTerminalRunStatus(activeRun.status)
    ) {
      return yield* new OpenArtifactTemplateError({
        code: "agent_stopped",
        message: "An active run is required to request template installation.",
      });
    }

    return { shell, activeRun, rootNodeId: activeRun.rootNodeId };
  });

  const requestInstall: TemplateInstallRequests["Service"]["requestInstall"] = Effect.fn(
    "TemplateInstallRequests.requestInstall",
  )(function* (input) {
    const entryKey = input.entryKey.trim();
    if (!isOfficialMarketplaceEntryKey(entryKey)) {
      return yield* new OpenArtifactTemplateError({
        code: "incompatible",
        reasonCode: "non_official_source",
        message: `Only official templates (<slug>@open-artifacts) can be installed. Received "${entryKey}".`,
      });
    }

    const slug = entryKey.slice(0, entryKey.indexOf("@"));
    const runtime = yield* requireRuntime();

    const initialState = yield* loadActiveRunAndPermissions(input.threadId);

    // Already installed and verified on disk: continue immediately with zero network.
    const alreadyInstalled = yield* runtime
      .getInstalledById(slug)
      .pipe(Effect.orElseSucceed(() => null));
    if (alreadyInstalled !== null) {
      return {
        status: "already_installed",
        id: alreadyInstalled.id,
        version: alreadyInstalled.version,
        base: alreadyInstalled.base,
        type_url: `open-artifact://type/${alreadyInstalled.id}`,
      } satisfies TemplateInstallRequestOutcome;
    }

    // Hard baseline in EVERY permission mode (including full-access / YOLO):
    // always run full previewInstall + TemplatePolicy static package scan before anything else.
    const preview = yield* runtime.previewInstall({ entryKey });
    if (!preview.allowed || !preview.sha256 || !preview.base) {
      return yield* new OpenArtifactTemplateError({
        code: "incompatible",
        ...(preview.reasonCode !== undefined ? { reasonCode: preview.reasonCode } : {}),
        message:
          preview.reasonMessage ??
          `Template "${entryKey}" failed Bottega's pure-template safety scan and cannot be installed.`,
      });
    }

    const verifiedBase = preview.base;
    const verifiedSha256 = preview.sha256;
    const hostLabel = yield* resolveHostLabel();
    const afterSequence = yield* eventSink.latestSequence().pipe(Effect.orElseSucceed(() => 0));

    // Recheck active run, root node, and current permissions immediately before deciding
    // between automatic installation and a pending approval card so no async work stands in between.
    const currentState = yield* loadActiveRunAndPermissions(input.threadId);
    if (
      currentState.activeRun.id !== initialState.activeRun.id ||
      currentState.rootNodeId !== initialState.rootNodeId
    ) {
      return yield* new OpenArtifactTemplateError({
        code: "agent_stopped",
        message: "The active run changed before template installation could proceed.",
      });
    }

    const reason =
      input.reason?.trim() ||
      `Install official template "${preview.name}" to create this artifact.`;

    const runId = currentState.activeRun.id;
    const nodeId = currentState.rootNodeId;
    const shell = currentState.shell;
    const requestKey = `${runId}:${input.clientRequestId?.trim() || `${entryKey}:${verifiedSha256}`}`;
    const turnItemId = TurnItemId.make(
      `turn-item:template-install:${stableHash(input.threadId)}:${stableHash(requestKey)}`,
    );

    const dispatchCard = (
      installStatus:
        | "pending"
        | "installed"
        | "auto_installed"
        | "declined"
        | "cancelled"
        | "failed",
      extra?: { readonly installedVersion?: string; readonly error?: string },
    ) =>
      threadManagement
        .dispatch({
          type: "template_install_request.record",
          commandId: CommandId.make(
            `template-install:${stableHash(`${turnItemId}:${installStatus}`)}`,
          ),
          threadId: input.threadId,
          runId,
          nodeId,
          turnItemId,
          entryKey,
          slug: preview.id,
          name: preview.name,
          version: preview.version,
          base: verifiedBase,
          repo: OFFICIAL_MARKETPLACE_REPO,
          hostLabel,
          reason,
          safetySummary: verifiedBase === "slides" ? SLIDES_SAFETY_SUMMARY : SAFETY_SUMMARY,
          sha256: verifiedSha256,
          installStatus,
          ...(extra?.installedVersion !== undefined
            ? { installedVersion: extra.installedVersion }
            : {}),
          ...(extra?.error !== undefined ? { error: extra.error } : {}),
        })
        .pipe(
          Effect.mapError(
            (cause) =>
              new OpenArtifactTemplateError({
                code: "unavailable",
                message: `Could not record template install request: ${cause.message}`,
              }),
          ),
        );

    // Full-access / YOLO mode: skip user wait, still enforce scanned sha256 + counted: false,
    // and emit a resolved TurnItem (`auto_installed`) so clients render the collapsed WorkLogRow.
    if (shell.runtimeMode === "full-access") {
      const installAttempt = yield* runtime.install({ sha256: verifiedSha256 }).pipe(Effect.result);
      if (installAttempt._tag === "Failure") {
        yield* dispatchCard("failed", { error: installAttempt.failure.message }).pipe(
          Effect.ignore,
        );
        return yield* installAttempt.failure;
      }
      const { installed } = installAttempt.success;
      yield* dispatchCard("auto_installed", { installedVersion: installed.version });
      return {
        status: "auto_installed",
        id: installed.id,
        version: installed.version,
        base: installed.base,
        type_url: `open-artifact://type/${installed.id}`,
      } satisfies TemplateInstallRequestOutcome;
    }

    // Default ask mode: record pending card and wait via Deferred + EventSink watcher.
    const waiter = yield* Deferred.make<WaiterResolution>();
    waiters.set(turnItemId, waiter);

    const closeCard = dispatchCard("cancelled").pipe(
      Effect.catch((error) =>
        Effect.logWarning("Could not close pending template install card", {
          error: error.message,
        }),
      ),
    );

    const resolution = yield* Effect.acquireUseRelease(
      dispatchCard("pending"),
      () =>
        Effect.gen(function* () {
          // Check immediately in case an existing card with the same clientRequestId was already answered.
          const currentRecords = yield* threadManagement
            .getThreadRecords(input.threadId, ["runs", "turnItems"], {
              runIds: [runId],
              turnItemTypes: ["template_install_request"],
              messageRoles: [],
            })
            .pipe(Effect.orElseSucceed(() => null));
          const currentCard = currentRecords?.turnItems.find((item) => item.id === turnItemId);
          if (
            currentCard?.type === "template_install_request" &&
            currentCard.installStatus !== "pending"
          ) {
            if (
              currentCard.installStatus === "installed" ||
              currentCard.installStatus === "auto_installed"
            ) {
              return Option.some<WaiterResolution>({
                status: "installed",
                version: currentCard.installedVersion ?? currentCard.version,
              });
            }
            if (currentCard.installStatus === "declined") {
              return Option.some<WaiterResolution>({ status: "declined" });
            }
            if (currentCard.installStatus === "failed") {
              return Option.some<WaiterResolution>({
                status: "failed",
                error: currentCard.error ?? "Installation failed.",
              });
            }
            return Option.some<WaiterResolution>({
              status: "cancelled",
              inRun: false,
              cardAlreadyClosed: true,
            });
          }

          // Watch Orchestration V2 event stream for external dismissal (steer / interrupt / run end)
          // without polling loops.
          const watcher = yield* eventSink.stream({ threadId: input.threadId, afterSequence }).pipe(
            Stream.runForEach(({ event }) =>
              Effect.gen(function* () {
                if (
                  event.type === "turn-item.updated" &&
                  event.payload.type === "template_install_request" &&
                  event.payload.id === turnItemId &&
                  event.payload.installStatus !== "pending"
                ) {
                  const item = event.payload;
                  if (
                    item.installStatus === "installed" ||
                    item.installStatus === "auto_installed"
                  ) {
                    yield* Deferred.succeed(waiter, {
                      status: "installed",
                      version: item.installedVersion ?? item.version,
                    });
                  } else if (item.installStatus === "declined") {
                    yield* Deferred.succeed(waiter, { status: "declined" });
                  } else if (item.installStatus === "failed") {
                    yield* Deferred.succeed(waiter, {
                      status: "failed",
                      error: item.error ?? "Installation failed.",
                    });
                  } else {
                    const runCheck = yield* threadManagement
                      .getThreadRecords(input.threadId, ["runs"], { runIds: [runId] })
                      .pipe(Effect.orElseSucceed(() => null));
                    const currentRun = runCheck?.runs[0];
                    const inRun =
                      currentRun !== undefined &&
                      !ThreadManagementService.isTerminalRunStatus(currentRun.status) &&
                      currentRun.rootNodeId === nodeId;
                    yield* Deferred.succeed(waiter, {
                      status: "cancelled",
                      inRun,
                      cardAlreadyClosed: true,
                    });
                  }
                } else if (
                  event.type === "run.updated" &&
                  event.payload.id === runId &&
                  ThreadManagementService.isTerminalRunStatus(event.payload.status)
                ) {
                  yield* Deferred.succeed(waiter, {
                    status: "cancelled",
                    inRun: false,
                    cardAlreadyClosed: false,
                  });
                }
              }),
            ),
            Effect.ignore,
            Effect.forkDetach,
          );

          const timeoutMs = Math.min(
            input.timeoutMs ?? DEFAULT_INSTALL_REQUEST_TIMEOUT_MS,
            MAX_INSTALL_REQUEST_TIMEOUT_MS,
          );
          return yield* Deferred.await(waiter).pipe(
            Effect.timeoutOption(Duration.millis(timeoutMs)),
            Effect.ensuring(Fiber.interrupt(watcher)),
          );
        }),
      (_, exit) =>
        Effect.sync(() => {
          waiters.delete(turnItemId);
        }).pipe(
          Effect.andThen(
            Exit.isSuccess(exit) &&
              Option.isSome(exit.value) &&
              !(exit.value.value.status === "cancelled" && !exit.value.value.cardAlreadyClosed)
              ? Effect.void
              : closeCard,
          ),
        ),
    );

    if (Option.isNone(resolution)) {
      return {
        status: "timed_out",
        note: UNINSTALLED_NOTES.timed_out,
      } satisfies TemplateInstallRequestOutcome;
    }

    const settled = resolution.value;
    if (settled.status === "cancelled" && settled.inRun) {
      yield* threadManagement
        .awaitActiveSteerDelivery(input.threadId)
        .pipe(Effect.timeoutOption(Duration.millis(STEER_DELIVERY_WAIT_MS)));
    }

    switch (settled.status) {
      case "installed":
        return {
          status: "installed",
          id: preview.id,
          version: settled.version,
          base: verifiedBase,
          type_url: `open-artifact://type/${preview.id}`,
        };
      case "declined":
        return { status: "declined", note: UNINSTALLED_NOTES.declined };
      case "cancelled":
        return { status: "cancelled", note: UNINSTALLED_NOTES.cancelled };
      case "failed":
        return { status: "failed", error: settled.error };
    }
  });

  const answer: TemplateInstallRequests["Service"]["answer"] = Effect.fn(
    "TemplateInstallRequests.answer",
  )(function* (input) {
    const records = yield* threadManagement
      .getThreadRecords(input.threadId, ["runs", "turnItems"], {
        turnItemTypes: ["template_install_request"],
        messageRoles: [],
      })
      .pipe(
        Effect.tapError((cause) =>
          Effect.logWarning("Could not load template install request.", {
            threadId: input.threadId,
            turnItemId: input.turnItemId,
            cause,
          }),
        ),
        Effect.mapError(
          () =>
            new OpenArtifactTemplateError({
              code: "unavailable",
              message: "Could not load the template install request.",
            }),
        ),
      );
    const item = records.turnItems.find((candidate) => candidate.id === input.turnItemId);
    if (item?.type !== "template_install_request" || item.runId === null || item.nodeId === null) {
      return yield* new OpenArtifactTemplateError({
        code: "not_found",
        message: "This template install request no longer exists.",
      });
    }
    if (item.installStatus !== "pending") {
      return yield* new OpenArtifactTemplateError({
        code: "already_answered",
        message: "This template install request was already answered.",
      });
    }
    const run = records.runs.find((candidate) => candidate.id === item.runId);
    if (run === undefined || ThreadManagementService.isTerminalRunStatus(run.status)) {
      return yield* new OpenArtifactTemplateError({
        code: "agent_stopped",
        message:
          "The agent that asked has stopped, so this template install request can no longer be answered.",
      });
    }

    const recordDecision = (
      installStatus: "installed" | "declined" | "failed",
      extra?: { readonly installedVersion?: string; readonly error?: string },
    ) =>
      threadManagement
        .dispatch({
          type: "template_install_request.record",
          commandId: CommandId.make(
            `template-install:${stableHash(`${item.id}:${installStatus}`)}`,
          ),
          threadId: input.threadId,
          runId: item.runId!,
          nodeId: item.nodeId!,
          turnItemId: item.id,
          entryKey: item.entryKey,
          slug: item.slug,
          name: item.name,
          version: item.version,
          base: item.base,
          repo: item.repo,
          hostLabel: item.hostLabel,
          reason: item.reason,
          safetySummary: item.safetySummary,
          ...(item.sha256 === undefined ? {} : { sha256: item.sha256 }),
          installStatus,
          ...(extra?.installedVersion !== undefined
            ? { installedVersion: extra.installedVersion }
            : {}),
          ...(extra?.error !== undefined ? { error: extra.error } : {}),
        })
        .pipe(
          Effect.tapError((cause) =>
            Effect.logWarning("Could not record template install decision.", {
              threadId: input.threadId,
              turnItemId: item.id,
              installStatus,
              cause,
            }),
          ),
          Effect.mapError(
            () =>
              new OpenArtifactTemplateError({
                code: "unavailable",
                message: "Could not record the template install decision.",
              }),
          ),
        );

    const waiter = waiters.get(item.id);

    if (input.decision === "decline") {
      yield* recordDecision("declined");
      if (waiter !== undefined) {
        yield* Deferred.succeed(waiter, { status: "declined" }).pipe(Effect.ignore);
      }
      return { status: "declined" } satisfies OpenArtifactTemplateAnswerInstallRequestResult;
    }

    if (!item.sha256) {
      return yield* new OpenArtifactTemplateError({
        code: "invalid_request",
        message: "Template install request is missing its verified package digest.",
      });
    }

    const runtime = yield* requireRuntime();
    const installAttempt = yield* runtime.install({ sha256: item.sha256 }).pipe(Effect.result);
    if (installAttempt._tag === "Failure") {
      const errorMessage = installAttempt.failure.message;
      yield* recordDecision("failed", { error: errorMessage }).pipe(Effect.ignore);
      if (waiter !== undefined) {
        yield* Deferred.succeed(waiter, { status: "failed", error: errorMessage }).pipe(
          Effect.ignore,
        );
      }
      return yield* new OpenArtifactTemplateError({
        code: "install_failed",
        message: errorMessage,
        ...(installAttempt.failure.reasonCode !== undefined
          ? { reasonCode: installAttempt.failure.reasonCode }
          : {}),
      });
    }

    const { installed } = installAttempt.success;
    yield* recordDecision("installed", { installedVersion: installed.version });

    // Confirm card transitioned to installed (not closed concurrently by a steer/interrupt).
    const verified = yield* threadManagement
      .getThreadRecords(input.threadId, ["turnItems"], {
        turnItemTypes: ["template_install_request"],
        messageRoles: [],
      })
      .pipe(
        Effect.tapError((cause) =>
          Effect.logWarning("Could not verify template install card state.", {
            threadId: input.threadId,
            turnItemId: item.id,
            cause,
          }),
        ),
        Effect.mapError(
          () =>
            new OpenArtifactTemplateError({
              code: "unavailable",
              message: "Installed the template, but could not verify the card state.",
            }),
        ),
      );
    const updatedCard = verified.turnItems.find((candidate) => candidate.id === item.id);
    if (
      updatedCard?.type === "template_install_request" &&
      updatedCard.installStatus !== "installed"
    ) {
      return yield* new OpenArtifactTemplateError({
        code: "agent_stopped",
        message: "The run closed before the template installation answer was applied.",
      });
    }

    if (waiter !== undefined) {
      yield* Deferred.succeed(waiter, {
        status: "installed",
        version: installed.version,
      }).pipe(Effect.ignore);
    }

    return {
      status: "installed",
      installedVersion: installed.version,
    } satisfies OpenArtifactTemplateAnswerInstallRequestResult;
  }, answerLock.withPermits(1));

  return TemplateInstallRequests.of({
    registerTemplates,
    requestInstall,
    answer,
  });
});

export const layer = Layer.effect(TemplateInstallRequests, make);
