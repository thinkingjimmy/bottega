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
  type AppManifest,
  type AppAiStop,
  type AppAiSelections,
  type AppAiTarget,
  type AppAiResult,
} from "@t3tools/contracts/bottega";
import { InstalledAppService } from "../../bottega/installedApps/InstalledAppService.ts";
import { CurrentAppClient } from "../AppClients.ts";
import { appAiSource, keyFor, type VerifiedSource } from "./AppAiSource.ts";
import { structuredTargets, validSelection } from "./AppModels.ts";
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

  const source = appAiSource(apps, yield* InstalledAppService);
  const inspect = Effect.fn("AppAi.inspect")(function* (target: AppAiTarget) {
    const owner = yield* source(target);
    const host = yield* settings.getSettings.pipe(Effect.mapError(invalidSettings));
    const instances = yield* providers.listInstances;
    const snapshots = yield* Effect.forEach(
      instances.filter(
        (i) =>
          i.enabled &&
          (!owner.manifest.ai?.functions.length || i.textGeneration.generateStructured),
      ),
      (i) =>
        i.snapshot.getSnapshot.pipe(
          Effect.map((snapshot) =>
            snapshot.driver === i.driverKind && snapshot.instanceId === i.instanceId
              ? snapshot
              : undefined,
          ),
        ),
    );
    return {
      owner,
      ...structuredTargets(
        owner,
        host,
        snapshots.filter((p) => p !== undefined),
      ),
    };
  });
  const resolve = Effect.fn("AppAi.resolve")(function* (target: AppAiTarget) {
    return yield* inspect(target).pipe(
      Effect.map(({ aiModelSelection, choices, targets }): AppAiSelections => ({
        status: "ok",
        aiModelSelection,
        choices,
        selections: [...targets.values()].map((t) => t.binding),
      })),
      Effect.catchIf(
        (e): e is AppAiStop => "status" in e,
        (e) => Effect.succeed(e),
      ),
    );
  });
  const getSettings = Effect.fn("AppAi.getSettings")(function* (target: AppAiTarget) {
    const owner = yield* source(target).pipe(Effect.mapError(unavailable));
    const current = yield* settings.getSettings.pipe(Effect.mapError(invalidSettings));
    return { aiModelSelection: current.appAiModelOverrides[keyFor(owner)] ?? null };
  });
  const setSettings = Effect.fn("AppAi.setSettings")(function* (
    input: typeof AppAiSettingsInput.Type,
  ) {
    const { owner, choices } = yield* inspect(input).pipe(Effect.mapError(unavailable));
    const selection = input.settings.aiModelSelection;
    if (selection && !validSelection(choices, selection)) return yield* unavailable();
    const key = keyFor(owner);
    const update = (value: typeof selection) =>
      settings
        .updateSettings({ appAiModelOverrides: { [key]: value } })
        .pipe(Effect.mapError(invalidSettings));
    yield* update(selection);
    if (
      owner.installed &&
      !(yield* sql<{
        id: string;
      }>`SELECT binding_id AS id FROM bottega_project_bindings WHERE binding_id=${owner.installed.bindingId}`.pipe(
        Effect.mapError(invalidSettings),
      )).length
    ) {
      yield* update(null);
      return yield* unavailable();
    }
    return {};
  });

  const log = Effect.fn("AppAi.log")(function* (target: AppAiTarget) {
    const owner = yield* source(target).pipe(Effect.mapError(unavailable));
    return yield* sql`
      SELECT id, name, at, duration_ms AS durationMs, status, instance_id AS instanceId, model, reason
      FROM bottega_app_ai_calls WHERE source_key=${keyFor(owner)} ORDER BY id DESC LIMIT 50
    `.pipe(Effect.flatMap(decodedLog), Effect.mapError(invalidHistory));
  });
  const record = Effect.fn("AppAi.record")(function* (
    owner: VerifiedSource,
    entry: Omit<typeof AppAiLogEntry.Type, "id">,
  ) {
    const key = keyFor(owner),
      install = owner.installed;
    yield* sql
      .withTransaction(
        Effect.gen(function* () {
          yield* sql`INSERT INTO bottega_app_ai_calls (project_id,app_id,name,at,duration_ms,status,instance_id,model,reason,source_kind,owner_source,installation_id,binding_id,source_key)
        SELECT ${owner.projectId},${owner.appId},${entry.name},${entry.at},${entry.durationMs},${entry.status},${entry.instanceId},${entry.model},${entry.reason ?? null},
        ${install ? "installedProject" : "project"},${install?.ownerSource ?? null},${install?.installationId ?? null},${install?.bindingId ?? null},${key}
        WHERE ${install?.bindingId ?? null} IS NULL OR EXISTS (
          SELECT 1 FROM bottega_project_bindings WHERE binding_id=${install?.bindingId ?? null} AND activation_id=${owner.version.activationId} AND grant_revision=${owner.version.grantRevision})`;
          yield* sql`DELETE FROM bottega_app_ai_calls WHERE id IN (SELECT id FROM bottega_app_ai_calls
        WHERE source_key=${key} ORDER BY id DESC LIMIT -1 OFFSET 50)`;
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

  const changed: AppAiStop = { status: "selection_changed" };
  const check = Effect.fn("AppAi.check")(function* (input: typeof AppAiCall.Type) {
    const { owner, targets } = yield* inspect(input);
    const fn = owner.manifest.ai?.functions.find((f) => f.name === input.name);
    if (!fn || (fn.access === "read-project" && !(yield* CurrentAppClient)?.canRead))
      return yield* Effect.fail({ status: "permission_denied" } as const);
    const target = targets.get(fn.access ?? "none");
    if (!target) return yield* Effect.fail({ status: "agent_unavailable" } as const);
    const actual = target.binding.expectedSelection,
      expected = input.expectedSelection;
    if (
      expected.instanceId !== actual.instanceId ||
      expected.model !== actual.model ||
      expected.selectionRevision !== actual.selectionRevision
    )
      return yield* Effect.fail(changed);
    return { owner, fn, ...target };
  });

  const execute = Effect.fn("AppAi.execute")(function* (input: typeof AppAiCall.Type) {
    const initial = yield* check(input);
    const data = input.input ?? {};
    const fn = yield* Effect.try({
      try: () => validateAppAiInput(initial.owner.manifest, input.name, data),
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
    const validate = yield* Effect.try({
      try: () => compileFunctionSchema(fn.output),
      catch: mapAppError,
    });
    const { gate } = yield* reserve(keyFor(initial.owner));
    const generate = Effect.gen(function* () {
      const { owner, binding, selection } = yield* check(input);
      const instance = yield* providers.getInstance(selection.instanceId);
      if (!instance?.textGeneration.generateStructured) return yield* Effect.fail(changed);
      const access = binding.access;
      const cwd =
        access === "read-project"
          ? owner.root
          : yield* fs
              .makeTempDirectoryScoped({ prefix: "bottega-app-ai-" })
              .pipe(
                Effect.mapError(() =>
                  appError("Could not prepare the AI call.", "host_unavailable"),
                ),
              );
      let sent = false;
      let stop: AppAiStop = changed;
      const beforeSend = Effect.gen(function* () {
        const current = yield* check(input).pipe(Effect.result);
        if (current._tag === "Failure") {
          if ("status" in current.failure) stop = current.failure;
          return false;
        }
        if (sent || instance !== (yield* providers.getInstance(selection.instanceId))) return false;
        sent = true;
        return true;
      });
      const at = DateTime.formatIso(yield* DateTime.now);
      const start = yield* Clock.currentTimeMillis;
      const outcome = yield* instance.textGeneration
        .generateStructured({
          cwd,
          access,
          strictModel: true,
          beforeSend,
          modelSelection: selection,
          prompt:
            prompt +
            "\n\nReturn a single JSON object matching this schema:\n" +
            encodeJson(fn.output),
          outputSchema: providerOutputSchema(fn.output),
        })
        .pipe(
          Effect.mapError((cause) =>
            cause.detail === "selection_changed"
              ? stop
              : /invalid structured output|invalid JSON|output schema/i.test(cause.detail)
                ? appError(
                    "The provider's result does not match the App's output schema.",
                    "schema_mismatch",
                  )
                : ({ status: "agent_unavailable" } as const),
          ),
          Effect.flatMap((result) =>
            validate(result) && isJson(result)
              ? Effect.succeed({ result })
              : Effect.fail(
                  appError(
                    "The provider's result does not match the App's output schema.",
                    "schema_mismatch",
                  ),
                ),
          ),
          Effect.timeoutOrElse({
            duration: "120 seconds",
            orElse: () => Effect.fail(appError("The App's AI call timed out.", "agent_timeout")),
          }),
          Effect.result,
        );
      if (sent)
        yield* record(owner, {
          name: input.name,
          at,
          durationMs: Math.max(0, (yield* Clock.currentTimeMillis) - start),
          status:
            outcome._tag === "Success"
              ? "completed"
              : "code" in outcome.failure
                ? outcome.failure.code
                : outcome.failure.status,
          instanceId: selection.instanceId,
          model: selection.model,
          reason: binding.reason,
        });
      yield* check(input);
      return yield* Effect.fromResult(outcome);
    }).pipe(Effect.scoped);
    return yield* gate.withPermits(1)(generate);
  }, Effect.scoped);
  const call = (input: typeof AppAiCall.Type) =>
    execute(input).pipe(
      Effect.catchIf(
        (error): error is AppAiStop => "status" in error,
        (error) => Effect.succeed<AppAiResult>(error),
      ),
    );
  return { getSettings, setSettings, resolve, call, log };
});

export class AppAi extends Context.Service<AppAi, Effect.Success<typeof make>>()(
  "bottega/apps/ai/AppAi",
) {}

export const layer = Layer.effect(AppAi, make);
