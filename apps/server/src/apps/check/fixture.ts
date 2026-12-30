/**
 * [INPUT]: An immutable draft, a browser, isolated database workers, and runtime AI validators.
 * [OUTPUT]: The App check resource handler, sandbox bridge, and interaction runner.
 * [POS]: Gives the real SDK an isolated host for the two App check passes.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Browser interception reads copied files and attachments.
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import {
  ProjectRecordRequest,
  APP_ASSET_GRANT_TTL_MS,
  APP_FILE_LIMIT,
  APP_RUNTIME_VERSION,
  AppAiCall,
  AppAttachmentDownloadInput,
  AppFileId,
  AppRelativePath,
  AppErrorReport,
  ProjectDbApplyRetentionOptions,
  ProjectDbExecInput,
  ProjectDbMigrateOptions,
  ProjectDbQueryOptions,
  ProjectDbRetentionPolicy,
  ProjectDbTableVisibilityOptions,
  ProjectDbTransactionOptions,
  ProjectDbUpdateRowOptions,
  UNSUPPORTED_APP_BROWSER_CAPABILITIES,
  isStrictSandboxAppManifest,
  type AppCheckResult,
  type AppCheckStep,
  type AppManifest,
  type AppRef,
} from "@t3tools/contracts/bottega";
import * as Effect from "effect/Effect";
import * as Mime from "effect/http/Mime";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";
import { mediaMimeByFilename, sniffMediaType } from "../../bottega/mediaSniff.ts";
import { withAppCheckPage } from "../../htmlRender/headlessChrome.ts";
import { defaultTimeLimits, type ConnectionWorker } from "../../projectDb/ConnectionWorker.ts";
import { appPolicy, injectRuntime, runtimeTags } from "../AppAssets.ts";
import type { OfficialAppAllowlistEntry } from "../../bottega/installedApps/OfficialAppAllowlist.ts";
import { makeCheckWorkspace } from "./workspace.ts";
import { readAttachment } from "../AppFiles.ts";
import { appError, appFile } from "../AppPaths.ts";
import { compileFunctionSchema, validateAppAiInput } from "../AppVersions.ts";
import { runtimeAsset } from "../runtimeAssets.ts";
import {
  interactionFinding,
  missingCheckStepsFinding,
  runtimeFinding,
  type CheckFinding,
} from "./report.ts";

const decodeRecord = Schema.decodeUnknownSync(ProjectRecordRequest, { onExcessProperty: "error" });
const query = Schema.decodeUnknownSync(ProjectDbQueryOptions);
const write = Schema.decodeUnknownSync(
  Schema.Struct({
    sql: ProjectDbExecInput.fields.sql,
    params: ProjectDbExecInput.fields.params,
    guard: ProjectDbExecInput.fields.guard,
    expectedChanges: ProjectDbExecInput.fields.expectedChanges,
  }),
);
const migration = Schema.decodeUnknownSync(ProjectDbMigrateOptions);
const updateRow = Schema.decodeUnknownSync(ProjectDbUpdateRowOptions);
const transactionParams = Schema.decodeUnknownSync(ProjectDbTransactionOptions);
const visibilityParams = Schema.decodeUnknownSync(ProjectDbTableVisibilityOptions);
const previewRetentionParams = Schema.decodeUnknownSync(
  Schema.Struct({ policy: ProjectDbRetentionPolicy }),
);
const applyRetentionParams = Schema.decodeUnknownSync(ProjectDbApplyRetentionOptions);
const report = Schema.decodeUnknownSync(AppErrorReport);
const downloadAttachment = Schema.decodeUnknownSync(AppAttachmentDownloadInput);
const aiInput = Schema.decodeUnknownSync(
  Schema.Struct({ name: AppAiCall.fields.name, input: AppAiCall.fields.input }),
);
const isAppPath = Schema.is(AppRelativePath);
const isFileId = Schema.is(AppFileId);
const runtime = "/api/app-runtime/" + APP_RUNTIME_VERSION + "/";
const appPath = "/api/apps/check/~fixture/";
const encode = (value: unknown) => JSON.stringify(value).replaceAll("<", "\\u003c");
const defaultHeaders = { "access-control-allow-origin": "*", "x-content-type-options": "nosniff" };
const response = (body: Uint8Array | string, type: string, headers?: Record<string, string>) => ({
  body: typeof body === "string" ? Buffer.from(body) : body,
  headers: { ...defaultHeaders, "content-type": type, ...headers },
});
const mime = (path: string) =>
  /\.m?js$/i.test(path)
    ? "text/javascript"
    : (mediaMimeByFilename(path) ??
      Option.getOrElse(Mime.getType(path), () => "application/octet-stream"));

function checkHost(entry: string, rpcPath: string, context: object, session: string) {
  return (
    "<!doctype html><meta charset=utf-8><style>body{margin:0}iframe{border:0;width:100vw;height:100vh;display:block}</style>" +
    '<iframe title="App check" sandbox="allow-scripts allow-forms"></iframe><script>' +
    "(" +
    hostScript +
    ")(" +
    [entry, rpcPath, context, session].map(encode).join(",") +
    ");</script>"
  );
}

// Serialized into the fixture host. Keep browser logic self-contained.
const hostScript = String.raw`function (entry, rpcPath, context, session) {
  const frame = document.querySelector("iframe");
  const idle = { connected: false, pending: 0 };
  Object.assign(globalThis, { bottegaCheck: idle });
  const reply = (port, id, result) => {
    port.postMessage({ bottega: 1, type: "response", id, ...result });
  };
  addEventListener("message", (event) => {
    if (idle.connected || event.source !== frame.contentWindow || event.origin !== "null") return;
    const data = event.data;
    const port = event.ports[0];
    if (data?.bottega !== 1 || data.method !== "init" || data.session !== session || !port) return;
    let pending = Promise.resolve();
    const subscriptions = new Map();
    port.onmessage = ({ data: request }) => {
      if (request?.bottega !== 1 || request.type !== "request") return;
      idle.pending++;
      pending = pending.then(async () => {
        try {
          const result = await fetch(rpcPath, {
            method: "POST",
            body: JSON.stringify(request, (_key, value) =>
              value instanceof ArrayBuffer ? Array.from(new Uint8Array(value)) : value,
            ),
          }).then((value) => value.json());
          reply(port, request.id, result);
          if (result.error) return;
          if (request.method === "db.subscribe") {
            subscriptions.set(request.params.subscriptionId, request.params.tables);
          } else if (request.method === "db.unsubscribe") {
            subscriptions.delete(request.params.subscriptionId);
          } else if (
            request.method === "db.records" || request.method === "db.exec" ||
            request.method === "db.updateRow" ||
            request.method === "db.migrate"
          ) {
            const tables = result.changedTables ?? [];
            const schemaChanged = request.method === "db.migrate";
            if (schemaChanged || tables.length > 0) {
              for (const [subscriptionId, watched] of subscriptions) {
                if (schemaChanged || watched.length === 0 || watched.some((table) => tables.includes(table))) {
                  port.postMessage({ bottega: 1, type: "event", event: "db.changed", payload: { subscriptionId, tables, schemaChanged } });
                }
              }
            }
          } else if (request.method === "agent.run") {
            port.postMessage({
              bottega: 1, type: "event", event: "agentdone",
              payload: { threadId: result.result.threadId, status: "completed" },
            });
          }
        } catch {
          reply(port, request.id, { error: { code: "host_unavailable", message: "The App check bridge did not reply." } });
        } finally {
          idle.pending--;
        }
      });
    };
    reply(port, data.id, { result: context });
    idle.connected = true;
  });
  frame.src = entry;
}`;

const checkSettled =
  "new Promise(resolve => { let idleFrames = 0; function tick(){ if (bottegaCheck.connected && bottegaCheck.pending === 0) { if (++idleFrames === 3) return resolve(true); } else { idleFrames = 0; } requestAnimationFrame(tick); } tick(); })";

function sampleValue(schema: unknown, depth = 0): unknown {
  if (depth > 12 || !Predicate.isObject(schema)) return null;
  if (schema.const !== undefined) return schema.const;
  if (Array.isArray(schema.enum) && schema.enum.length > 0) return schema.enum[0];
  if (depth > 0 && Array.isArray(schema.examples) && schema.examples.length > 0)
    return schema.examples[0];
  if (depth > 0 && schema.default !== undefined) return schema.default;
  switch (schema.type) {
    case "array": {
      const length = Math.min(10, typeof schema.minItems === "number" ? schema.minItems : 0);
      return Array.from({ length }, () => sampleValue(schema.items, depth + 1));
    }
    case "object":
      return Object.fromEntries(
        Object.entries(Predicate.isObject(schema.properties) ? schema.properties : {}).map(
          ([key, value]) => [key, sampleValue(value, depth + 1)],
        ),
      );
    case "number":
    case "integer": {
      const minimum = typeof schema.minimum === "number" ? schema.minimum : 0;
      const exclusive = schema.exclusiveMinimum;
      if (schema.type === "integer") {
        return typeof exclusive === "number"
          ? Math.max(Math.ceil(minimum), Math.floor(exclusive) + 1)
          : Math.ceil(minimum);
      }
      const sample =
        typeof exclusive === "number" && exclusive >= minimum
          ? exclusive + Math.max(Number.MIN_VALUE, Math.abs(exclusive) * Number.EPSILON)
          : minimum;
      return Number.isFinite(sample) ? sample : null;
    }
    case "string":
      return "Example";
    case "boolean":
      return true;
    default:
      return null;
  }
}

function sampleAiOutput(fn: ReturnType<typeof validateAppAiInput>) {
  const { output } = fn;
  const validate = compileFunctionSchema(output);
  const examples = Array.isArray(output.examples) ? output.examples : [];
  for (const example of examples) {
    if (validate(example)) {
      return example;
    }
  }
  if (output.default !== undefined && validate(output.default)) return output.default;
  const sample = sampleValue(output);
  if (validate(sample)) return sample;
  throw appError(
    `The App check could not generate a result matching the output schema for "${fn.name}". Add a valid example to the output schema.`,
    "schema_mismatch",
  );
}

async function makeFixture(
  input: {
    readonly ref: AppRef;
    readonly draft: string;
    readonly workspace: string;
    readonly staticDir?: string | undefined;
    readonly manifest: AppManifest;
    readonly connection: ConnectionWorker;
    readonly empty: boolean;
    readonly findings: CheckFinding[];
    readonly installed?: OfficialAppAllowlistEntry;
  },
  files?: Effect.Success<ReturnType<typeof makeCheckWorkspace>>,
) {
  const { ref, draft, workspace, manifest, connection, staticDir, empty, findings } = input;
  const inputPolicy = input.installed?.project;
  const session = NodeCrypto.randomUUID();
  const rpcPath = "/check/" + NodeCrypto.randomUUID();
  const filesPrefix = "/api/check-files/";
  const uploaded = new Map<string, Buffer>();
  let uploadedBytes = 0;
  const entry =
    appPath + manifest.entry.split("/").map(encodeURIComponent).join("/") + "?bottega=" + session;
  const tags = await runtimeTags(staticDir);
  const onRequest = async (request: unknown) => {
    if (!Predicate.isObject(request)) throw appError("Invalid SDK request.");
    const { method, params } = request;
    if (typeof method === "string" && method.startsWith("workspace.")) {
      return {
        result: files ? await files.dispatch(method, params) : { status: "permission_denied" },
      };
    }
    if (input.installed) {
      const policy = input.installed.project;
      if (!policy || !files) throw appError("Missing package policy.");
      if (method === "db.records") {
        const operation = decodeRecord(params);
        const writing = operation.operation === "put" || operation.operation === "delete";
        if (writing && !files.context.write.length) throw appError("Read-only check.");
        const result = await connection.call(
          "appRecords",
          {
            schema: { ...policy, packageId: input.installed.packageId },
            read: files.context.read,
            write: files.context.write,
            request: operation,
          },
          defaultTimeLimits.exec,
        );
        return { result, changedTables: writing ? [operation.table] : [] };
      }
      if (
        !["app.error", "db.subscribe", "db.unsubscribe", "assets.renew", "ai.call"].includes(
          String(method),
        )
      )
        throw appError("Unavailable in an installed project App.");
    }
    switch (method) {
      case "db.query":
        return { result: await connection.call("query", query(params), defaultTimeLimits.query) };
      case "db.exec": {
        const { tables, ...result } = await connection.call(
          "exec",
          write(params),
          defaultTimeLimits.exec,
        );
        return { result, changedTables: tables };
      }
      case "db.updateRow": {
        const { tables, ...result } = await connection.call(
          "updateRow",
          updateRow(params),
          defaultTimeLimits.exec,
        );
        return { result, changedTables: tables };
      }
      case "db.transaction": {
        const { tables, ...result } = await connection.call(
          "transaction",
          transactionParams(params),
          defaultTimeLimits.exec,
        );
        return { result, changedTables: tables };
      }
      case "db.setTableVisibility": {
        const result = await connection.call(
          "setTableVisibility",
          visibilityParams(params),
          defaultTimeLimits.exec,
        );
        return { result, changedTables: [result.table] };
      }
      case "db.getMetadata":
        return { result: await connection.call("getMetadata", null, defaultTimeLimits.tables) };
      case "db.previewRetentionPolicy":
        return {
          result: await connection.call(
            "previewRetentionPolicy",
            previewRetentionParams(params),
            defaultTimeLimits.query,
          ),
        };
      case "db.applyRetentionPolicy": {
        const { tables, ...result } = await connection.call(
          "applyRetentionPolicy",
          { options: applyRetentionParams(params) },
          defaultTimeLimits.migrate,
        );
        return { result, changedTables: tables };
      }
      case "db.tables":
        return { result: await connection.call("tables", null, defaultTimeLimits.tables) };
      case "db.migrate": {
        const result = await connection.call(
          "migrate",
          { migration: { ...migration(params), source: "app:" + ref.appId } },
          defaultTimeLimits.migrate,
        );
        return { result: { id: result.id }, changedTables: result.tables };
      }
      case "db.subscribe":
      case "db.unsubscribe":
      case "assets.renew":
      case "ui.resize":
        return { result: {} };
      case "ui.downloadAttachment": {
        const { id } = downloadAttachment(params);
        const exists =
          uploaded.has(id) || (!empty && (await readAttachment(workspace, id)) !== undefined);
        return { result: { status: exists ? "started" : "not_found" } };
      }
      case "files.put": {
        if (
          !Predicate.isObject(params) ||
          typeof params.name !== "string" ||
          !Array.isArray(params.bytes)
        )
          throw appError("Choose a valid file and name.");
        if (params.bytes.length + uploadedBytes > APP_FILE_LIMIT)
          throw appError("The check attachment limit is 25 MB.", "too_large");
        const bytes = Buffer.from(params.bytes);
        const { type, storageExt } = sniffMediaType(bytes.subarray(0, 32), {
          sourcePath: params.name,
        });
        const id = `${NodeCrypto.createHash("sha256").update(bytes).digest("hex")}.${storageExt}`;
        if (!uploaded.has(id)) uploadedBytes += bytes.length;
        uploaded.set(id, bytes);
        return { result: { id, url: filesPrefix + id, type, size: bytes.length } };
      }
      case "ai.call": {
        const { name, input } = aiInput(params);
        const fn = validateAppAiInput(manifest, name, input ?? {});
        if (inputPolicy && (fn.access !== "none" || !inputPolicy.functions.includes(name)))
          return { result: { status: "permission_denied" } };
        if (!Predicate.isObject(params) || params.configuration !== "check-" + name)
          return { result: { status: "selection_changed" } };
        return { result: { result: sampleAiOutput(fn) } };
      }
      case "agent.run":
        return { result: { threadId: "preview-task" } };
      case "browser.getState":
        return {
          result: {
            viewOpen: false,
            detailOpen: false,
            panelOpen: false,
            canGoBack: false,
            canGoForward: false,
            status: "unavailable",
            capabilities: UNSUPPORTED_APP_BROWSER_CAPABILITIES,
          },
        };
      case "browser.readThumbnail":
        return { result: null };
      case "browser.open":
      case "browser.observe.start":
      case "browser.observe.stop":
      case "browser.openDetail":
      case "browser.closeDetail":
      case "browser.close":
        throw appError("Browser capabilities are unavailable during App checks.", "UNSUPPORTED");
      case "app.error": {
        findings.push(runtimeFinding(report(params), empty));
        return { result: {} };
      }
      default:
        throw appError("The App check does not support this SDK call.", "method_not_found");
    }
  };
  const serve = async ({
    url,
    method,
    postData,
  }: {
    url: URL;
    method: string;
    postData?: string | undefined;
  }) => {
    try {
      if (url.pathname === rpcPath && method === "POST") {
        let result;
        try {
          result = await onRequest(JSON.parse(postData ?? "null"));
        } catch (cause) {
          result = {
            error: {
              code:
                Predicate.isObject(cause) && typeof cause.code === "string"
                  ? cause.code
                  : "invalid_request",
              message: cause instanceof Error ? cause.message : "The SDK request failed.",
            },
          };
        }
        return response(JSON.stringify(result), "application/json");
      }
      if (method !== "GET") return;
      if (url.pathname.startsWith(filesPrefix)) {
        const id = url.pathname.slice(filesPrefix.length);
        if (!isFileId(id)) return;
        const bytes = uploaded.get(id);
        if (bytes) return response(bytes, mime(id));
        if (empty || input.installed) return;
        const filename = await readAttachment(workspace, id);
        if (filename) return response(await NodeFSP.readFile(filename), mime(id));
        return;
      }
      const isRuntime = url.pathname.startsWith(runtime);
      if (!isRuntime && !url.pathname.startsWith(appPath)) return;
      const path = decodeURIComponent(url.pathname.slice((isRuntime ? runtime : appPath).length));
      if (!isAppPath(path)) return;
      const filename = await (isRuntime ? runtimeAsset(staticDir, path) : appFile(draft, path));
      if (!filename) return;
      if (!isRuntime && path === manifest.entry) {
        const html = injectRuntime(await NodeFSP.readFile(filename, "utf8"), tags);
        const strict = isStrictSandboxAppManifest(manifest);
        return response(html, "text/html; charset=utf-8", {
          "content-security-policy": appPolicy(
            url.origin,
            undefined,
            false,
            [],
            false,
            strict ? { strictNoExternalScripts: true, assetPrefix: appPath } : undefined,
          ),
        });
      }
      return response(await NodeFSP.readFile(filename), mime(filename));
    } catch {
      return;
    }
  };
  const host = (origin: string) =>
    checkHost(
      entry,
      rpcPath,
      {
        ...ref,
        locale: "en",
        theme: "light",
        surface: "page",
        route: "",
        canWrite: input.installed ? !!files?.context.write.length : true,
        ...(input.installed ? { storage: "memory" } : {}),
        ...(files ? { workspace: files.context } : {}),
        ...(manifest.ai
          ? {
              aiConfigurations: Object.fromEntries(
                manifest.ai.functions.map((fn) => [fn.name, "check-" + fn.name]),
              ),
            }
          : {}),
        browser: UNSUPPORTED_APP_BROWSER_CAPABILITIES,
        entryUrl: new URL(entry, origin).href,
        fileUrlPrefix: origin + filesPrefix,
        // oxlint-disable-next-line effecttsgo/global-date -- Sync browser fixture context provides a wall-clock grant expiry for sdk.files.accessExpiresAt.
        expiresAt: Date.now() + APP_ASSET_GRANT_TTL_MS,
      },
      session,
    );
  return { serve, host };
}

// Serialized into the isolated frame context.
const interactionScript = String.raw`function (step) {
  const matches = [...document.querySelectorAll(step.selector)];
  const first = matches[0];
  if (step.do === "expect") {
    if (step.count !== undefined && step.count !== matches.length) return "Found " + matches.length + " matching elements.";
    if (step.text !== undefined && !matches.some((node) => node.textContent?.includes(step.text))) return "Expected text was not found.";
    if (step.count === undefined && !first) return "The selector did not match any elements.";
    return null;
  }
  if (!(first instanceof HTMLElement) || first.getClientRects().length === 0 || first.matches(":disabled")) return "The control is not available.";
  first.scrollIntoView({ block: "nearest", inline: "nearest" });
  first.focus();
  if (step.do === "click") {
    first.click();
    return null;
  }
  if (!(first instanceof HTMLInputElement || first instanceof HTMLTextAreaElement) || first.readOnly || first.type === "file")
    return "Choose an editable text control.";
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(first), "value")?.set?.call(first, step.value);
  first.dispatchEvent(new InputEvent("input", { bubbles: true }));
  first.dispatchEvent(new Event("change", { bubbles: true }));
  return null;
}`;

const standardKeys: Record<string, number> = {
  Enter: 13,
  Tab: 9,
  Escape: 27,
  Backspace: 8,
  Delete: 46,
  ArrowLeft: 37,
  ArrowUp: 38,
  ArrowRight: 39,
  ArrowDown: 40,
  " ": 32,
};

export const runCheckPass = Effect.fn("AppCheck.runPass")(function* (
  input: Parameters<typeof makeFixture>[0] & {
    readonly executable: string;
    readonly noSandbox: boolean;
    readonly steps: readonly AppCheckStep[];
  },
) {
  const files = yield* makeCheckWorkspace(
    input.manifest,
    input.empty,
    input.installed ? (input.installed.project?.writeLimits ?? []) : undefined,
  );
  const fixture = yield* Effect.tryPromise({
    try: () => makeFixture(input, files),
    catch: () => appError("Could not prepare the App check page."),
  });
  return yield* withAppCheckPage(
    { ...fixture, executable: input.executable, noSandbox: input.noSandbox },
    (page) =>
      Effect.gen(function* () {
        yield* page.evaluate(checkSettled);
        const context = yield* page.frameContext();
        const hasOverflow = yield* page.evaluate(
          "document.documentElement.scrollWidth > innerWidth",
          context,
        );
        if (hasOverflow)
          input.findings.push({
            level: "warning",
            message: "The App scrolls horizontally at 390px.",
          });
        const buttons = yield* page.evaluate(
          "Boolean(document.querySelector('button, form, [role=button]'))",
          context,
        );
        const missingSteps = missingCheckStepsFinding({
          empty: input.empty,
          stepCount: input.steps.length,
          hasControls: Boolean(buttons),
        });
        if (missingSteps) input.findings.push(missingSteps);
        const shot = (state: AppCheckResult["shots"][number]["state"]) =>
          page
            .screenshot(800)
            .pipe(Effect.map((data) => ({ state, mimeType: "image/png" as const, data })));
        const initial = yield* shot(input.empty ? "empty" : "populated");
        if (input.empty) return [initial];
        for (const [index, step] of input.steps.entries()) {
          const failed = yield* Effect.gen(function* () {
            if (step.do !== "press")
              return yield* page.evaluate(
                "(" + interactionScript + ")(" + encode(step) + ")",
                context,
              );
            const key = step.key === "Space" ? " " : step.key;
            if (!Object.hasOwn(standardKeys, key) && [...key].length !== 1)
              return "Use a single key or a named key such as Enter.";
            const code = standardKeys[key] ?? key.toUpperCase().charCodeAt(0);
            yield* page.dispatchKey({
              type: "keyDown",
              key,
              windowsVirtualKeyCode: code,
              ...(key === "Enter"
                ? { text: "\r", code: "Enter" }
                : key.length === 1
                  ? { text: key }
                  : {}),
            });
            yield* page.dispatchKey({ type: "keyUp", key, windowsVirtualKeyCode: code });
            return null;
          }).pipe(Effect.orElseSucceed(() => "The browser could not perform this step."));
          yield* page.evaluate(checkSettled);
          const finding = interactionFinding(index, step.do, failed);
          if (finding) {
            input.findings.push(finding);
            break;
          }
        }
        const after = yield* shot("after-steps");
        return [initial, after];
      }),
  );
});
