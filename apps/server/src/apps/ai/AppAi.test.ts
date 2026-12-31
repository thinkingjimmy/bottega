/**
 * [INPUT]: Synthetic Agent snapshots, isolated SQLite and published and installed Apps with the same ID.
 * [OUTPUT]: Binding, queue, dispatch, cleanup, settings migration and task identity regressions.
 * [POS]: Runs the production AppAi service without contacting an account or reading a real project.
 * [PROTOCOL]: Update this header when making changes.
 */
import { aiRecipient } from "@t3tools/contracts/bottegaAiSharing";
import { expect, it } from "@effect/vitest";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { AuthSessionId, ProjectId } from "@t3tools/contracts/baseSchemas";
import {
  appSourceKey,
  migrateAppOverrides,
  type AppAiDocument,
  type AppManifest,
} from "@t3tools/contracts/bottega";
import { ProviderInstanceId, ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import { DEFAULT_SERVER_SETTINGS, type ServerSettings } from "@t3tools/contracts/settings";
import type { ServerProvider } from "@t3tools/contracts/server";
import type { StructuredGenerationInput } from "@t3tools/provider-core/server/textGeneration";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Deferred from "effect/Deferred";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/sql/SqlClient";
import { InstalledAppService } from "../../bottega/installedApps/InstalledAppService.ts";
import * as Sqlite from "../../persistence/Sqlite.ts";
import { ProviderInstanceRegistry } from "../../provider/ProviderInstanceRegistry.ts";
import { ServerSettingsService } from "../../serverSettings.ts";
import { CurrentAppClient } from "../AppClients.ts";
import { AppRegistry } from "../AppRegistry.ts";
import { ProviderRegistry } from "../../provider/ProviderRegistry.ts";
import { ThreadLaunchService } from "../../orchestration-v2/ThreadLaunchService.ts";
import { ThreadManagementService } from "../../orchestration-v2/ThreadManagementService.ts";
import * as Agent from "./AppAgent.ts";
import { AppAi, layer } from "./AppAi.ts";
import { cleanupAppAi } from "./AppAiCleanup.ts";
import { structuredTargets, validSelection } from "./AppModels.ts";

const projectId = ProjectId.make("local");
const instanceId = ProviderInstanceId.make("codex");
const model = "exact";
const fn = {
  name: "review",
  description: "Review",
  prompt: "Inspect {{text}}",
  access: "none" as const,
  input: { type: "object" as const, required: ["text"], properties: { text: { type: "string" } } },
  output: { type: "object" as const, required: ["ok"], properties: { ok: { type: "boolean" } } },
};
const manifest: AppManifest = {
  id: "notes",
  version: 1,
  name: "Notes",
  description: "",
  sdk: "1",
  entry: "index.html",
  tables: [],
  ai: { functions: [fn] },
};
const version = { snapshotId: "snapshot-1", activationId: "activation-1", grantRevision: null };
const selection = {
  instanceId,
  model,
  options: [
    { id: "reasoningEffort", value: "high" },
    { id: "serviceTier", value: "priority" },
  ],
};
const doc: AppAiDocument = { ref: { kind: "project", projectId, appId: manifest.id }, version };
const installation = {
  installationId: "inst_localdemo",
  bindingId: "binding-0001",
  ownerSource: "official",
};
const installed: AppAiDocument = {
  ref: {
    kind: "installedProject",
    projectId,
    installationId: installation.installationId,
    bindingId: installation.bindingId,
  },
  version: { ...version, grantRevision: 4 },
};
const source = { projectId, appId: manifest.id, root: "", manifest, version };
const snapshot: ServerProvider = {
  driver: ProviderDriverKind.make("codex"),
  instanceId,
  enabled: true,
  installed: true,
  status: "ready",
  version: null,
  checkedAt: "2026-12-28T00:00:00Z",
  auth: { status: "authenticated", email: "first@example.test" },
  models: [
    { slug: "other", name: "Other", isCustom: false, capabilities: null },
    {
      slug: model,
      name: model,
      isCustom: false,
      isDefault: true,
      capabilities: {
        optionDescriptors: [
          {
            id: "reasoningEffort",
            type: "select",
            label: "Reasoning",
            options: [
              { id: "high", label: "High" },
              { id: "low", label: "Low" },
            ],
          },
          {
            id: "serviceTier",
            type: "select",
            label: "Speed",
            options: [
              { id: "priority", label: "Fast" },
              { id: "default", label: "Normal" },
            ],
          },
        ],
      },
    },
  ],
  slashCommands: [],
  skills: [],
};
const key = appSourceKey(source);
const linked = appSourceKey({ ...source, installed: installation });

it("skips pure APIs, ACP, unverified accounts and disabled projects without inheriting API options", () => {
  const external = ProviderInstanceId.make("external");
  const settings = {
    ...DEFAULT_SERVER_SETTINGS,
    textGenerators: { external: { enabled: true } },
    textGenerationModelSelection: { ...selection, instanceId: external },
  } as unknown as ServerSettings;
  const acp = { ...snapshot, driver: ProviderDriverKind.make("acpRegistry") };
  const unidentified = { ...snapshot, auth: { status: "authenticated" as const } };
  const targets = structuredTargets(source, settings, [
    { ...snapshot, instanceId: external },
    acp,
    { ...snapshot, auth: { ...snapshot.auth, type: "apiKey" } },
    unidentified,
  ]);
  expect(targets.targets.size).toBe(0);
  for (const auth of [
    { ...snapshot.auth, type: "chatgpt", endpoint: "https://custom.example" },
    { ...snapshot.auth, type: "customEndpoint" },
    { ...snapshot.auth, type: "bedrock" },
    { status: "unknown" as const },
  ]) {
    const inaccessible = {
      ...snapshot,
      auth,
      driver:
        "type" in auth && auth.type !== "chatgpt"
          ? ProviderDriverKind.make("claudeAgent")
          : snapshot.driver,
    };
    const direct = { ...DEFAULT_SERVER_SETTINGS, textGenerationModelSelection: selection };
    expect(structuredTargets(source, direct, [inaccessible]).choices).toEqual([]);
    if ("type" in auth) {
      const target = structuredTargets(
        source,
        {
          ...direct,
          textGenerationModelSelection: { instanceId: external, model },
        },
        [{ ...inaccessible, instanceId: external }, snapshot],
      ).targets.get("none");
      expect(target?.binding.reason).toBe("api_fallback");
      expect(target?.selection.instanceId).toBe(instanceId);
    }
  }
  const legacy = {
    ...DEFAULT_SERVER_SETTINGS,
    appAiModelSelection: selection,
    textGenerationModelSelection: settings.textGenerationModelSelection,
  };
  expect(structuredTargets(source, legacy, [snapshot]).targets.get("none")?.selection).toEqual(
    selection,
  );
  const { binding, selection: chosen } = structuredTargets(source, settings, [
    acp,
    snapshot,
  ]).targets.get("none")!;
  expect(chosen).toEqual({ instanceId, model });
  expect(binding).toMatchObject({ reason: "api_fallback", account: "first@example.test" });
  expect(
    structuredTargets(
      source,
      { ...settings, appAiModelOverrides: { [key]: settings.textGenerationModelSelection } },
      [snapshot],
    ).targets.size,
  ).toBe(0);
  const disabled = {
    ...settings,
    projectSettingsOverrides: {
      [projectId]: { providerInstances: { [instanceId]: { enabled: false } } },
    },
  } as ServerSettings;
  expect(structuredTargets(source, disabled, [snapshot]).choices).toEqual([]);
});

it("binds exact options and a verified account while hiding unsupported managed speed", () => {
  const host = { ...DEFAULT_SERVER_SETTINGS, appAiModelOverrides: { [key]: selection } };
  const resolved = structuredTargets(source, host, [snapshot]);
  const current = resolved.targets.get("none")!;
  expect(current.selection).toEqual(selection);
  expect(validSelection(resolved.choices, { instanceId, model: "missing" })).toBeUndefined();
  expect(
    validSelection(resolved.choices, {
      instanceId,
      model,
      options: [{ id: "fastMode", value: true }],
    })?.options,
  ).toEqual([{ id: "serviceTier", value: "priority" }]);
  const managed = structuredTargets(source, host, [
    { ...snapshot, auth: { ...snapshot.auth, subscriptionSharing: true } },
  ]);
  expect(managed.choices[0]?.descriptors.map((d) => d.id)).toEqual(["reasoningEffort"]);
  expect(managed.targets.size).toBe(0);
  for (const other of [
    structuredTargets(source, host, [
      { ...snapshot, auth: { ...snapshot.auth, email: "new@example.test" } },
    ]),
    structuredTargets({ ...source, version: { ...version, activationId: "activation-2" } }, host, [
      snapshot,
    ]),
    structuredTargets(source, { ...host, appAiModelOverrides: { [key]: { instanceId, model } } }, [
      snapshot,
    ]),
  ])
    expect(other.targets.get("none")?.binding.expectedSelection.selectionRevision).not.toEqual(
      current.binding.expectedSelection.selectionRevision,
    );
});

it("keeps existing explicit overrides only in their original source", () => {
  const previous = JSON.stringify([projectId, manifest.id]);
  const migrated = migrateAppOverrides({
    [previous]: selection,
    [linked]: selection,
    [key]: { instanceId, model: "other" },
  });
  expect(migrated).toEqual({ [key]: { instanceId, model: "other" }, [linked]: selection });
  expect(migrateAppOverrides(migrated)).toEqual(migrated);
});

it("counts running and archived tasks for each source independently after restoring a snapshot", () => {
  const origin = { kind: "app" as const, appId: manifest.id };
  const legacy = { origin, projectId, status: "running" as const };
  const published = { ...legacy, origin: { ...origin, sourceKey: key } };
  const linkedTask = { ...legacy, origin: { ...origin, sourceKey: linked } };
  const other = ProjectId.make("other");
  const shells = {
    threads: [
      legacy,
      { ...legacy, projectId: other },
      { ...legacy, origin: { ...origin, baseTable: "notes" } },
      { ...published, status: "completed" as const },
      linkedTask,
      { ...linkedTask, status: "failed" as const },
    ],
    archivedThreads: [
      { ...published, status: "idle" as const, activityRunStatus: "running" as const },
      linkedTask,
    ],
  };
  expect(Agent.countRunningAppTasks(source, shells)).toBe(2);
  expect(Agent.countRunningAppTasks({ ...source, installed: installation }, shells)).toBe(2);
  expect(Agent.countRunningAppTasks({ ...source, projectId: other }, shells)).toBe(1);
  expect(
    Agent.countRunningAppTasks(
      { ...source, installed: { ...installation, bindingId: "new" } },
      shells,
    ),
  ).toBe(0);
});

function fixture(
  run: (input: StructuredGenerationInput) => Effect.Effect<unknown, { detail: string }>,
  read: () => ServerProvider,
) {
  const instance = {
    instanceId,
    driverKind: snapshot.driver,
    enabled: true,
    snapshot: { getSnapshot: Effect.sync(read) },
    textGeneration: { generateStructured: run },
  };
  return layer.pipe(
    Layer.provideMerge(
      Layer.mergeAll(
        Layer.succeed(AppRegistry, {
          requirePublished: () =>
            Effect.succeed({
              project: { projectId, workspaceRoot: "" },
              app: { manifest, snapshotId: version.snapshotId },
            }),
          publication: () => Effect.succeed({ version }),
        } as unknown as AppRegistry["Service"]),
        Layer.succeed(InstalledAppService, {
          workspaceAuthority: () =>
            Effect.succeed({
              load: Effect.succeed({ version: installed.version, root: { path: "" } }),
            }),
          authorizeProject: () =>
            Effect.succeed({ manifest, ownerSource: installation.ownerSource }),
        } as unknown as InstalledAppService["Service"]),
        Layer.succeed(ProviderInstanceRegistry, {
          getInstance: () => Effect.succeed(instance),
          listInstances: Effect.succeed([instance]),
        } as unknown as ProviderInstanceRegistry["Service"]),
        ServerSettingsService.layerTest({ textGenerationModelSelection: { instanceId, model } }),
        Sqlite.layerMemory,
        NodeServices.layer,
      ),
    ),
  );
}
const client = {
  sessionId: AuthSessionId.make("local"),
  connection: "session",
  canRead: true,
  canManage: true,
  surface: Effect.succeed("desktop" as const),
};
const requestFor = (document: AppAiDocument) =>
  Effect.gen(function* () {
    const ai = yield* AppAi;
    const resolved = yield* ai.resolve(document);
    if (resolved.status !== "ok" || !resolved.selections[0]) throw Error("missing binding");
    return {
      ...document,
      expectedSelection: resolved.selections[0].expectedSelection,
      name: "review",
      input: { text: "only for this request" },
    };
  });

it.effect(
  "sends only declared input, isolates the log and removes only the detached override",
  () => {
    const sent: StructuredGenerationInput[] = [];
    const services = fixture(
      (input) =>
        Effect.gen(function* () {
          expect(input.strictModel).toBe(true);
          expect(yield* input.beforeSend!).toBe(true);
          if (sent.length) return yield* Effect.fail({ detail: "Runner unavailable" });
          sent.push(input);
          return { ok: true };
        }),
      () => snapshot,
    );
    return Effect.gen(function* () {
      const ai = yield* AppAi;
      const sql = yield* SqlClient.SqlClient;
      yield* sql`INSERT INTO bottega_project_installs VALUES('inst_localdemo','notes','official','snapshot-1','activation-1','now')`;
      yield* sql`INSERT INTO bottega_project_bindings (installation_id,binding_id,project_id,root_identity,activation_id,grant_revision,read_json,write_json,denied_reads,denied_writes,view_only)
      VALUES('inst_localdemo','binding-0001','local','root','activation-1',4,'[]','[]','[]','[]',0)`;
      yield* ai.setSettings({ ...installed, settings: { aiModelSelection: selection } });
      const request = yield* requestFor(installed);
      expect(
        yield* ai.call({ ...request, version: { ...request.version, grantRevision: 1 } }),
      ).toEqual({ status: "stale_grant" });
      expect(yield* ai.call({ ...request, name: "other" })).toEqual({
        status: "permission_denied",
      });
      expect(yield* ai.call(request)).toEqual({ result: { ok: true } });
      expect(sent).toHaveLength(1);
      expect(sent[0]?.modelSelection).toEqual(selection);
      expect(sent[0]?.access).toBe("none");
      expect(sent[0]?.prompt).toContain("Inspect only for this request");
      expect(yield* ai.log(doc)).toEqual([]);
      const history = yield* ai.log(installed);
      expect(history).toHaveLength(1);
      expect(JSON.stringify(history)).not.toContain("only for");
      expect(JSON.stringify(history)).not.toContain("@example");
      yield* ai.setSettings({
        ...doc,
        settings: { aiModelSelection: { instanceId, model: "other" } },
      });
      expect(yield* ai.call(request)).toEqual({ status: "agent_unavailable" });
      yield* sql`DELETE FROM bottega_project_bindings WHERE binding_id='binding-0001'`;
      const purge = yield* cleanupAppAi;
      yield* purge;
      expect(yield* ai.log(installed)).toEqual([]);
      expect((yield* ai.getSettings(installed)).aiModelSelection).toBeNull();
      expect((yield* ai.getSettings(doc)).aiModelSelection?.model).toBe("other");
    }).pipe(Effect.provideService(CurrentAppClient, client), Effect.provide(services));
  },
);

it.effect(
  "rechecks after the two permits and at dispatch, never replaying queued text on another account",
  () =>
    Effect.gen(function* () {
      const entered = yield* Deferred.make<void>();
      const release = yield* Deferred.make<void>();
      const queued = yield* Deferred.make<void>();
      let calls = 0,
        passed = 0,
        account = snapshot;
      let waiting = false;
      const services = fixture(
        (input) =>
          Effect.gen(function* () {
            if (++calls === 2) yield* Deferred.succeed(entered, undefined);
            yield* Deferred.await(release);
            if (yield* input.beforeSend!) passed++;
            return { ok: true };
          }),
        () => {
          if (waiting) Deferred.doneUnsafe(queued, Effect.void);
          return account;
        },
      );
      yield* Effect.gen(function* () {
        const ai = yield* AppAi;
        const request = yield* requestFor(doc);
        const first = yield* Effect.all([ai.call(request), ai.call(request)], {
          concurrency: "unbounded",
        }).pipe(Effect.forkScoped);
        yield* Deferred.await(entered);
        waiting = true;
        const last = yield* ai.call(request).pipe(Effect.forkScoped);
        yield* Deferred.await(queued);
        account = { ...snapshot, auth: { ...snapshot.auth, email: "changed@example.test" } };
        yield* Deferred.succeed(release, undefined);
        const results = [...(yield* Fiber.join(first)), yield* Fiber.join(last)];
        expect(results).toEqual(Array.from({ length: 3 }, () => ({ status: "selection_changed" })));
        expect(calls).toBe(2);
        expect(passed).toBe(0);
        expect(yield* ai.log(doc)).toEqual([]);
      }).pipe(Effect.provideService(CurrentAppClient, client), Effect.provide(services));
    }),
);

it("validates both enum and boolean options for Claude without borrowing another model's controls", () => {
  const instanceId = ProviderInstanceId.make("claudeAgent");
  const claude: ServerProvider = {
    ...snapshot,
    instanceId,
    driver: ProviderDriverKind.make("claudeAgent"),
    models: [
      {
        slug: "claude",
        name: "Claude",
        isCustom: false,
        capabilities: {
          optionDescriptors: [
            {
              id: "effort",
              type: "select",
              label: "Effort",
              currentValue: "high",
              options: [{ id: "high", label: "High" }],
            },
            { id: "fastMode", type: "boolean", label: "Fast", currentValue: false },
          ],
        },
      },
    ],
  };
  const choice = { instanceId, model: "claude", options: [{ id: "fastMode", value: true }] };
  const picked = structuredTargets(
    source,
    { ...DEFAULT_SERVER_SETTINGS, appAiModelOverrides: { [key]: choice } },
    [claude],
  );
  expect(picked.targets.get("none")?.selection.options).toEqual([
    { id: "effort", value: "high" },
    { id: "fastMode", value: true },
  ]);
  expect(
    validSelection(picked.choices, { ...choice, options: [{ id: "fastMode", value: "true" }] }),
  ).toBeUndefined();
});

it.effect(
  "passes a complete explicit selection to a task and never launches under an installed document",
  () => {
    const tasks: unknown[] = [];
    let failNextLaunch = true;
    const services = Agent.layer.pipe(
      Layer.provide(
        Layer.mergeAll(
          Layer.succeed(AppRegistry, {
            requirePublished: () =>
              Effect.succeed({
                app: { manifest, snapshotId: version.snapshotId },
                project: { projectId, defaultModelSelection: { instanceId, model: "other" } },
              }),
          } as unknown as AppRegistry["Service"]),
          Layer.succeed(ProviderRegistry, {
            getProviders: Effect.succeed([snapshot]),
          } as unknown as ProviderRegistry["Service"]),
          Layer.succeed(ThreadManagementService, {
            getShellSnapshot: () => Effect.succeed({ threads: [], archivedThreads: [] }),
          } as unknown as ThreadManagementService["Service"]),
          Layer.succeed(ThreadLaunchService, {
            launch: (input: unknown) =>
              Effect.suspend(() => {
                if (failNextLaunch) {
                  failNextLaunch = false;
                  return Effect.fail({ _tag: "LaunchFailed" } as const);
                }
                tasks.push(input);
                return Effect.succeed({ threadId: "test" });
              }),
          } as unknown as ThreadLaunchService["Service"]),
          ServerSettingsService.layerTest({ appAiModelOverrides: { [key]: selection } }),
          NodeServices.layer,
        ),
      ),
    );
    return Effect.gen(function* () {
      const agent = yield* Agent.AppAgent;
      const input = { projectId, appId: manifest.id, prompt: "Synthetic task" };
      expect((yield* agent.run({ ...input, document: installed }).pipe(Effect.result))._tag).toBe(
        "Failure",
      );
      const target = yield* agent.resolveTarget({ projectId, appId: manifest.id });
      expect(target).toEqual(selection);
      const approvedAi = { service: aiRecipient([snapshot], target)!.id, helpers: [] };
      const stale = { service: "previous-service", helpers: [] };
      expect((yield* agent.run({ ...input, approvedAi: stale }).pipe(Effect.result))._tag).toBe(
        "Failure",
      );
      expect(failNextLaunch).toBe(true);
      expect((yield* agent.run(input).pipe(Effect.result))._tag).toBe("Failure");
      expect(tasks).toHaveLength(0);
      // The failed launch must release the same source's lock for the next attempt.
      yield* agent.run({ ...input, approvedAi });
      expect(tasks).toMatchObject([
        {
          modelSelection: selection,
          initialMessage: { approvedAi },
          origin: { kind: "app", appId: manifest.id, sourceKey: key },
        },
      ]);
    }).pipe(Effect.provide(services));
  },
);
