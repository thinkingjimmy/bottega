/**
 * [INPUT]: Published AI declarations, shared schema validation, host settings, text runners, and the call log.
 * [OUTPUT]: Structured App AI calls, model selection settings, bounded call history, and the per-App key.
 * [POS]: Implements the read-only App AI channel without launching conversations.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  AppAiCall,
  AppAiLogEntry,
  AppAiSettingsInput,
  BottegaAppAiDrivers,
  type AppManifest,
  type AppRef,
} from "@t3tools/contracts/bottega";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import { isProviderAvailable, isProviderTextGenerationCapable } from "@t3tools/contracts/server";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import type * as JsonSchema from "effect/JsonSchema";
import * as Schema from "effect/Schema";
import * as SchemaRepresentation from "effect/SchemaRepresentation";
import * as Semaphore from "effect/Semaphore";
import * as SqlClient from "effect/sql/SqlClient";
import { ProviderInstanceRegistry } from "../../provider/ProviderInstanceRegistry.ts";
import { ServerSettingsService } from "../../serverSettings.ts";
import { AppRegistry } from "../AppRegistry.ts";
import { appError, mapAppError } from "../AppPaths.ts";
import { compileFunctionSchema, validateAppAiInput } from "../AppVersions.ts";

type FunctionSchema = NonNullable<AppManifest["ai"]>["functions"][number]["output"];
export const keyFor = ({ projectId, appId }: AppRef) => JSON.stringify([projectId, appId]);
const unavailable = () =>
  appError("Choose an available provider for the App's AI calls.", "agent_unavailable");
const invalidSettings = () => appError("Could not access App AI settings.", "host_unavailable");
const invalidHistory = () => appError("Could not access App AI history.", "host_unavailable");
const encodeJson = Schema.encodeSync(Schema.fromJsonString(Schema.Json));
const isJson = Schema.is(Schema.Json);

function providerOutputSchema(schema: FunctionSchema) {
  try {
    const { $schema: _dialect, $defs, ...body } = schema;
    return SchemaRepresentation.fromJsonSchemaDocument({
      dialect: "draft-2020-12",
      schema: body,
      definitions:
        $defs && typeof $defs === "object" && !Array.isArray($defs)
          ? ($defs as JsonSchema.Definitions)
          : {},
    }) as Schema.Decoder<unknown>;
  } catch {
    // Runners still receive the exact schema in the prompt. Ajv validates their result.
    return Schema.Record(Schema.String, Schema.Json);
  }
}

const make = Effect.gen(function* () {
  const apps = yield* AppRegistry;
  const settings = yield* ServerSettingsService;
  const providers = yield* ProviderInstanceRegistry;
  const sql = yield* SqlClient.SqlClient;
  const fs = yield* FileSystem.FileSystem;
  const active = new Map<string, { readonly gate: Semaphore.Semaphore; count: number }>();
  const decodedLog = Schema.decodeUnknownEffect(Schema.Array(AppAiLogEntry));

  const providerFor = Effect.fn("AppAi.providerFor")(function* (selection: ModelSelection) {
    const instance = yield* providers.getInstance(selection.instanceId);
    if (
      !instance ||
      !instance.enabled ||
      !BottegaAppAiDrivers.has(instance.driverKind) ||
      !instance.textGeneration.generateStructured
    )
      return yield* unavailable();
    const snapshot = yield* instance.snapshot.getSnapshot;
    if (
      !isProviderAvailable(snapshot) ||
      !isProviderTextGenerationCapable(snapshot) ||
      snapshot.status === "error" ||
      snapshot.models.find(({ slug }) => slug === selection.model)?.supportsTextGeneration === false
    )
      return yield* unavailable();
    return { generate: instance.textGeneration.generateStructured, driver: instance.driverKind };
  });

  const getSettings = Effect.fn("AppAi.getSettings")(function* (ref: AppRef) {
    yield* apps.requirePublished(ref);
    const current = yield* settings.getSettings.pipe(Effect.mapError(invalidSettings));
    return { aiModelSelection: current.appAiModelOverrides[keyFor(ref)] ?? null };
  });

  const setSettings = Effect.fn("AppAi.setSettings")(function* (
    input: typeof AppAiSettingsInput.Type,
  ) {
    yield* apps.requirePublished(input);
    const { aiModelSelection: selection } = input.settings;
    if (selection) yield* providerFor(selection);
    yield* settings
      .updateSettings({ appAiModelOverrides: { [keyFor(input)]: selection } })
      .pipe(Effect.mapError(invalidSettings));
    return {};
  });

  const log = Effect.fn("AppAi.log")(function* (ref: AppRef) {
    yield* apps.requirePublished(ref);
    return yield* sql`
      SELECT id, name, at, duration_ms AS durationMs, status, instance_id AS instanceId, model
      FROM bottega_app_ai_calls WHERE project_id = ${ref.projectId} AND app_id = ${ref.appId}
      ORDER BY id DESC LIMIT 50
    `.pipe(Effect.flatMap(decodedLog), Effect.mapError(invalidHistory));
  });

  const record = Effect.fn("AppAi.record")(function* (
    ref: AppRef,
    entry: Omit<typeof AppAiLogEntry.Type, "id">,
  ) {
    return yield* sql
      .withTransaction(
        Effect.gen(function* () {
          yield* sql`
        INSERT INTO bottega_app_ai_calls
        (project_id, app_id, name, at, duration_ms, status, instance_id, model)
        VALUES (${ref.projectId}, ${ref.appId}, ${entry.name}, ${entry.at}, ${entry.durationMs},
          ${entry.status}, ${entry.instanceId}, ${entry.model})
      `;
          yield* sql`
        DELETE FROM bottega_app_ai_calls WHERE project_id = ${ref.projectId}
          AND app_id = ${ref.appId} AND id IN (
            SELECT id FROM bottega_app_ai_calls WHERE project_id = ${ref.projectId}
              AND app_id = ${ref.appId} ORDER BY id DESC LIMIT -1 OFFSET 50
          )
      `;
        }),
      )
      .pipe(Effect.mapError(invalidHistory));
  });

  const reserve = (key: string) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const entry = active.get(key) ?? { gate: Semaphore.makeUnsafe(2), count: 0 };
        entry.count++;
        active.set(key, entry);
        return entry;
      }),
      (entry) =>
        Effect.sync(() => {
          if (--entry.count === 0) active.delete(key);
        }),
    );

  const invoke = Effect.fn("AppAi.invoke")(function* (
    ref: typeof AppAiCall.Type,
    selection: ModelSelection,
    prompt: string,
    schema: FunctionSchema,
    access: "none" | "read-project",
    root: string,
  ) {
    const validateOutput = yield* Effect.try({
      try: () => compileFunctionSchema(schema),
      catch: mapAppError,
    });
    const at = DateTime.formatIso(yield* DateTime.now);
    const start = yield* Clock.currentTimeMillis;
    const { gate } = yield* reserve(keyFor(ref));
    const generate = Effect.gen(function* () {
      const provider = yield* providerFor(selection);
      if (
        access === "read-project" &&
        provider.driver !== "codex" &&
        provider.driver !== "claudeAgent"
      ) {
        return yield* appError(
          "This provider cannot read project files in App AI calls.",
          "agent_unavailable",
        );
      }
      const cwd =
        access === "read-project"
          ? root
          : yield* fs
              .makeTempDirectoryScoped({
                prefix: "bottega-app-ai-",
              })
              .pipe(
                Effect.mapError(() =>
                  appError("Could not prepare the AI call.", "host_unavailable"),
                ),
              );
      const result = yield* provider
        .generate({
          cwd,
          modelSelection: selection,
          access,
          prompt:
            prompt + "\n\nReturn a single JSON object matching this schema:\n" + encodeJson(schema),
          outputSchema: providerOutputSchema(schema),
        })
        .pipe(
          Effect.mapError((cause) => {
            if (/invalid structured output|invalid JSON|output schema/i.test(cause.detail)) {
              return appError(
                "The provider's result does not match the App's output schema.",
                "schema_mismatch",
              );
            }
            return appError(
              "The configured provider could not complete the App's AI call.",
              "agent_unavailable",
            );
          }),
        );
      if (!validateOutput(result) || !isJson(result)) {
        return yield* appError(
          "The provider's result does not match the App's output schema.",
          "schema_mismatch",
        );
      }
      return { result };
    }).pipe(Effect.scoped);
    const outcome = yield* gate
      .withPermits(1)(generate)
      .pipe(
        Effect.timeoutOrElse({
          duration: "120 seconds",
          orElse: () => Effect.fail(appError("The App's AI call timed out.", "agent_timeout")),
        }),
        Effect.result,
      );
    const durationMs = Math.max(0, (yield* Clock.currentTimeMillis) - start);
    yield* record(ref, {
      name: ref.name,
      at,
      durationMs,
      status: outcome._tag === "Success" ? "completed" : outcome.failure.code,
      instanceId: selection.instanceId,
      model: selection.model,
    });
    return yield* Effect.fromResult(outcome);
  }, Effect.scoped);

  const call = Effect.fn("AppAi.call")(function* (input: typeof AppAiCall.Type) {
    const { app, project } = yield* apps.requirePublished(input);
    const data = input.input ?? {};
    const fn = yield* Effect.try({
      try: () => validateAppAiInput(app.manifest, input.name, data),
      catch: mapAppError,
    });
    const prompt = fn.prompt.replace(/\{\{([^{}]+)\}\}/g, (_match, placeholder: string) => {
      const field = placeholder.trim();
      if (!Object.hasOwn(data, field)) return "";
      const value = data[field];
      return typeof value === "string" ? value : JSON.stringify(value);
    });
    if (Buffer.byteLength(prompt, "utf8") > 100 * 1024)
      return yield* appError("The App's AI prompt exceeds 100 KB.", "too_large");
    const current = yield* settings.getSettings.pipe(Effect.mapError(invalidSettings));
    const selection =
      current.appAiModelOverrides[keyFor(input)] ??
      current.appAiModelSelection ??
      current.textGenerationModelSelection;
    return yield* invoke(
      input,
      selection,
      prompt,
      fn.output,
      fn.access ?? "none",
      project.workspaceRoot,
    );
  });

  return { getSettings, setSettings, call, log };
});

export class AppAi extends Context.Service<AppAi, Effect.Success<typeof make>>()(
  "bottega/apps/ai/AppAi",
) {}

export const layer = Layer.effect(AppAi, make);
