/**
 * [INPUT]: Open Artifact managed daemon HTTP endpoints, `<home>/types.json`, `<home>/types-staging`, `<home>/marketplaces/open-artifacts/read.json`, `TemplatePolicy`, `TemplateSubmissionStore`, `TemplateInstallRequests`, and `OpenArtifact` adapter.
 * [OUTPUT]: Authenticated host service for all 10 `openArtifacts.templates.*` operations (`catalog`, `installed`, `image`, `previewInstall`, `install`, `previewUpdate`, `applyUpdate`, `uninstall`, `submit`, `submissionStatus`).
 * [POS]: Owns the daemon proxy boundary, static package verification, `types.json` digest merging, voiceover/related sanitization, and `OpenArtifactChanged { reason: "templates" }` notifications.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Reads local daemon cache/index/staging files directly for digest merging and static package scans.
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import {
  OpenArtifactId,
  OpenArtifactTemplateError,
  isOpenArtifactTypeId,
  type InstalledTemplateRecord,
  type MarketplaceTemplateEntry,
  type OpenArtifactTemplateI18n,
  type OpenArtifactTemplateIncompatibilityReasonCode,
  type OpenArtifactTemplateInputField,
  type OpenArtifactTemplateMode,
  type OpenArtifactTemplateSubmissionStatus,
  type OpenArtifactTemplateSubmissionStatusInput,
  type OpenArtifactTemplateSubmitInput,
  type OpenArtifactTemplateSubmitResult,
  type OpenArtifactTemplateUpdateChanges,
  type OpenArtifactTemplateVoiceoverCapability,
  type OpenArtifactTemplatesApplyUpdateInput,
  type OpenArtifactTemplatesApplyUpdateResult,
  type OpenArtifactTemplatesCatalogInput,
  type OpenArtifactTemplatesCatalogResult,
  type OpenArtifactTemplatesImageInput,
  type OpenArtifactTemplatesImageResult,
  type OpenArtifactTemplatesInstallInput,
  type OpenArtifactTemplatesInstallResult,
  type OpenArtifactTemplatesInstalledResult,
  type OpenArtifactTemplatesPreviewInstallInput,
  type OpenArtifactTemplatesPreviewInstallResult,
  type OpenArtifactTemplatesPreviewUpdateInput,
  type OpenArtifactTemplatesPreviewUpdateResult,
  type OpenArtifactTemplatesUninstallInput,
  type OpenArtifactTemplatesUninstallResult,
  type OpenArtifactTypeId,
  OPEN_ARTIFACT_TEMPLATE_INPUT_TYPES,
  type OpenArtifactTemplateInputType,
} from "@t3tools/contracts/bottega";
import { DEFAULT_RUNTIME_MODE } from "@t3tools/contracts/providerPolicy";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpBody from "effect/http/HttpBody";
import * as HttpClient from "effect/http/HttpClient";
import * as ServerConfig from "../config.ts";
import * as ProjectStore from "../orchestration-v2/ProjectStore.ts";
import * as ThreadLaunch from "../orchestration-v2/ThreadLaunchService.ts";
import * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";
import * as DocumentText from "../provider/DocumentText.ts";
import { ServerSettingsService } from "../serverSettings.ts";
import { OpenArtifact } from "./Adapter.ts";
import { TemplateInstallRequests } from "./TemplateInstallRequests.ts";
import {
  OFFICIAL_MARKETPLACE_NAME,
  OFFICIAL_MARKETPLACE_REPO,
  OFFICIAL_MARKETPLACE_SOURCE_LABEL,
  isOfficialMarketplaceEntryKey,
  isSafeRelativeAssetPath,
  isValidTemplateSlug,
  normalizeBases,
  offeredTemplateBases,
  sanitizeTemplateMetadataForHost,
  scanTemplateDirectory,
  scanTemplateZipBuffer,
  screenMarketplaceEntry,
} from "./TemplatePolicy.ts";
import { makeTemplateSubmissionStore } from "./TemplateSubmissionStore.ts";

const INPUT_TYPE_SET = new Set<string>(OPEN_ARTIFACT_TEMPLATE_INPUT_TYPES);
const MAX_LOCAL_ICON_BYTES = 256 * 1024;
const SHA256_RE = /^[0-9a-f]{64}$/;
const decodeJsonUnknown = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Unknown));

interface DaemonTypesJsonEntry {
  readonly uid?: string;
  readonly version?: string;
  readonly sha256?: string;
  readonly digest?: string;
  readonly source?: string;
  readonly marketplace?: {
    readonly name?: string;
    readonly slug?: string;
    readonly at?: string;
  };
}

interface RawCachedMarketplaceEntry {
  readonly slug?: unknown;
  readonly uid?: unknown;
  readonly name?: unknown;
  readonly version?: unknown;
  readonly description?: unknown;
  readonly digest?: unknown;
  readonly ref?: unknown;
  readonly base?: unknown;
  readonly author?: unknown;
  readonly license?: unknown;
  readonly homepage?: unknown;
  readonly icon?: unknown;
  readonly inputs?: unknown;
  readonly templates?: unknown;
  readonly capabilities?: unknown;
  readonly network?: unknown;
  readonly files?: unknown;
  readonly gallery?: unknown;
  readonly i18n?: unknown;
}

interface RawCachedMarketplaceRead {
  readonly fetchedAt?: unknown;
  readonly readAt?: unknown;
  readonly cachedAt?: unknown;
  readonly entries?: unknown;
}

export class OpenArtifactTemplates extends Context.Service<
  OpenArtifactTemplates,
  {
    readonly catalog: (
      input: OpenArtifactTemplatesCatalogInput,
    ) => Effect.Effect<OpenArtifactTemplatesCatalogResult, OpenArtifactTemplateError>;
    readonly installed: () => Effect.Effect<
      OpenArtifactTemplatesInstalledResult,
      OpenArtifactTemplateError
    >;
    readonly image: (
      input: OpenArtifactTemplatesImageInput,
    ) => Effect.Effect<OpenArtifactTemplatesImageResult, OpenArtifactTemplateError>;
    readonly previewInstall: (
      input: OpenArtifactTemplatesPreviewInstallInput,
    ) => Effect.Effect<OpenArtifactTemplatesPreviewInstallResult, OpenArtifactTemplateError>;
    readonly install: (
      input: OpenArtifactTemplatesInstallInput,
    ) => Effect.Effect<OpenArtifactTemplatesInstallResult, OpenArtifactTemplateError>;
    readonly previewUpdate: (
      input: OpenArtifactTemplatesPreviewUpdateInput,
    ) => Effect.Effect<OpenArtifactTemplatesPreviewUpdateResult, OpenArtifactTemplateError>;
    readonly applyUpdate: (
      input: OpenArtifactTemplatesApplyUpdateInput,
    ) => Effect.Effect<OpenArtifactTemplatesApplyUpdateResult, OpenArtifactTemplateError>;
    readonly uninstall: (
      input: OpenArtifactTemplatesUninstallInput,
    ) => Effect.Effect<OpenArtifactTemplatesUninstallResult, OpenArtifactTemplateError>;
    readonly submit: (
      input: OpenArtifactTemplateSubmitInput,
    ) => Effect.Effect<OpenArtifactTemplateSubmitResult, OpenArtifactTemplateError>;
    readonly submissionStatus: (
      input: OpenArtifactTemplateSubmissionStatusInput,
    ) => Effect.Effect<OpenArtifactTemplateSubmissionStatus, OpenArtifactTemplateError>;
    readonly getInstalledById: (
      id: string,
    ) => Effect.Effect<InstalledTemplateRecord | null, OpenArtifactTemplateError>;
  }
>()("bottega/openArtifact/Templates/OpenArtifactTemplates") {}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asNonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
}

function parseTemplateInputs(raw: unknown): OpenArtifactTemplateInputField[] {
  if (!Array.isArray(raw)) return [];
  const out: OpenArtifactTemplateInputField[] = [];
  for (const item of raw) {
    const obj = asRecord(item);
    if (!obj) continue;
    const id = asNonEmptyString(obj.id);
    if (!id) continue;
    const rawType = typeof obj.type === "string" ? obj.type : "text";
    const type: OpenArtifactTemplateInputType = INPUT_TYPE_SET.has(rawType)
      ? (rawType as OpenArtifactTemplateInputType)
      : "text";
    const label = asNonEmptyString(obj.label) ?? id;
    const options = type === "select" ? asStringArray(obj.options) : undefined;
    const defaultValue =
      type === "boolean"
        ? typeof obj.default === "boolean"
          ? obj.default
          : undefined
        : typeof obj.default === "string"
          ? obj.default
          : undefined;
    const placeholder = asNonEmptyString(obj.placeholder) ?? undefined;
    const help = asNonEmptyString(obj.help) ?? undefined;
    out.push({
      id,
      label,
      type,
      ...(obj.required === true ? { required: true } : {}),
      ...(options !== undefined && options.length > 0 ? { options } : {}),
      ...(defaultValue !== undefined ? { default: defaultValue } : {}),
      ...(placeholder !== undefined ? { placeholder } : {}),
      ...(help !== undefined ? { help } : {}),
    });
  }
  return out;
}

function parseTemplateModes(
  raw: unknown,
  allowedBase?: OpenArtifactTypeId,
): OpenArtifactTemplateMode[] {
  if (!Array.isArray(raw)) return [];
  const out: OpenArtifactTemplateMode[] = [];
  for (const [index, item] of raw.entries()) {
    const obj = asRecord(item);
    if (!obj) continue;
    const id = asNonEmptyString(obj.id) ?? `start-${index + 1}`;
    const label = asNonEmptyString(obj.name) ?? asNonEmptyString(obj.label) ?? id;
    const prompt = asNonEmptyString(obj.prompt) ?? undefined;
    const rawBase = asNonEmptyString(obj.base);
    if (rawBase !== null) {
      if (!isOpenArtifactTypeId(rawBase)) continue;
      if (allowedBase !== undefined && rawBase !== allowedBase) continue;
    }
    out.push({
      id,
      label,
      ...(prompt !== undefined ? { prompt } : {}),
      ...(rawBase !== null && isOpenArtifactTypeId(rawBase) ? { base: rawBase } : {}),
    });
  }
  return out;
}

function parseTemplateI18n(raw: unknown): OpenArtifactTemplateI18n | undefined {
  const obj = asRecord(raw);
  if (!obj) return undefined;
  const out: Record<string, OpenArtifactTemplateI18n[string]> = {};
  for (const [locale, rawLocale] of Object.entries(obj)) {
    const loc = asRecord(rawLocale);
    if (!loc) continue;
    const galleryObj = asRecord(loc.gallery);
    const inputsObj = asRecord(loc.inputs);
    const templatesObj = asRecord(loc.templates);
    const parsedInputs =
      inputsObj === null
        ? undefined
        : Object.fromEntries(
            Object.entries(inputsObj).flatMap(([fieldId, rawField]) => {
              const field = asRecord(rawField);
              if (!field) return [];
              const optsObj = asRecord(field.options);
              const options =
                optsObj === null
                  ? undefined
                  : Object.fromEntries(
                      Object.entries(optsObj).filter(
                        (entry): entry is [string, string] => typeof entry[1] === "string",
                      ),
                    );
              const entry = {
                ...(typeof field.label === "string" ? { label: field.label } : {}),
                ...(typeof field.placeholder === "string"
                  ? { placeholder: field.placeholder }
                  : {}),
                ...(typeof field.help === "string" ? { help: field.help } : {}),
                ...(options !== undefined && Object.keys(options).length > 0 ? { options } : {}),
              };
              return Object.keys(entry).length > 0 ? [[fieldId, entry]] : [];
            }),
          );
    const parsedTemplates =
      templatesObj === null
        ? undefined
        : Object.fromEntries(
            Object.entries(templatesObj).flatMap(([modeId, rawMode]) => {
              const mode = asRecord(rawMode);
              if (!mode || typeof mode.name !== "string") return [];
              return [[modeId, { name: mode.name }]];
            }),
          );
    const parsedGallery =
      galleryObj === null
        ? undefined
        : {
            ...(typeof galleryObj.title === "string" ? { title: galleryObj.title } : {}),
            ...(typeof galleryObj.summary === "string" ? { summary: galleryObj.summary } : {}),
            ...(Array.isArray(galleryObj.tags) ? { tags: asStringArray(galleryObj.tags) } : {}),
          };

    out[locale] = {
      ...(typeof loc.name === "string" ? { name: loc.name } : {}),
      ...(typeof loc.title === "string" ? { title: loc.title } : {}),
      ...(typeof loc.summary === "string" ? { summary: loc.summary } : {}),
      ...(typeof loc.description === "string" ? { description: loc.description } : {}),
      ...(parsedGallery !== undefined && Object.keys(parsedGallery).length > 0
        ? { gallery: parsedGallery }
        : {}),
      ...(parsedInputs !== undefined && Object.keys(parsedInputs).length > 0
        ? { inputs: parsedInputs }
        : {}),
      ...(parsedTemplates !== undefined && Object.keys(parsedTemplates).length > 0
        ? { templates: parsedTemplates }
        : {}),
    };
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function extractRelativeImagePath(rawValue: unknown): string | null {
  if (typeof rawValue !== "string" || rawValue.trim().length === 0) return null;
  const trimmed = rawValue.trim();
  if (isSafeRelativeAssetPath(trimmed)) {
    return trimmed.replace(/^\.\//, "");
  }
  const parsed = URL.parse(trimmed, "http://127.0.0.1");
  const fromQuery = parsed?.searchParams.get("path");
  if (fromQuery && isSafeRelativeAssetPath(fromQuery)) {
    return fromQuery.replace(/^\.\//, "");
  }
  return null;
}

function mimeTypeForIconPath(iconPath: string): string | null {
  const lower = iconPath.toLowerCase();
  if (lower.endsWith(".svg")) return "image/svg+xml";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  return null;
}

async function readLocalManifestMeta(typeDir: string): Promise<{
  readonly name: string | null;
  readonly iconDataUrl: string | null;
}> {
  try {
    const manifestRaw = await NodeFSP.readFile(
      NodePath.join(typeDir, "artifact-type.json"),
      "utf8",
    );
    const manifest = asRecord(JSON.parse(manifestRaw));
    const manifestName = manifest ? asNonEmptyString(manifest.name) : null;
    const iconObj = manifest ? asRecord(manifest.icon) : null;
    const relIcon =
      (manifest ? asNonEmptyString(manifest.icon) : null) ??
      (iconObj ? asNonEmptyString(iconObj.file) : null);
    const candidates = relIcon ? [relIcon] : ["icon.svg", "icon.png", "icon.webp"];
    const realRoot = await NodeFSP.realpath(typeDir);
    for (const candidate of candidates) {
      if (!isSafeRelativeAssetPath(candidate)) continue;
      const mime = mimeTypeForIconPath(candidate);
      if (!mime) continue;
      const fullPath = NodePath.join(realRoot, candidate);
      try {
        const realFile = await NodeFSP.realpath(fullPath);
        if (!realFile.startsWith(`${realRoot}${NodePath.sep}`)) continue;
        const stat = await NodeFSP.stat(realFile);
        if (!stat.isFile() || stat.size > MAX_LOCAL_ICON_BYTES) continue;
        const bytes = await NodeFSP.readFile(realFile);
        return {
          name: manifestName,
          iconDataUrl: `data:${mime};base64,${bytes.toString("base64")}`,
        };
      } catch {
        continue;
      }
    }
    return { name: manifestName, iconDataUrl: null };
  } catch {
    return { name: null, iconDataUrl: null };
  }
}

async function readTypesIndexOnDisk(home: string): Promise<Record<string, DaemonTypesJsonEntry>> {
  try {
    const raw = await NodeFSP.readFile(NodePath.join(home, "types.json"), "utf8");
    const parsed = asRecord(JSON.parse(raw));
    const typesObj = parsed ? asRecord(parsed.types) : null;
    if (!typesObj) return {};
    const out: Record<string, DaemonTypesJsonEntry> = {};
    for (const [id, value] of Object.entries(typesObj)) {
      const entry = asRecord(value);
      if (!entry) continue;
      const marketplaceObj = asRecord(entry.marketplace);
      out[id] = {
        ...(typeof entry.uid === "string" ? { uid: entry.uid } : {}),
        ...(typeof entry.version === "string" ? { version: entry.version } : {}),
        ...(typeof entry.sha256 === "string" ? { sha256: entry.sha256 } : {}),
        ...(typeof entry.digest === "string" ? { digest: entry.digest } : {}),
        ...(typeof entry.source === "string" ? { source: entry.source } : {}),
        ...(marketplaceObj
          ? {
              marketplace: {
                ...(typeof marketplaceObj.name === "string" ? { name: marketplaceObj.name } : {}),
                ...(typeof marketplaceObj.slug === "string" ? { slug: marketplaceObj.slug } : {}),
                ...(typeof marketplaceObj.at === "string" ? { at: marketplaceObj.at } : {}),
              },
            }
          : {}),
      };
    }
    return out;
  } catch {
    return {};
  }
}

async function readMarketplaceCacheOnDisk(home: string): Promise<{
  readonly exists: boolean;
  readonly cachedAt: string | null;
  readonly entriesBySlug: ReadonlyMap<string, RawCachedMarketplaceEntry>;
  readonly entries: readonly RawCachedMarketplaceEntry[];
}> {
  const cachePath = NodePath.join(home, "marketplaces", OFFICIAL_MARKETPLACE_NAME, "read.json");
  try {
    const raw = await NodeFSP.readFile(cachePath, "utf8");
    const parsed = asRecord(JSON.parse(raw)) as RawCachedMarketplaceRead | null;
    if (!parsed) {
      return { exists: true, cachedAt: null, entriesBySlug: new Map(), entries: [] };
    }
    const cachedAt =
      asNonEmptyString(parsed.cachedAt) ??
      asNonEmptyString(parsed.readAt) ??
      asNonEmptyString(parsed.fetchedAt);
    const list = Array.isArray(parsed.entries)
      ? parsed.entries.filter(
          (entry): entry is RawCachedMarketplaceEntry => asRecord(entry) !== null,
        )
      : [];
    const entriesBySlug = new Map<string, RawCachedMarketplaceEntry>();
    for (const entry of list) {
      const slug = asNonEmptyString(entry.slug);
      if (slug) entriesBySlug.set(slug, entry);
    }
    return { exists: true, cachedAt, entriesBySlug, entries: list };
  } catch {
    return { exists: false, cachedAt: null, entriesBySlug: new Map(), entries: [] };
  }
}

function parseUpdateChanges(raw: unknown): OpenArtifactTemplateUpdateChanges | null {
  const obj = asRecord(raw);
  if (!obj) return null;
  const caps = asRecord(obj.capabilities);
  const net = asRecord(obj.network);
  const capabilitiesAdded = caps ? asStringArray(caps.added) : [];
  const capabilitiesRemoved = caps ? asStringArray(caps.removed) : [];
  const networkAdded = net ? asStringArray(net.added) : [];
  const networkRemoved = net ? asStringArray(net.removed) : [];
  const skillObj = asRecord(obj.skill);
  const skillChanged = skillObj ? skillObj.changed === true : Boolean(obj.skill);
  const manifestChanged = Boolean(
    obj.manifest || obj.promptLine || obj.inputs || obj.templates || obj.base,
  );
  const summary: string[] = [];
  if (skillChanged) summary.push("Instructions updated");
  if (manifestChanged) summary.push("Options or template metadata updated");
  if (capabilitiesAdded.length > 0)
    summary.push(`Capabilities added: ${capabilitiesAdded.join(", ")}`);
  if (networkAdded.length > 0) summary.push(`Network origins added: ${networkAdded.join(", ")}`);
  return {
    capabilitiesAdded,
    capabilitiesRemoved,
    networkAdded,
    networkRemoved,
    skillChanged,
    manifestChanged,
    summary,
  };
}

function normalizeDaemonReasonCode(raw: unknown): OpenArtifactTemplateIncompatibilityReasonCode {
  switch (raw) {
    case "non_official_source":
    case "non_relative_ref":
    case "unsupported_base":
    case "multiple_bases":
    case "declares_network":
    case "declares_capabilities":
    case "not_a_template":
    case "has_custom_entry":
    case "package_contains_script_file":
    case "starter_contains_script_or_external_resource":
    case "invalid_manifest":
      return raw;
    case "non_relative_marketplace_source":
      return "non_relative_ref";
    case "non_template_package":
      return "not_a_template";
    case "unsupported_template_base":
      return "unsupported_base";
    case "template_has_custom_entry":
      return "has_custom_entry";
    case "template_declares_network":
      return "declares_network";
    case "template_declares_capabilities":
      return "declares_capabilities";
    default:
      return "invalid_manifest";
  }
}

function fallbackDigest(input: {
  readonly id: string;
  readonly uid: string;
  readonly version: string;
  readonly sha256?: string | undefined;
}): string {
  if (input.sha256) return input.sha256;
  return NodeCrypto.createHash("sha256")
    .update(`${input.id}:${input.uid}:${input.version}`)
    .digest("hex");
}

function inferHostUnsupportedReasonCode(
  message: string,
): OpenArtifactTemplateIncompatibilityReasonCode {
  const lower = message.toLowerCase();
  if (lower.includes("without code") || lower.includes("brings some")) {
    return "starter_contains_script_or_external_resource";
  }
  if (lower.includes("own marketplaces") || lower.includes("from a marketplace")) {
    return "non_official_source";
  }
  if (lower.includes("page of its own") || lower.includes("templates only")) {
    return "not_a_template";
  }
  if (lower.includes("does not offer")) {
    return "unsupported_base";
  }
  return "invalid_manifest";
}

function daemonErrorToTemplateError(
  status: number,
  bodyText: string,
  fallbackMessage: string,
): OpenArtifactTemplateError {
  let parsedMessage = fallbackMessage;
  let parsed: Record<string, unknown> | null = null;
  try {
    parsed = asRecord(JSON.parse(bodyText));
    if (parsed && typeof parsed.message === "string" && parsed.message.trim().length > 0) {
      parsedMessage = parsed.message.trim();
    }
  } catch {
    // Keep fallback message.
  }
  if (parsed?.code === "template_incompatible") {
    const current = asRecord(parsed.current);
    return new OpenArtifactTemplateError({
      code: "incompatible",
      reasonCode: normalizeDaemonReasonCode(parsed.reasonCode ?? current?.reasonCode),
      message:
        asNonEmptyString(parsed.reasonMessage) ??
        asNonEmptyString(current?.reasonMessage) ??
        parsedMessage,
    });
  }
  if (status === 403 && parsed?.code === "unsupported") {
    return new OpenArtifactTemplateError({
      code: "incompatible",
      reasonCode: inferHostUnsupportedReasonCode(parsedMessage),
      message: parsedMessage,
    });
  }
  if (status === 404) {
    return new OpenArtifactTemplateError({ code: "not_found", message: parsedMessage });
  }
  if (status === 409) {
    return new OpenArtifactTemplateError({ code: "conflict", message: parsedMessage });
  }
  if (status === 400 || status === 422) {
    return new OpenArtifactTemplateError({ code: "invalid_request", message: parsedMessage });
  }
  return new OpenArtifactTemplateError({ code: "unavailable", message: parsedMessage });
}

async function findArtifactIdOnDisk(
  artifactsDir: string,
  submissionId: string,
): Promise<typeof OpenArtifactId.Type | null> {
  let names: string[];
  try {
    names = await NodeFSP.readdir(artifactsDir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException | null)?.code === "ENOENT") return null;
    throw error;
  }
  for (const name of names) {
    if (!name.endsWith(".json")) continue;
    let raw: string;
    try {
      raw = await NodeFSP.readFile(NodePath.join(artifactsDir, name), "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException | null)?.code === "ENOENT") continue;
      throw error;
    }
    const parsed = asRecord(JSON.parse(raw));
    if (parsed === null) {
      throw new Error(`Invalid persisted Open Artifact metadata in ${name}.`);
    }
    if (parsed.bottegaSubmissionId !== submissionId) continue;
    const id = asNonEmptyString(parsed.id) ?? name.slice(0, -".json".length);
    if (id) return OpenArtifactId.make(id);
  }
  return null;
}

const make = Effect.gen(function* () {
  const config = yield* ServerConfig.ServerConfig;
  const http = yield* HttpClient.HttpClient;
  const adapter = yield* OpenArtifact;
  const fileSystem = yield* FileSystem.FileSystem;
  const documentText = yield* DocumentText.DocumentText;
  const threadLaunch = yield* ThreadLaunch.ThreadLaunchService;
  const threads = yield* ThreadManagement.ThreadManagementService;
  const installRequests = Option.getOrUndefined(
    yield* Effect.serviceOption(TemplateInstallRequests),
  );
  const projectStore = yield* ProjectStore.ProjectStoreV2;
  const settingsService = yield* ServerSettingsService;

  // Phase 1 hosts without configured voiceover generation always report "none".
  const voiceoverCapability: OpenArtifactTemplateVoiceoverCapability = "none";

  const getDaemon = () =>
    adapter.daemonConnection().pipe(
      Effect.mapError(
        (error) =>
          new OpenArtifactTemplateError({
            code: "unavailable",
            message: error.message,
          }),
      ),
    );

  const daemonJson = Effect.fn("OpenArtifactTemplates.daemonJson")(function* (
    route: string,
    options?: {
      readonly method?: "GET" | "POST";
      readonly searchParams?: Readonly<Record<string, string | undefined>>;
      readonly body?: unknown;
      readonly timeout?: "15 seconds" | "60 seconds";
      readonly allowIncompatible422?: boolean;
    },
  ) {
    const daemon = yield* getDaemon();
    const url = new URL(`/api/open-artifacts.${route}`, daemon.origin);
    for (const [key, value] of Object.entries(options?.searchParams ?? {})) {
      if (value !== undefined) url.searchParams.set(key, value);
    }
    const headers = { Authorization: `Bearer ${daemon.token}` };
    const response = yield* (
      options?.method === "POST"
        ? http.post(url, {
            headers,
            body: yield* HttpBody.json(options.body ?? {}).pipe(
              Effect.tapError((cause) =>
                Effect.logWarning("Could not encode template daemon request.", { route, cause }),
              ),
              Effect.mapError(
                () =>
                  new OpenArtifactTemplateError({
                    code: "invalid_request",
                    message: "Could not encode template daemon request.",
                  }),
              ),
            ),
          })
        : http.get(url, { headers })
    ).pipe(
      Effect.provideService(FetchHttpClient.RequestInit, { redirect: "error" }),
      Effect.timeout(options?.timeout ?? "15 seconds"),
      Effect.tapError((cause) =>
        Effect.logWarning("Open Artifact template daemon request failed.", { route, cause }),
      ),
      Effect.mapError(
        () =>
          new OpenArtifactTemplateError({
            code: "unavailable",
            message: "Open Artifact daemon is unavailable on this host.",
          }),
      ),
    );

    if (response.status === 204) {
      return { status: 204 as const, json: null, daemon };
    }
    const text = yield* response.text.pipe(Effect.orElseSucceed(() => ""));
    if (
      (response.status === 422 || response.status === 403) &&
      options?.allowIncompatible422 &&
      text.trim().length > 0
    ) {
      const parsedRejected = yield* decodeJsonUnknown(text).pipe(Effect.orElseSucceed(() => null));
      const recordRejected = asRecord(parsedRejected);
      if (
        (response.status === 422 && recordRejected?.code === "template_incompatible") ||
        (response.status === 403 && recordRejected?.code === "unsupported")
      ) {
        return { status: response.status as 422 | 403, json: recordRejected, daemon };
      }
    }
    if (response.status < 200 || response.status >= 300) {
      return yield* daemonErrorToTemplateError(
        response.status,
        text,
        `Open Artifact daemon returned HTTP ${response.status} for ${route}.`,
      );
    }
    let json: unknown = null;
    if (text.trim().length > 0) {
      json = yield* decodeJsonUnknown(text).pipe(
        Effect.tapError((cause) =>
          Effect.logWarning("Open Artifact daemon returned invalid JSON.", { route, cause }),
        ),
        Effect.mapError(
          () =>
            new OpenArtifactTemplateError({
              code: "unavailable",
              message: `Open Artifact daemon returned invalid JSON for ${route}.`,
            }),
        ),
      );
    }
    return { status: response.status, json, daemon };
  });

  const readAndScanStagedZip = Effect.fn("OpenArtifactTemplates.readAndScanStagedZip")(function* (
    home: string,
    sha256: string,
  ) {
    if (!SHA256_RE.test(sha256)) {
      return yield* new OpenArtifactTemplateError({
        code: "invalid_request",
        message: "Invalid template package sha256.",
      });
    }
    const stagedZipPath = NodePath.join(home, "types-staging", `${sha256}.zip`);
    const bytes = yield* Effect.tryPromise({
      try: () => NodeFSP.readFile(stagedZipPath),
      catch: () =>
        new OpenArtifactTemplateError({
          code: "not_found",
          message: "That staged template package is no longer available. Preview it again.",
        }),
    });
    const actualSha = NodeCrypto.createHash("sha256").update(bytes).digest("hex");
    if (actualSha !== sha256) {
      return yield* new OpenArtifactTemplateError({
        code: "conflict",
        message: "Staged template package digest changed before installation.",
      });
    }
    return scanTemplateZipBuffer(bytes);
  });

  const installed: OpenArtifactTemplates["Service"]["installed"] = Effect.fn(
    "OpenArtifactTemplates.installed",
  )(function* () {
    const { json, daemon } = yield* daemonJson("types", { method: "GET" });
    const parsed = asRecord(json);
    const rawTypes = Array.isArray(parsed?.types) ? parsed.types : [];
    const [indexOnDisk, cacheOnDisk] = yield* Effect.promise(() =>
      Promise.all([readTypesIndexOnDisk(daemon.home), readMarketplaceCacheOnDisk(daemon.home)]),
    );

    const compatibleSlugs = new Set<string>();
    for (const cachedEntry of cacheOnDisk.entries) {
      const slug = asNonEmptyString(cachedEntry.slug);
      if (!slug) continue;
      const decision = screenMarketplaceEntry({
        slug,
        marketplace: OFFICIAL_MARKETPLACE_NAME,
        ref: cachedEntry.ref,
        base: cachedEntry.base,
        network: cachedEntry.network,
        capabilities: cachedEntry.capabilities,
        files: Array.isArray(cachedEntry.files)
          ? cachedEntry.files.flatMap((file) => {
              const obj = asRecord(file);
              const filePath = obj ? asNonEmptyString(obj.path) : null;
              return filePath ? [{ path: filePath }] : [];
            })
          : undefined,
      });
      if (decision.includeInQuickstart) {
        compatibleSlugs.add(slug);
      }
    }

    const candidates: Array<{
      readonly raw: Record<string, unknown>;
      readonly id: string;
      readonly uid: string;
      readonly version: string;
      readonly digest: string;
      readonly sha256: string | null;
      readonly base: OpenArtifactTypeId;
      readonly dir: string;
      readonly indexEntry: DaemonTypesJsonEntry;
    }> = [];

    for (const rawItem of rawTypes) {
      const item = asRecord(rawItem);
      if (!item) continue;
      if (item.scope !== "installed" || item.runtime !== "template") continue;
      if (
        item.enabled === false ||
        item.runnable === false ||
        asNonEmptyString(item.blocked) !== null
      ) {
        continue;
      }
      const id = asNonEmptyString(item.id);
      const dir = asNonEmptyString(item.dir);
      if (!id || !dir) continue;
      const indexEntry = indexOnDisk[id];
      // Must be explicitly registered in types.json (never load unmanaged folders).
      if (!indexEntry) continue;
      const scan = yield* Effect.promise(() => scanTemplateDirectory(dir));
      if (!scan.allowed) continue;

      const uid = asNonEmptyString(item.uid) ?? asNonEmptyString(indexEntry.uid);
      const version = asNonEmptyString(item.version) ?? asNonEmptyString(indexEntry.version);
      if (!uid || !version) continue;
      const sha256 = asNonEmptyString(indexEntry.sha256);
      const digest =
        asNonEmptyString(indexEntry.digest) ??
        fallbackDigest({ id, uid, version, ...(sha256 ? { sha256 } : {}) });
      compatibleSlugs.add(id);
      candidates.push({
        raw: item,
        id,
        uid,
        version,
        digest,
        sha256,
        base: scan.base,
        dir,
        indexEntry,
      });
    }

    const templates: InstalledTemplateRecord[] = yield* Effect.forEach(
      candidates,
      (candidate) =>
        Effect.gen(function* () {
          const gallery = asRecord(candidate.raw.gallery);
          const rawInputs = parseTemplateInputs(candidate.raw.inputs);
          const modes = parseTemplateModes(candidate.raw.templates, candidate.base);
          const rawI18n = parseTemplateI18n(candidate.raw.i18n);
          const rawRelated = gallery ? asStringArray(gallery.related) : [];
          const rawDescription =
            typeof candidate.raw.description === "string" ? candidate.raw.description : "";

          const sanitized = sanitizeTemplateMetadataForHost({
            slug: candidate.id,
            description: rawDescription,
            related: rawRelated,
            inputs: rawInputs,
            i18n: rawI18n,
            voiceoverCapability,
            compatibleSlugs,
          });
          const localMeta = yield* Effect.promise(() => readLocalManifestMeta(candidate.dir));
          const cachedIconDataUrl = localMeta.iconDataUrl;
          const mp = candidate.indexEntry.marketplace;
          const marketplace =
            mp && asNonEmptyString(mp.name) && asNonEmptyString(mp.slug)
              ? {
                  name: mp.name!.trim(),
                  slug: mp.slug!.trim(),
                  ...(asNonEmptyString(mp.at) ? { at: mp.at!.trim() } : {}),
                }
              : null;

          return {
            id: candidate.id,
            uid: candidate.uid,
            version: candidate.version,
            digest: candidate.digest,
            sha256: candidate.sha256,
            base: candidate.base,
            name: localMeta.name ?? asNonEmptyString(candidate.raw.title) ?? candidate.id,
            title: gallery ? asNonEmptyString(gallery.title) : null,
            summary:
              asNonEmptyString(candidate.raw.summary) ??
              (gallery ? asNonEmptyString(gallery.summary) : null),
            description: sanitized.description,
            author: asNonEmptyString(candidate.raw.author),
            category:
              asNonEmptyString(candidate.raw.category) ??
              (gallery ? asNonEmptyString(gallery.category) : null),
            tags: gallery ? asStringArray(gallery.tags) : [],
            related: [...sanitized.related],
            inputs: [...sanitized.inputs],
            modes,
            ...(sanitized.i18n !== undefined ? { i18n: sanitized.i18n } : {}),
            voiceoverCapability,
            cachedIconDataUrl,
            marketplace,
            installedFrom:
              asNonEmptyString(candidate.raw.installedFrom) ??
              asNonEmptyString(candidate.indexEntry.source),
          } satisfies InstalledTemplateRecord;
        }),
      { concurrency: 4 },
    );

    return { templates };
  });

  const getInstalledById: OpenArtifactTemplates["Service"]["getInstalledById"] = (id) =>
    installed().pipe(
      Effect.map(({ templates }) => templates.find((template) => template.id === id) ?? null),
    );

  const catalog: OpenArtifactTemplates["Service"]["catalog"] = Effect.fn(
    "OpenArtifactTemplates.catalog",
  )(function* (input) {
    const fetchMode = input.fetchMode ?? "cache_only";
    const daemon = yield* getDaemon();
    let cacheOnDisk = yield* Effect.promise(() => readMarketplaceCacheOnDisk(daemon.home));

    // Strict zero-network guarantee on cache_only when cache has never been populated.
    if (fetchMode === "cache_only" && !cacheOnDisk.exists) {
      return {
        entries: [],
        cachedAt: null,
        fetchError: null,
        sourceLabel: OFFICIAL_MARKETPLACE_SOURCE_LABEL,
        repo: OFFICIAL_MARKETPLACE_REPO,
      };
    }

    let daemonEntries: Record<string, unknown>[] = [];
    let daemonCachedAt: string | null = null;
    let daemonFetchError: string | null = null;

    if (fetchMode !== "cache_only" || cacheOnDisk.exists) {
      const response = yield* daemonJson("marketplaces.entries", {
        method: "GET",
        searchParams: {
          name: OFFICIAL_MARKETPLACE_NAME,
          fetchMode,
          ...(fetchMode === "refresh" ? { refresh: "1" } : {}),
        },
        timeout: fetchMode === "cache_only" ? "15 seconds" : "60 seconds",
      });
      const parsed = asRecord(response.json);
      if (parsed) {
        const marketplaceView = asRecord(parsed.marketplace);
        // Managed daemon always sets `cachedAt: read2?.readAt ?? null`. Never fall back to
        // `marketplace.readAt`, which records the timestamp of a failed attempt when no cache exists.
        daemonCachedAt = Object.prototype.hasOwnProperty.call(parsed, "cachedAt")
          ? asNonEmptyString(parsed.cachedAt)
          : (asNonEmptyString(marketplaceView?.fetchedAt) ?? null);
        if (fetchMode !== "cache_only") {
          daemonFetchError = asNonEmptyString(marketplaceView?.error);
        }
        if (Array.isArray(parsed.entries)) {
          daemonEntries = parsed.entries.filter(
            (entry): entry is Record<string, unknown> => asRecord(entry) !== null,
          );
        }
      }
      if (fetchMode !== "cache_only") {
        cacheOnDisk = yield* Effect.promise(() => readMarketplaceCacheOnDisk(daemon.home));
      }
    }

    const indexOnDisk = yield* Effect.promise(() => readTypesIndexOnDisk(daemon.home));
    const blockedInstalledById = new Map<string, string>();
    const blockedInstalledByUid = new Map<string, string>();
    if (Object.keys(indexOnDisk).length > 0) {
      const typesResult = yield* daemonJson("types", { method: "GET" }).pipe(
        Effect.orElseSucceed(() => null),
      );
      if (typesResult !== null) {
        const rawTypesList = Array.isArray(asRecord(typesResult.json)?.types)
          ? (asRecord(typesResult.json)?.types as unknown[])
          : [];
        const usableInstalledIds = new Set<string>();
        const reasonById = new Map<string, string>();
        for (const rawType of rawTypesList) {
          const item = asRecord(rawType);
          if (!item || item.scope !== "installed") continue;
          const id = asNonEmptyString(item.id);
          if (!id) continue;
          const blockedReason = asNonEmptyString(item.blocked);
          if (blockedReason !== null) {
            reasonById.set(id, blockedReason);
            continue;
          }
          if (item.enabled === false || item.runnable === false) {
            reasonById.set(id, "This installed template is disabled on this host.");
            continue;
          }
          const dir = asNonEmptyString(item.dir);
          if (dir === null) {
            reasonById.set(id, "This installed template is unavailable on this host.");
            continue;
          }
          const scan = yield* Effect.promise(() => scanTemplateDirectory(dir));
          if (scan.allowed) {
            usableInstalledIds.add(id);
          } else {
            reasonById.set(id, scan.reasonMessage);
          }
        }
        for (const [installedId, entry] of Object.entries(indexOnDisk)) {
          if (usableInstalledIds.has(installedId)) continue;
          const reason =
            reasonById.get(installedId) ??
            "This installed template is blocked or disabled on this host.";
          blockedInstalledById.set(installedId, reason);
          if (entry.uid) blockedInstalledByUid.set(entry.uid, reason);
        }
      }
    }

    // First pass: screen every entry using raw cache `ref` and lockfile `files[].path`.
    const daemonBySlug = new Map<string, Record<string, unknown>>();
    for (const entry of daemonEntries) {
      const slug = asNonEmptyString(entry.slug);
      if (slug) daemonBySlug.set(slug, entry);
    }

    const sourceSlugs = new Set<string>([
      ...cacheOnDisk.entriesBySlug.keys(),
      ...daemonBySlug.keys(),
    ]);

    const screened: Array<{
      readonly slug: string;
      readonly rawCache: RawCachedMarketplaceEntry | undefined;
      readonly daemonEntry: Record<string, unknown> | undefined;
      readonly decision: Extract<
        ReturnType<typeof screenMarketplaceEntry>,
        { includeInCatalog: true }
      >;
    }> = [];
    const compatibleSlugs = new Set<string>();

    for (const slug of sourceSlugs) {
      const rawCache = cacheOnDisk.entriesBySlug.get(slug);
      const daemonEntry = daemonBySlug.get(slug);
      const rawFiles = Array.isArray(rawCache?.files)
        ? rawCache.files.flatMap((file) => {
            const obj = asRecord(file);
            const filePath = obj ? asNonEmptyString(obj.path) : null;
            return filePath ? [{ path: filePath }] : [];
          })
        : undefined;

      const decision = screenMarketplaceEntry({
        slug,
        marketplace: asNonEmptyString(daemonEntry?.marketplace) ?? OFFICIAL_MARKETPLACE_NAME,
        ref: rawCache?.ref,
        base: rawCache?.base ?? daemonEntry?.base,
        network: rawCache?.network ?? daemonEntry?.network,
        capabilities: rawCache?.capabilities ?? daemonEntry?.capabilities,
        files: rawFiles,
      });

      if (!decision.includeInCatalog) continue;
      const entryUid = asNonEmptyString(daemonEntry?.uid) ?? asNonEmptyString(rawCache?.uid);
      const daemonBlockedReason =
        asNonEmptyString(daemonEntry?.blocked) ??
        blockedInstalledById.get(slug) ??
        (entryUid ? blockedInstalledByUid.get(entryUid) : undefined) ??
        null;
      const effectiveDecision: Extract<
        ReturnType<typeof screenMarketplaceEntry>,
        { includeInCatalog: true }
      > = decision.compatibility.status === "compatible" && daemonBlockedReason !== null
        ? {
            includeInCatalog: true,
            includeInQuickstart: false,
            base: decision.base,
            compatibility: {
              status: "incompatible",
              reasonCode: inferHostUnsupportedReasonCode(daemonBlockedReason),
              reasonMessage: daemonBlockedReason,
            },
          }
        : decision;
      if (effectiveDecision.compatibility.status === "compatible") {
        compatibleSlugs.add(slug);
      }
      screened.push({ slug, rawCache, daemonEntry, decision: effectiveDecision });
    }

    const entries: MarketplaceTemplateEntry[] = [];
    for (const { slug, rawCache, daemonEntry, decision } of screened) {
      const gallery = asRecord(rawCache?.gallery);
      const uid = asNonEmptyString(daemonEntry?.uid) ?? asNonEmptyString(rawCache?.uid);
      const name = asNonEmptyString(daemonEntry?.name) ?? asNonEmptyString(rawCache?.name) ?? slug;
      const version =
        asNonEmptyString(daemonEntry?.version) ?? asNonEmptyString(rawCache?.version) ?? "0.0.0";
      if (!uid) continue;

      const digest =
        asNonEmptyString(daemonEntry?.digest) ?? asNonEmptyString(rawCache?.digest) ?? null;
      const rawDescription =
        (typeof daemonEntry?.description === "string"
          ? daemonEntry.description
          : typeof rawCache?.description === "string"
            ? rawCache.description
            : "") ?? "";
      const rawRelated = asStringArray(daemonEntry?.related ?? gallery?.related);
      const rawInputs = parseTemplateInputs(daemonEntry?.inputs ?? rawCache?.inputs);
      const modes = parseTemplateModes(
        daemonEntry?.templates ?? rawCache?.templates,
        decision.base,
      );
      const rawI18n = parseTemplateI18n(daemonEntry?.i18n ?? rawCache?.i18n);

      const sanitized = sanitizeTemplateMetadataForHost({
        slug,
        description: rawDescription,
        related: rawRelated,
        inputs: rawInputs,
        i18n: rawI18n,
        voiceoverCapability,
        compatibleSlugs,
      });

      const iconPath =
        extractRelativeImagePath(rawCache?.icon) ?? extractRelativeImagePath(daemonEntry?.icon);
      const rawPreviewList = Array.isArray(gallery?.preview)
        ? gallery.preview
        : Array.isArray(daemonEntry?.preview)
          ? daemonEntry.preview
          : [];
      const previewPaths = rawPreviewList
        .map((item) => extractRelativeImagePath(item))
        .filter((item): item is string => item !== null);

      const daemonFilesObj = asRecord(daemonEntry?.files);
      const rawFilesArr = Array.isArray(rawCache?.files) ? rawCache.files : [];
      const fileCount =
        typeof daemonFilesObj?.count === "number" && daemonFilesObj.count >= 0
          ? Math.floor(daemonFilesObj.count)
          : rawFilesArr.length;
      const totalBytes =
        typeof daemonFilesObj?.bytes === "number" && daemonFilesObj.bytes >= 0
          ? Math.floor(daemonFilesObj.bytes)
          : rawFilesArr.reduce((acc, file) => {
              const obj = asRecord(file);
              return (
                acc + (typeof obj?.size === "number" && obj.size > 0 ? Math.floor(obj.size) : 0)
              );
            }, 0);

      const installedEntry =
        Object.values(indexOnDisk).find((entry) => entry.uid === uid) ?? indexOnDisk[slug];
      const installedVersion = installedEntry ? asNonEmptyString(installedEntry.version) : null;
      const installedDigest = installedEntry ? asNonEmptyString(installedEntry.digest) : null;
      const isInstalled = installedEntry !== undefined && installedEntry.uid === uid;
      const updateAvailable =
        isInstalled &&
        decision.compatibility.status === "compatible" &&
        ((digest !== null && installedDigest !== null && digest !== installedDigest) ||
          (installedVersion !== null && installedVersion !== version));

      entries.push({
        entryKey: `${slug}@${OFFICIAL_MARKETPLACE_NAME}`,
        marketplace: OFFICIAL_MARKETPLACE_NAME,
        slug,
        uid,
        name,
        title:
          asNonEmptyString(daemonEntry?.title) ??
          (gallery ? asNonEmptyString(gallery.title) : null),
        summary:
          asNonEmptyString(daemonEntry?.summary) ??
          (gallery ? asNonEmptyString(gallery.summary) : null),
        description: sanitized.description,
        version,
        digest,
        base: decision.base,
        category:
          asNonEmptyString(daemonEntry?.category) ??
          (gallery ? asNonEmptyString(gallery.category) : null),
        tags: asStringArray(daemonEntry?.tags ?? gallery?.tags),
        needs: asStringArray(daemonEntry?.needs ?? gallery?.needs),
        related: [...sanitized.related],
        author: asNonEmptyString(daemonEntry?.author) ?? asNonEmptyString(rawCache?.author),
        license: asNonEmptyString(daemonEntry?.license) ?? asNonEmptyString(rawCache?.license),
        homepage: asNonEmptyString(daemonEntry?.homepage) ?? asNonEmptyString(rawCache?.homepage),
        iconPath,
        previewPaths,
        inputs: [...sanitized.inputs],
        modes,
        ...(sanitized.i18n !== undefined ? { i18n: sanitized.i18n } : {}),
        fileCount,
        totalBytes,
        installed: isInstalled,
        installedVersion: isInstalled ? installedVersion : null,
        installedDigest: isInstalled ? installedDigest : null,
        updateAvailable,
        compatibility: decision.compatibility,
      });
    }

    return {
      entries,
      cachedAt: daemonCachedAt ?? cacheOnDisk.cachedAt,
      fetchError: daemonFetchError,
      sourceLabel: OFFICIAL_MARKETPLACE_SOURCE_LABEL,
      repo: OFFICIAL_MARKETPLACE_REPO,
    };
  });

  const image: OpenArtifactTemplates["Service"]["image"] = Effect.fn("OpenArtifactTemplates.image")(
    function* (input) {
      const fetchMode = input.fetchMode ?? "cache_only";
      if (!isValidTemplateSlug(input.slug) || !isSafeRelativeAssetPath(input.path)) {
        return yield* new OpenArtifactTemplateError({
          code: "invalid_request",
          message: "Invalid template slug or asset path.",
        });
      }

      const daemon = yield* getDaemon();
      if (fetchMode === "cache_only") {
        const cacheOnDisk = yield* Effect.promise(() => readMarketplaceCacheOnDisk(daemon.home));
        if (!cacheOnDisk.exists) {
          return { dataUrl: null };
        }
      }

      const response = yield* daemonJson("marketplaces.image", {
        method: "GET",
        searchParams: {
          name: OFFICIAL_MARKETPLACE_NAME,
          slug: input.slug,
          path: input.path,
          fetchMode,
          as: "json",
        },
      }).pipe(
        Effect.catchIf(
          (error) => error.code === "not_found",
          () => Effect.succeed({ status: 204 as const, json: null, daemon }),
        ),
      );

      if (response.status === 204 || response.json === null) {
        return { dataUrl: null };
      }
      const parsed = asRecord(response.json);
      const dataUrl = parsed ? asNonEmptyString(parsed.dataUrl) : null;
      return { dataUrl };
    },
  );

  const previewInstall: OpenArtifactTemplates["Service"]["previewInstall"] = Effect.fn(
    "OpenArtifactTemplates.previewInstall",
  )(function* (input) {
    if (!isOfficialMarketplaceEntryKey(input.entryKey)) {
      return yield* new OpenArtifactTemplateError({
        code: "incompatible",
        reasonCode: "non_official_source",
        message: `Only official marketplace templates (<slug>@open-artifacts) are supported in Phase 1.`,
      });
    }

    const { status, json, daemon } = yield* daemonJson("types.preview", {
      method: "POST",
      body: { entry: input.entryKey },
      timeout: "60 seconds",
      allowIncompatible422: true,
    });
    const preview = asRecord(json);
    if (!preview) {
      return yield* new OpenArtifactTemplateError({
        code: "unavailable",
        message: "Open Artifact daemon returned an invalid preview response.",
      });
    }

    if (status === 422 || status === 403) {
      const current = asRecord(preview.current);
      const bases = normalizeBases(current?.base);
      const offered = offeredTemplateBases(bases);
      const base = offered.length === 1 ? offered[0]! : null;
      const message =
        asNonEmptyString(preview.reasonMessage) ??
        asNonEmptyString(current?.reasonMessage) ??
        asNonEmptyString(preview.message) ??
        "This template does not meet Bottega's pure-template safety requirements.";
      return {
        allowed: false,
        reasonCode:
          status === 403
            ? inferHostUnsupportedReasonCode(message)
            : normalizeDaemonReasonCode(preview.reasonCode ?? current?.reasonCode),
        reasonMessage: message,
        id: asNonEmptyString(current?.id) ?? input.entryKey.split("@")[0]!,
        uid: asNonEmptyString(current?.uid) ?? "",
        name: asNonEmptyString(current?.name) ?? input.entryKey.split("@")[0]!,
        version: asNonEmptyString(current?.version) ?? "0.0.0",
        digest: asNonEmptyString(current?.digest) ?? "",
        base,
        bases: [...offered],
        source: input.entryKey,
        starterFiles: [],
        skillSummary: null,
        warnings: [],
      };
    }

    const id = asNonEmptyString(preview.id) ?? input.entryKey.split("@")[0]!;
    const uid = asNonEmptyString(preview.uid) ?? "";
    const name = asNonEmptyString(preview.name) ?? id;
    const version = asNonEmptyString(preview.version) ?? "0.0.0";
    const digest = asNonEmptyString(preview.digest) ?? "";
    const sha256 = asNonEmptyString(preview.sha256);
    const source = asNonEmptyString(preview.source) ?? input.entryKey;
    const warnings = asStringArray(preview.warnings);
    const skillObj = asRecord(preview.skill);
    const skillSummary =
      skillObj && asNonEmptyString(skillObj.path)
        ? {
            path: skillObj.path as string,
            chars: typeof skillObj.chars === "number" ? Math.max(0, Math.floor(skillObj.chars)) : 0,
            lines: typeof skillObj.lines === "number" ? Math.max(0, Math.floor(skillObj.lines)) : 0,
            ...(typeof skillObj.text === "string" ? { excerpt: skillObj.text.slice(0, 400) } : {}),
          }
        : null;

    if (!sha256) {
      return {
        allowed: false,
        reasonCode: "invalid_manifest",
        reasonMessage: "Daemon preview did not stage a verifiable package archive.",
        id,
        uid,
        name,
        version,
        digest,
        base: null,
        bases: normalizeBases(asRecord(preview.template)?.base),
        source,
        starterFiles: asStringArray(asRecord(preview.template)?.starter),
        skillSummary,
        warnings,
      };
    }

    const scan = yield* readAndScanStagedZip(daemon.home, sha256);
    if (!scan.allowed) {
      return {
        allowed: false,
        reasonCode: scan.reasonCode,
        reasonMessage: scan.reasonMessage,
        id,
        uid,
        name,
        version,
        digest,
        base: scan.base,
        bases: [...scan.bases],
        source,
        starterFiles: [...scan.starterFiles],
        skillSummary,
        warnings,
      };
    }

    return {
      allowed: true,
      sha256,
      id,
      uid,
      name,
      version,
      digest: digest || sha256,
      base: scan.base,
      bases: [...scan.bases],
      source,
      starterFiles: [...scan.starterFiles],
      skillSummary,
      warnings,
    };
  });

  const install: OpenArtifactTemplates["Service"]["install"] = Effect.fn(
    "OpenArtifactTemplates.install",
  )(function* (input) {
    const daemon = yield* getDaemon();
    // Always re-scan staged archive right before installation so no incompatible sha256 can slip through.
    const scan = yield* readAndScanStagedZip(daemon.home, input.sha256);
    if (!scan.allowed) {
      return yield* new OpenArtifactTemplateError({
        code: "incompatible",
        reasonCode: scan.reasonCode,
        message: scan.reasonMessage,
      });
    }

    const { json } = yield* daemonJson("types.install", {
      method: "POST",
      body: { sha256: input.sha256, counted: false },
      timeout: "60 seconds",
    });
    const installedResp = asRecord(json);
    const installedId = installedResp ? asNonEmptyString(installedResp.id) : null;

    yield* adapter.notifyTemplates();

    const { templates } = yield* installed();
    const record =
      (installedId ? templates.find((item) => item.id === installedId) : undefined) ??
      templates.find((item) => item.sha256 === input.sha256);
    if (!record) {
      return yield* new OpenArtifactTemplateError({
        code: "install_failed",
        message: "Template was installed, but failed post-install policy verification.",
      });
    }
    return { installed: record };
  });

  const previewUpdate: OpenArtifactTemplates["Service"]["previewUpdate"] = Effect.fn(
    "OpenArtifactTemplates.previewUpdate",
  )(function* (input) {
    const current = yield* getInstalledById(input.id);
    if (current === null) {
      return yield* new OpenArtifactTemplateError({
        code: "not_found",
        message: `Template "${input.id}" is not installed on this computer.`,
      });
    }

    const { status, json, daemon } = yield* daemonJson("types.update", {
      method: "POST",
      body: { id: input.id },
      timeout: "60 seconds",
      allowIncompatible422: true,
    });
    const preview = asRecord(json);
    if (!preview) {
      return yield* new OpenArtifactTemplateError({
        code: "unavailable",
        message: "Open Artifact daemon returned an invalid update preview.",
      });
    }

    if (status === 422 || status === 403) {
      const currentMeta = asRecord(preview.current);
      const offered = offeredTemplateBases(currentMeta?.base);
      const base = offered.length === 1 ? offered[0]! : current.base;
      const message =
        asNonEmptyString(preview.reasonMessage) ??
        asNonEmptyString(currentMeta?.reasonMessage) ??
        asNonEmptyString(preview.message) ??
        "This update does not meet Bottega's pure-template safety requirements.";
      return {
        allowed: false,
        reasonCode:
          status === 403
            ? inferHostUnsupportedReasonCode(message)
            : normalizeDaemonReasonCode(preview.reasonCode ?? currentMeta?.reasonCode),
        reasonMessage: message,
        upToDate: false,
        id: current.id,
        uid: asNonEmptyString(currentMeta?.uid) ?? current.uid,
        name: asNonEmptyString(currentMeta?.name) ?? current.name,
        fromVersion: current.version,
        toVersion: asNonEmptyString(currentMeta?.version) ?? current.version,
        fromDigest: current.digest,
        toDigest: asNonEmptyString(currentMeta?.digest) ?? current.digest,
        base,
        starterFiles: [],
        changes: null,
        warnings: [],
      };
    }

    const toVersion = asNonEmptyString(preview.version) ?? current.version;
    const sha256 = asNonEmptyString(preview.sha256);
    const toDigest = asNonEmptyString(preview.digest) ?? sha256 ?? current.digest;
    const name = asNonEmptyString(preview.name) ?? current.name;
    const uid = asNonEmptyString(preview.uid) ?? current.uid;
    const warnings = asStringArray(preview.warnings);
    const changes = parseUpdateChanges(preview.changes);
    const upToDate =
      (sha256 !== null && current.sha256 !== null && sha256 === current.sha256) ||
      (toDigest === current.digest && toVersion === current.version);

    if (!sha256) {
      return {
        allowed: false,
        reasonCode: "invalid_manifest",
        reasonMessage: "Update preview did not stage a verifiable package archive.",
        upToDate,
        id: current.id,
        uid,
        name,
        fromVersion: current.version,
        toVersion,
        fromDigest: current.digest,
        toDigest,
        base: current.base,
        starterFiles: [],
        changes,
        warnings,
      };
    }

    const scan = yield* readAndScanStagedZip(daemon.home, sha256);
    if (!scan.allowed) {
      return {
        allowed: false,
        reasonCode: scan.reasonCode,
        reasonMessage: scan.reasonMessage,
        upToDate,
        id: current.id,
        uid,
        name,
        fromVersion: current.version,
        toVersion,
        fromDigest: current.digest,
        toDigest,
        base: scan.base,
        starterFiles: [...scan.starterFiles],
        changes,
        warnings,
      };
    }

    return {
      allowed: true,
      upToDate,
      sha256,
      id: current.id,
      uid,
      name,
      fromVersion: current.version,
      toVersion,
      fromDigest: current.digest,
      toDigest,
      base: scan.base,
      starterFiles: [...scan.starterFiles],
      changes,
      warnings,
    };
  });

  const applyUpdate: OpenArtifactTemplates["Service"]["applyUpdate"] = Effect.fn(
    "OpenArtifactTemplates.applyUpdate",
  )(function* (input) {
    const daemon = yield* getDaemon();
    const scan = yield* readAndScanStagedZip(daemon.home, input.sha256);
    if (!scan.allowed) {
      return yield* new OpenArtifactTemplateError({
        code: "incompatible",
        reasonCode: scan.reasonCode,
        message: scan.reasonMessage,
      });
    }

    yield* daemonJson("types.update", {
      method: "POST",
      body: { id: input.id, sha256: input.sha256, counted: false },
      timeout: "60 seconds",
    });

    yield* adapter.notifyTemplates();

    const updated = yield* getInstalledById(input.id);
    if (!updated) {
      return yield* new OpenArtifactTemplateError({
        code: "install_failed",
        message: "Updated template failed post-install verification.",
      });
    }
    return { installed: updated };
  });

  const uninstall: OpenArtifactTemplates["Service"]["uninstall"] = Effect.fn(
    "OpenArtifactTemplates.uninstall",
  )(function* (input) {
    yield* daemonJson("types.uninstall", {
      method: "POST",
      body: { id: input.id },
    });
    yield* adapter.notifyTemplates();
    return { uninstalledId: input.id };
  });

  const resolveProjectRuntimeMode = Effect.fn("OpenArtifactTemplates.resolveProjectRuntimeMode")(
    function* (projectId: OpenArtifactTemplateSubmitInput["projectId"]) {
      const hostSettings = yield* settingsService.getSettings.pipe(
        Effect.tapError((cause) =>
          Effect.logWarning("Could not read project permission settings.", { projectId, cause }),
        ),
        Effect.mapError(
          () =>
            new OpenArtifactTemplateError({
              code: "unavailable",
              message: "Could not read project permission settings.",
            }),
        ),
      );
      const project = Option.getOrUndefined(
        yield* projectStore.get(projectId).pipe(
          Effect.tapError((cause) =>
            Effect.logWarning("Could not read project settings.", { projectId, cause }),
          ),
          Effect.mapError(
            () =>
              new OpenArtifactTemplateError({
                code: "unavailable",
                message: "Could not read project settings.",
              }),
          ),
        ),
      );
      return (
        resolveProjectSettings(hostSettings, projectId, project).settings.defaultRuntimeMode ??
        DEFAULT_RUNTIME_MODE
      );
    },
  );

  const findArtifactIdBySubmissionId = Effect.fn(
    "OpenArtifactTemplates.findArtifactIdBySubmissionId",
  )(function* (submissionId: string) {
    const artifactsDir = NodePath.join(config.baseDir, "open-artifact", "artifacts");
    return yield* Effect.tryPromise({
      try: () => findArtifactIdOnDisk(artifactsDir, submissionId),
      catch: () =>
        new OpenArtifactTemplateError({
          code: "unavailable",
          message: "Could not inspect persisted Open Artifact records.",
        }),
    });
  });

  const submissions = yield* makeTemplateSubmissionStore({
    filePath: NodePath.join(config.baseDir, "open-artifact", "template-submissions.json"),
    getInstalledTemplate: getInstalledById,
    resolveProjectRuntimeMode,
    findArtifactIdBySubmissionId,
  }).pipe(
    Effect.provideService(ServerConfig.ServerConfig, config),
    Effect.provideService(FileSystem.FileSystem, fileSystem),
    Effect.provideService(DocumentText.DocumentText, documentText),
    Effect.provideService(ThreadLaunch.ThreadLaunchService, threadLaunch),
    Effect.provideService(ThreadManagement.ThreadManagementService, threads),
  );

  const service = OpenArtifactTemplates.of({
    catalog,
    installed,
    image,
    previewInstall,
    install,
    previewUpdate,
    applyUpdate,
    uninstall,
    submit: submissions.submit,
    submissionStatus: Effect.fn("OpenArtifactTemplates.submissionStatus")(
      (input: OpenArtifactTemplateSubmissionStatusInput) =>
        submissions.getStatus(input.submissionId),
    ),
    getInstalledById,
  });

  // Register bridge with Adapter for dynamic template type_url checks and first-publish digest/dedup enforcement.
  yield* adapter.registerTemplatesBridge({
    resolveInstalledTemplate: (typeId) =>
      getInstalledById(typeId).pipe(
        Effect.map((record) =>
          record === null
            ? null
            : {
                id: record.id,
                uid: record.uid,
                version: record.version,
                digest: record.digest,
                base: record.base,
              },
        ),
        Effect.orElseSucceed(() => null),
      ),
    prepareSubmissionPublish: submissions.prepareSubmissionPublish,
    recordSubmissionArtifact: submissions.recordArtifactCreated,
  });
  yield* Effect.addFinalizer(() => adapter.registerTemplatesBridge(null));

  // Register runtime with TemplateInstallRequests so in-chat approval cards use this host's scanner and installer.
  if (installRequests !== undefined) {
    yield* installRequests.registerTemplates({
      getInstalledById,
      previewInstall,
      install,
    });
    yield* Effect.addFinalizer(() => installRequests.registerTemplates(null));
  }

  return service;
});

export const layer = Layer.effect(OpenArtifactTemplates, make);
