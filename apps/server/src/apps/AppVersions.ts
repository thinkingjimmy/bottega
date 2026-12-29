/**
 * [INPUT]: Managed project folders, JSON Schema meta-schemas, and a cross-process filesystem lease.
 * [OUTPUT]: Validated manifests, working copies, and publication and restoration by snapshot identity.
 * [POS]: Filesystem implementation for AppRegistry and AppAssets.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Publishing and the current pointer require atomic filesystem operations.
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  normalizeProjectManifest,
  AppCreate,
  AppManifest,
  AppRelativePath,
  AppVersion,
} from "@t3tools/contracts/bottega";
import { Ajv, type ValidateFunction } from "ajv";
import { Ajv2020 } from "ajv/dist/2020.js";
import * as Schema from "effect/Schema";
import { lock } from "proper-lockfile";
import { stamp } from "./WorkspaceDisk.ts";
import { appDirectory, appError, appFile, statIfPresent } from "./AppPaths.ts";

const manifestFilename = "app.json";
const versionFilename = "version.json";
const uuid = "[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}";
const snapshotPattern = new RegExp(`^[0-9]{4}(?:-${uuid})?$`);
const stagePattern = new RegExp(`^(?:[0-9]{4}|\\.[0-9]{4}-${uuid})\\.tmp$`);
const pointerPattern = new RegExp(`^\\.current-${uuid}$`);
const maxSize = 50 * 1024 * 1024;
const versionLabel = (version: number) => String(version).padStart(4, "0");
const versionNumber = (label: string) => Number(label.slice(0, 4));
const decodeManifest = Schema.decodeUnknownSync(AppManifest);
const decodeVersion = Schema.decodeUnknownSync(AppVersion);
const isAssetPath = Schema.is(AppRelativePath);
const versionPath = (appId: string) => [".bottega", "app-versions", appId];
const workingPath = (appId: string) => [".bottega", "apps", appId];
const schemaOptions = { strict: false, validateFormats: false, addUsedSchema: false };
const draft07 = new Ajv(schemaOptions);
const draft2020 = new Ajv2020(schemaOptions);
const functionSchemas = new Map<string, ValidateFunction>();

export const versionRoot = (root: string) => appDirectory(root, [".bottega", "app-versions"]);
const appVersionDirectory = (root: string, appId: string) => appDirectory(root, versionPath(appId));

async function readManifest(directory: string, appId: string): Promise<AppManifest> {
  let manifest: AppManifest;
  try {
    const filename = await appFile(directory, manifestFilename);
    if (!filename || (await NodeFSP.stat(filename)).size > 64 * 1024) throw new Error();
    const value: unknown = JSON.parse(await NodeFSP.readFile(filename, "utf8"));
    if (typeof value !== "object" || value === null || "network" in value) throw new Error();
    manifest = normalizeProjectManifest(decodeManifest(value));
    if (
      manifest.id !== appId ||
      manifest.id.startsWith("bottega.") ||
      manifest.browser?.observe?.thumbnails ||
      !manifest.name.trim() ||
      !/\.html?$/i.test(manifest.entry) ||
      !(await appFile(directory, manifest.entry))
    ) {
      throw new Error();
    }
  } catch {
    throw appError("Check the App manifest and its HTML entry file.");
  }
  // Only desktop and web host the file consent flow and workspace bridge.
  // Apply the same restriction when loading an existing snapshot or a new draft.
  if (!manifest.projectFiles) return manifest;
  const supportedClients =
    manifest.supportedClients?.filter((client) => client !== "mobile") ??
    (["desktop", "web"] as const);
  if (!supportedClients.length)
    throw appError("Apps using project files must support desktop or web.", "unsupported_client");
  return { ...manifest, supportedClients };
}

export function compileFunctionSchema(
  schema: NonNullable<AppManifest["ai"]>["functions"][number]["input"],
) {
  const key = JSON.stringify(schema);
  const cached = functionSchemas.get(key);
  if (cached) return cached;
  const dialect = schema.$schema;
  const validator =
    typeof dialect === "string" &&
    dialect.replace(/#$/, "") === "http://json-schema.org/draft-07/schema"
      ? draft07
      : draft2020;
  const compiled = validator.compile(schema);
  validator.removeSchema(schema);
  if ("$async" in compiled && compiled.$async === true) {
    throw appError("Asynchronous JSON Schemas are not supported.");
  }
  if (functionSchemas.size === 128) {
    const oldest = functionSchemas.keys().next().value;
    if (oldest !== undefined) functionSchemas.delete(oldest);
  }
  functionSchemas.set(key, compiled);
  return compiled;
}

export function validateAppAiInput(
  manifest: AppManifest,
  name: string,
  input: Readonly<Record<string, unknown>>,
) {
  const fn = manifest.ai?.functions.find((candidate) => candidate.name === name);
  if (!fn) throw appError("The App has not declared this AI function.");
  if (!compileFunctionSchema(fn.input)(input))
    throw appError("The input does not match the App's function schema.");
  return fn;
}

export async function checkManifest(directory: string, appId: string) {
  const manifest = await readManifest(directory, appId);
  for (const fn of manifest.ai?.functions ?? []) {
    for (const direction of ["input", "output"] as const) {
      try {
        compileFunctionSchema(fn[direction]);
      } catch (cause) {
        const detail =
          cause instanceof Error ? cause.message.slice(0, 500) : "Invalid JSON Schema.";
        throw appError(
          `AI function "${fn.name}" has an invalid ${direction} JSON Schema: ${detail}`,
        );
      }
    }
  }
  return manifest;
}

async function readPointer(directory: string, name: "current" | "latest" = "current") {
  const filename = await appFile(directory, name);
  if (filename === undefined) return;
  if ((await NodeFSP.stat(filename)).size > 64)
    throw appError("The App version pointer is invalid.");
  const version = (await NodeFSP.readFile(filename, "utf8")).trim();
  if (!snapshotPattern.test(version) || versionNumber(version) === 0) {
    throw appError("The App version pointer is invalid.");
  }
  return version;
}

async function writePointer(directory: string, name: "current" | "latest", label: string) {
  const temporary = NodePath.join(directory, `.current-${NodeCrypto.randomUUID()}`);
  await NodeFSP.writeFile(temporary, label + "\n", { flag: "wx", mode: 0o600 });
  try {
    await NodeFSP.rename(temporary, NodePath.join(directory, name));
  } finally {
    await NodeFSP.rm(temporary, { force: true });
  }
}

async function listLabels(directory: string) {
  return (await NodeFSP.readdir(directory, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory() && snapshotPattern.test(entry.name))
    .map(({ name }) => name)
    .sort((a, b) => b.localeCompare(a));
}

async function identityOfSnapshot(directory: string, label: string) {
  if (label.length > 4) return label;
  const { dev, ino, birthtimeNs } = await NodeFSP.stat(directory, { bigint: true });
  return `legacy-${NodeCrypto.createHash("sha256").update(`${dev}:${ino}:${birthtimeNs}`).digest("hex")}`;
}

async function readVersion(directory: string, label: string, current: string | undefined) {
  const filename = await appFile(directory, versionFilename);
  if (filename === undefined || (await NodeFSP.stat(filename)).size > 16 * 1024) {
    throw appError("The App version record is invalid.");
  }
  const metadata = decodeVersion({
    ...JSON.parse(await NodeFSP.readFile(filename, "utf8")),
    snapshotId: await identityOfSnapshot(directory, label),
    current: label === current,
  });
  if (metadata.version !== versionNumber(label))
    throw appError("The App version record is invalid.");
  return metadata;
}

export async function readCurrent(root: string, appId: string) {
  const versions = await appVersionDirectory(root, appId);
  if (versions === undefined) return;
  const pointerFile = NodePath.join(versions, "current");
  const before = await NodeFSP.lstat(pointerFile, { bigint: true }).catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
    },
  );
  if (!before) return;
  const pointer = stamp(before);
  const label = await readPointer(versions);
  if (label === undefined) return;
  const directory = await appDirectory(versions, [label]);
  if (directory === undefined) return;
  const version = await readVersion(directory, label, label);
  const manifest = await readManifest(directory, appId);
  const pinned = (await statIfPresent(NodePath.join(versions, "unpinned"))) === undefined;
  if (stamp(await NodeFSP.lstat(pointerFile, { bigint: true })) !== pointer)
    throw appError("The published version changed.");
  return {
    pointer,
    directory,
    version: version.version,
    snapshotId: version.snapshotId,
    manifest,
    pinned,
  };
}

export async function listVersions(root: string, appId: string) {
  const versions = await appVersionDirectory(root, appId);
  if (versions === undefined) return [];
  const current = await readPointer(versions);
  if (current === undefined) return [];
  const labels = await publishedLabels(versions, current);
  return Promise.all(
    labels.map((label) => readVersion(NodePath.join(versions, label), label, current)),
  );
}

async function publishedLabels(directory: string, current: string, labels?: string[]) {
  const latest = await readPointer(directory, "latest");
  const last = Math.max(versionNumber(current), latest === undefined ? 0 : versionNumber(latest));
  return (labels ?? (await listLabels(directory))).filter((label) => versionNumber(label) <= last);
}

export async function createWorkingDirectory(root: string, input: typeof AppCreate.Type) {
  const parent = (await appDirectory(root, [".bottega", "apps"], true))!;
  const directory = NodePath.join(parent, input.id);
  if (!input.name.trim() || input.id.startsWith("bottega."))
    throw appError("Give the App a name and an ID that is not reserved.");
  try {
    await NodeFSP.mkdir(directory, { mode: 0o700 });
  } catch (cause) {
    if (cause instanceof Error && "code" in cause && cause.code === "EEXIST")
      throw appError("An App working folder already exists for this ID.");
    throw cause;
  }
  try {
    const manifest: AppManifest = {
      ...input,
      version: 1,
      entry: "index.html",
      tables: [],
      sdk: "1",
    };
    await NodeFSP.writeFile(
      NodePath.join(directory, manifestFilename),
      JSON.stringify(manifest, null, 2) + "\n",
      { flag: "wx", mode: 0o600 },
    );
    return { path: directory };
  } catch (cause) {
    await NodeFSP.rmdir(directory).catch(() => {});
    throw cause;
  }
}

export const findWorkingDirectory = (root: string, appId: string) =>
  appDirectory(root, workingPath(appId));

export async function copyWorkingDirectory(source: string, target: string, restoring = false) {
  let size = 0;
  async function copy(relative: string): Promise<void> {
    const from = relative ? NodePath.join(source, relative) : source;
    const to = relative ? NodePath.join(target, relative) : target;
    await NodeFSP.mkdir(to, { mode: 0o700 });
    for (const entry of await NodeFSP.readdir(from, { withFileTypes: true })) {
      const name = relative ? `${relative}/${entry.name}` : entry.name;
      if ((entry.name === ".DS_Store" || (restoring && name === versionFilename)) && entry.isFile())
        continue;
      if (name === versionFilename || !isAssetPath(name)) {
        throw appError(`The App contains an invalid path ${JSON.stringify(name.slice(0, 512))}.`);
      }
      if (entry.isDirectory()) {
        await copy(name);
        continue;
      }
      if (!entry.isFile()) throw appError("App files must be regular files or directories.");
      const input = NodePath.join(source, name);
      const output = NodePath.join(target, name);
      const stat = await NodeFSP.lstat(input);
      if (!stat.isFile()) throw appError("App files must be regular files.");
      if (size + stat.size > maxSize) throw appError("The App exceeds 50 MB.", "too_large");
      await NodeFSP.copyFile(input, output, NodeFSP.constants.COPYFILE_EXCL);
      const outputStat = await NodeFSP.lstat(output);
      size += outputStat.size;
      if (size > maxSize) throw appError("The App exceeds 50 MB.", "too_large");
    }
  }
  await copy("");
}

export async function workingFingerprint(root: string) {
  const hash = NodeCrypto.createHash("sha256");
  const paths = await NodeFSP.readdir(root, { recursive: true, withFileTypes: true });
  const files = paths
    .map((entry) => NodePath.relative(root, NodePath.join(entry.parentPath, entry.name)))
    .sort();
  for (const file of files) {
    const filename = NodePath.join(root, file);
    hash.update(JSON.stringify(file)).update("\0");
    if ((await NodeFSP.lstat(filename)).isFile()) {
      const content = await NodeFSP.readFile(filename);
      hash.update(String(content.byteLength)).update("\0").update(content);
    }
  }
  return hash.digest("hex");
}

export async function publishVersion(
  root: string,
  appId: string,
  publishedAt: string,
  checked?: { readonly fingerprint: string; readonly sourceThreadId: ThreadId },
) {
  const source = await appDirectory(root, workingPath(appId));
  if (source === undefined) throw appError("The App working folder does not exist.");
  await checkManifest(source, appId);
  const versions = (await appDirectory(root, versionPath(appId), true))!;
  return withVersionLease(versions, (checkLease) =>
    writeVersion(source, versions, appId, publishedAt, checked, checkLease),
  );
}

async function withVersionLease<A>(versions: string, use: (checkLease: () => void) => Promise<A>) {
  let leaseExpired = false;
  const release = await lock(versions, {
    realpath: false,
    stale: 60_000,
    update: 10_000,
    retries: { retries: 300, minTimeout: 50, maxTimeout: 250 },
    onCompromised: () => {
      leaseExpired = true;
    },
  });
  try {
    return await use(() => {
      if (leaseExpired) throw appError("The App publication lock expired.", "host_unavailable");
    });
  } finally {
    await release().catch(() => {});
  }
}

async function writeVersion(
  source: string,
  versions: string,
  appId: string,
  publishedAt: string,
  checked: { readonly fingerprint: string; readonly sourceThreadId: ThreadId } | undefined,
  checkLease: () => void,
) {
  const previous = await readPointer(versions);
  for (const entry of await NodeFSP.readdir(versions, { withFileTypes: true })) {
    const stage = entry.isDirectory() && stagePattern.test(entry.name);
    if (stage || (entry.isFile() && pointerPattern.test(entry.name))) {
      checkLease();
      await NodeFSP.rm(NodePath.join(versions, entry.name), { recursive: stage, force: true });
    }
  }
  const labels = await listLabels(versions);
  const retained = previous === undefined ? [] : await publishedLabels(versions, previous, labels);
  const previousSnapshotId =
    previous !== undefined && retained.includes(previous)
      ? await identityOfSnapshot(NodePath.join(versions, previous), previous)
      : null;
  const version = versionNumber(labels[0] ?? "0") + 1;
  if (version > 9999) throw appError("The App version numbers are exhausted.");
  const label = `${versionLabel(version)}-${NodeCrypto.randomUUID()}`;
  const snapshot = NodePath.join(versions, label);
  const staging = NodePath.join(versions, `.${label}.tmp`);
  let switched = false;
  let copied = false;
  try {
    await copyWorkingDirectory(source, staging);
    await checkManifest(staging, appId);
    if (checked && (await workingFingerprint(staging)) !== checked.fingerprint) {
      throw appError(
        "The working folder changed after the last successful check. Check the App again.",
      );
    }
    await NodeFSP.writeFile(
      NodePath.join(staging, versionFilename),
      JSON.stringify({
        version,
        publishedAt,
        sourceThreadId: checked?.sourceThreadId ?? null,
      }),
      { flag: "wx", mode: 0o600 },
    );
    checkLease();
    await NodeFSP.rename(staging, snapshot);
    copied = true;
    checkLease();
    await writePointer(versions, "current", label);
    switched = true;
    if (checked)
      await NodeFSP.rm(NodePath.join(versions, "unpinned"), { force: true }).catch(() => {});
  } finally {
    if (!switched) {
      await NodeFSP.rm(staging, { recursive: true, force: true });
      if (copied) await NodeFSP.rm(snapshot, { recursive: true, force: true });
    }
  }
  // The previous active snapshot can be older than the other rollback candidates.
  const keep =
    previousSnapshotId === null
      ? retained.slice(0, 4)
      : [previous, ...retained.filter((item) => item !== previous).slice(0, 3)];
  const expired = labels.filter((item) => !keep.includes(item));
  await Promise.allSettled(
    expired.map(async (item) => {
      checkLease();
      await NodeFSP.rm(NodePath.join(versions, item), { recursive: true, force: true });
    }),
  );
  return { version, previousSnapshotId };
}

export async function restoreVersion(root: string, appId: string, snapshotId: string) {
  const versions = await appVersionDirectory(root, appId);
  if (!versions) throw appError("This App has no published versions.");
  return withVersionLease(versions, async (checkLease) => {
    const previous = await readPointer(versions);
    if (!previous) throw appError("This App has no published versions.");
    const labels = await publishedLabels(versions, previous);
    let label: string | undefined;
    for (const candidate of labels) {
      if (
        (await identityOfSnapshot(NodePath.join(versions, candidate), candidate)) === snapshotId
      ) {
        label = candidate;
        break;
      }
    }
    if (!label) throw appError("This App version is no longer available.");
    const snapshot = NodePath.join(versions, label);
    await readVersion(snapshot, label, previous);
    const parent = (await appDirectory(root, [".bottega", "apps"], true))!;
    const work = NodePath.join(parent, appId);
    const existing = await findWorkingDirectory(root, appId);
    const transaction = await NodeFSP.mkdtemp(NodePath.join(versions, ".restore-"));
    const replacement = NodePath.join(transaction, "replacement");
    const backup = NodePath.join(transaction, "previous");
    let backupMoved = false;
    let pointerChanged = false;
    let preserveBackup = false;
    try {
      await copyWorkingDirectory(snapshot, replacement, true);
      await checkManifest(replacement, appId);
      checkLease();
      // Keep newer publications visible when the active pointer moves backwards.
      await writePointer(versions, "latest", labels[0]!);
      await writePointer(versions, "current", label);
      pointerChanged = true;
      if (existing) {
        await NodeFSP.rename(existing, backup);
        backupMoved = true;
      }
      await NodeFSP.rename(replacement, work);
    } catch (cause) {
      try {
        if (backupMoved) await NodeFSP.rename(backup, work);
        if (pointerChanged) await writePointer(versions, "current", previous);
      } catch {
        preserveBackup = true;
      }
      throw cause;
    } finally {
      if (!preserveBackup) await NodeFSP.rm(transaction, { recursive: true, force: true });
    }
    return {};
  });
}

export async function setPinned(root: string, appId: string, pinned: boolean) {
  if (!(await readCurrent(root, appId))) throw appError("The App has not been published.");
  const directory = (await appVersionDirectory(root, appId))!;
  const filename = NodePath.join(directory, "unpinned");
  if (pinned) {
    await NodeFSP.rm(filename, { force: true });
  } else if ((await statIfPresent(filename)) === undefined) {
    await NodeFSP.writeFile(filename, "", { flag: "wx", mode: 0o600 });
  }
  return {};
}

export async function removeApp(root: string, appId: string) {
  for (const parts of [workingPath(appId), versionPath(appId)]) {
    const directory = await appDirectory(root, parts);
    if (directory !== undefined) await NodeFSP.rm(directory, { recursive: true, force: true });
  }
  return {};
}
