/**
 * [INPUT]: OpenArtifactTemplates service, stubbed OpenArtifact daemon connection over loopback HTTP, and temporary open-artifact home directories.
 * [OUTPUT]: Seam tests verifying catalog fetchError propagation, HTTP 422 template_incompatible handling and reasonCode normalization in previewInstall/previewUpdate, and structured skill change parsing.
 * [POS]: Focused daemon-to-service seam tests beside `Templates.ts`.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Uses loopback NodeHttp stub and temp filesystem fixtures to test daemon HTTP seam.
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodeHttp from "node:http";
import * as NodePath from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import { DEFAULT_SERVER_SETTINGS } from "@t3tools/contracts/settings";
import * as ServerConfig from "../config.ts";
import * as ProjectStore from "../orchestration-v2/ProjectStore.ts";
import * as ThreadLaunch from "../orchestration-v2/ThreadLaunchService.ts";
import * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";
import * as DocumentText from "../provider/DocumentText.ts";
import { ServerSettingsService } from "../serverSettings.ts";
import { OpenArtifact } from "./Adapter.ts";
import { OpenArtifactTemplates, layer as OpenArtifactTemplatesLayer } from "./Templates.ts";

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildStoredZip(entries: ReadonlyArray<readonly [string, string]>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of entries) {
    const nameBytes = Buffer.from(name, "utf8");
    const dataBytes = Buffer.from(text, "utf8");
    const checksum = crc32(dataBytes);
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0x0800, 6);
    localHeader.writeUInt16LE(0, 8);
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(dataBytes.length, 18);
    localHeader.writeUInt32LE(dataBytes.length, 22);
    localHeader.writeUInt16LE(nameBytes.length, 26);
    localParts.push(localHeader, nameBytes, dataBytes);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(0, 10);
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(dataBytes.length, 20);
    centralHeader.writeUInt32LE(dataBytes.length, 24);
    centralHeader.writeUInt16LE(nameBytes.length, 28);
    centralHeader.writeUInt32LE(offset, 42);
    centralParts.push(centralHeader, nameBytes);

    offset += localHeader.length + nameBytes.length + dataBytes.length;
  }
  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const endRecord = Buffer.alloc(22);
  endRecord.writeUInt32LE(0x06054b50, 0);
  endRecord.writeUInt16LE(entries.length, 8);
  endRecord.writeUInt16LE(entries.length, 10);
  endRecord.writeUInt32LE(centralSize, 12);
  endRecord.writeUInt32LE(offset, 16);
  return Buffer.concat([...localParts, ...centralParts, endRecord]);
}

function withStubDaemon(
  handler: (
    req: NodeHttp.IncomingMessage,
    body: string,
  ) => { readonly status: number; readonly json: unknown },
) {
  return Effect.acquireRelease(
    Effect.promise(
      () =>
        new Promise<{ readonly origin: string; readonly close: () => Promise<void> }>(
          (resolve, reject) => {
            const server = NodeHttp.createServer((req, res) => {
              const chunks: Buffer[] = [];
              req.on("data", (chunk: Buffer) => chunks.push(chunk));
              req.on("end", () => {
                const body = Buffer.concat(chunks).toString("utf8");
                const out = handler(req, body);
                res.writeHead(out.status, { "Content-Type": "application/json; charset=utf-8" });
                res.end(JSON.stringify(out.json));
              });
            });
            server.on("error", reject);
            server.listen(0, "127.0.0.1", () => {
              const addr = server.address();
              if (!addr || typeof addr === "string") {
                reject(new Error("Could not bind loopback stub daemon"));
                return;
              }
              resolve({
                origin: `http://127.0.0.1:${addr.port}`,
                close: () =>
                  new Promise<void>((done) => {
                    server.close(() => done());
                  }),
              });
            });
          },
        ),
    ),
    (stub) => Effect.promise(() => stub.close()),
  );
}

function makeTestTemplatesLayer(input: {
  readonly baseDir: string;
  readonly daemonHome: string;
  readonly origin: string;
}) {
  const openArtifactStub = Layer.succeed(OpenArtifact, {
    daemonConnection: () =>
      Effect.succeed({
        origin: input.origin,
        token: "test-token",
        home: input.daemonHome,
      }),
    notifyTemplates: () => Effect.void,
    registerTemplatesBridge: () => Effect.void,
  } as unknown as OpenArtifact["Service"]);

  const deps = Layer.mergeAll(
    FetchHttpClient.layer,
    ServerConfig.ServerConfig.layerTest(input.baseDir, input.baseDir),
    openArtifactStub,
    Layer.succeed(DocumentText.DocumentText, {} as DocumentText.DocumentText["Service"]),
    Layer.succeed(
      ThreadLaunch.ThreadLaunchService,
      {} as ThreadLaunch.ThreadLaunchService["Service"],
    ),
    Layer.succeed(
      ThreadManagement.ThreadManagementService,
      {} as ThreadManagement.ThreadManagementService["Service"],
    ),
    Layer.succeed(ProjectStore.ProjectStoreV2, {
      get: () => Effect.succeedNone,
    } as unknown as ProjectStore.ProjectStoreV2["Service"]),
    Layer.succeed(ServerSettingsService, {
      getSettings: Effect.succeed(DEFAULT_SERVER_SETTINGS),
    } as unknown as ServerSettingsService["Service"]),
  ).pipe(Layer.provideMerge(NodeServices.layer));

  return OpenArtifactTemplatesLayer.pipe(Layer.provide(deps));
}

it.effect(
  "propagates daemon refresh fetchError while keeping cached entries, and normalizes 422 template_incompatible and skill diff",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "bottega-oa-templates-seam-" });
      const daemonHome = NodePath.join(baseDir, "open-artifact");
      const installedDir = NodePath.join(daemonHome, "installed-types", "podcast-digest");
      const stagingDir = NodePath.join(daemonHome, "types-staging");
      const marketplaceDir = NodePath.join(daemonHome, "marketplaces", "open-artifacts");
      yield* Effect.promise(async () => {
        await NodeFSP.mkdir(installedDir, { recursive: true });
        await NodeFSP.mkdir(stagingDir, { recursive: true });
        await NodeFSP.mkdir(marketplaceDir, { recursive: true });
        await NodeFSP.writeFile(
          NodePath.join(installedDir, "artifact-type.json"),
          JSON.stringify({
            id: "podcast-digest",
            uid: "uid-podcast",
            name: "Podcast Digest",
            version: "2.7.0",
            base: "docs",
          }),
        );
        await NodeFSP.writeFile(NodePath.join(installedDir, "SKILL.md"), "# Podcast Digest\n");
        await NodeFSP.writeFile(
          NodePath.join(daemonHome, "types.json"),
          JSON.stringify({
            types: {
              "podcast-digest": {
                id: "podcast-digest",
                uid: "uid-podcast",
                version: "2.7.0",
                digest: "digest-2-7-0",
                sha256: "b".repeat(64),
                marketplace: { name: "open-artifacts", slug: "podcast-digest" },
              },
            },
          }),
        );
        await NodeFSP.writeFile(
          NodePath.join(marketplaceDir, "read.json"),
          JSON.stringify({
            readAt: "2026-12-26T10:00:00.000Z",
            entries: [
              {
                slug: "podcast-digest",
                uid: "uid-podcast",
                name: "Podcast Digest",
                version: "2.8.0",
                digest: "digest-2-8-0",
                ref: { source: "./templates/podcast-digest" },
                base: "docs",
                network: [],
                capabilities: [],
                files: [{ path: "artifact-type.json", size: 120 }],
              },
            ],
          }),
        );
      });

      const cleanUpdateZip = buildStoredZip([
        [
          "podcast-digest/artifact-type.json",
          JSON.stringify({
            id: "podcast-digest",
            uid: "uid-podcast",
            name: "Podcast Digest",
            version: "2.8.0",
            base: "docs",
          }),
        ],
        ["podcast-digest/SKILL.md", "# Podcast Digest\n"],
      ]);
      const cleanUpdateSha = NodeCrypto.createHash("sha256").update(cleanUpdateZip).digest("hex");
      yield* Effect.promise(() =>
        NodeFSP.writeFile(NodePath.join(stagingDir, `${cleanUpdateSha}.zip`), cleanUpdateZip),
      );

      let previewMode: "422" | "403" = "422";
      let updateMode: "compatible" | "blocked" = "compatible";
      let installedHostState: "ok" | "blocked" | "disabled" | "omitted" = "ok";
      const uninstalledIds: string[] = [];

      const stub = yield* withStubDaemon((req, _body) => {
        const parsed = new URL(req.url ?? "/", "http://127.0.0.1");
        if (parsed.pathname === "/api/open-artifacts.marketplaces.entries") {
          const fetchMode = parsed.searchParams.get("fetchMode");
          if (fetchMode === "initial_if_empty") {
            return {
              status: 200,
              json: {
                cachedAt: null,
                marketplace: {
                  name: "open-artifacts",
                  readAt: "2026-12-27T05:21:15.592Z",
                  error: "GitHub 403 rate limit exceeded",
                },
                entries: [],
              },
            };
          }
          return {
            status: 200,
            json: {
              cachedAt: "2026-12-26T10:00:00.000Z",
              marketplace: {
                name: "open-artifacts",
                readAt: "2026-12-26T10:00:00.000Z",
                error: fetchMode === "refresh" ? "GitHub 503 Service Unavailable" : null,
              },
              entries: [
                {
                  slug: "podcast-digest",
                  uid: "uid-podcast",
                  name: "Podcast Digest",
                  version: "2.8.0",
                  digest: "digest-2-8-0",
                  base: ["docs"],
                },
              ],
            },
          };
        }
        if (parsed.pathname === "/api/open-artifacts.types") {
          return {
            status: 200,
            json: {
              types:
                installedHostState === "omitted"
                  ? []
                  : [
                      {
                        id: "podcast-digest",
                        uid: "uid-podcast",
                        title: "Podcast Digest",
                        description: "Digest docs",
                        scope: "installed",
                        runtime: "template",
                        version: "2.7.0",
                        dir: installedDir,
                        base: ["docs"],
                        inputs: [],
                        templates: [],
                        enabled: installedHostState === "ok",
                        ...(installedHostState === "blocked"
                          ? {
                              blocked:
                                "Bottega offers only templates without code of their own, and podcast-digest brings some.",
                            }
                          : {}),
                      },
                    ],
            },
          };
        }
        if (parsed.pathname === "/api/open-artifacts.types.uninstall") {
          const parsedBody = JSON.parse(_body) as { id?: string };
          if (parsedBody.id) uninstalledIds.push(parsedBody.id);
          return { status: 200, json: { ok: true } };
        }
        if (parsed.pathname === "/api/open-artifacts.types.preview") {
          if (previewMode === "403") {
            return {
              status: 403,
              json: {
                code: "unsupported",
                message:
                  "Bottega offers only templates without code of their own, and xhs-book-cards brings some.",
              },
            };
          }
          return {
            status: 422,
            json: {
              code: "template_incompatible",
              message: "Starter contains external font links",
              reasonCode: "template_declares_network",
              reasonMessage: "Starter declares external network origins.",
              current: {
                id: "xhs-book-cards",
                uid: "uid-xhs",
                name: "Xiaohongshu Book Cards",
                version: "1.2.0",
                digest: "digest-xhs",
                base: ["design"],
              },
            },
          };
        }
        if (parsed.pathname === "/api/open-artifacts.types.update") {
          if (updateMode === "blocked") {
            return {
              status: 422,
              json: {
                code: "template_incompatible",
                message: "Update added a script file",
                reasonCode: "package_contains_script_file",
                reasonMessage: "Package contains script file setup.mjs.",
                current: {
                  id: "podcast-digest",
                  uid: "uid-podcast",
                  name: "Podcast Digest",
                  version: "2.9.0",
                  digest: "digest-2-9-0",
                  base: ["docs"],
                },
              },
            };
          }
          return {
            status: 200,
            json: {
              id: "podcast-digest",
              uid: "uid-podcast",
              name: "Podcast Digest",
              version: "2.8.0",
              digest: "digest-2-8-0",
              sha256: cleanUpdateSha,
              changes: {
                capabilities: { added: [], removed: [] },
                network: { added: [], removed: [] },
                skill: { changed: false, lines: null },
              },
              warnings: [],
            },
          };
        }
        return { status: 404, json: { code: "not_found", message: parsed.pathname } };
      });

      const serviceLayer = makeTestTemplatesLayer({ baseDir, daemonHome, origin: stub.origin });
      yield* Effect.gen(function* () {
        const templates = yield* OpenArtifactTemplates;

        // 1. Offline refresh preserves cached entries AND exposes fetchError; cache_only suppresses stale fetchError.
        const cacheOnly = yield* templates.catalog({ fetchMode: "cache_only" });
        expect(cacheOnly.entries).toHaveLength(1);
        expect(cacheOnly.fetchError).toBeNull();

        const failedRefresh = yield* templates.catalog({ fetchMode: "refresh" });
        expect(failedRefresh.entries).toHaveLength(1);
        expect(failedRefresh.cachedAt).toBe("2026-12-26T10:00:00.000Z");
        expect(failedRefresh.fetchError).toBe("GitHub 503 Service Unavailable");

        // 1b. Empty-cache initial fetch failure keeps cachedAt null even when marketplace.readAt is populated.
        yield* Effect.promise(() =>
          NodeFSP.rm(NodePath.join(marketplaceDir, "read.json"), { force: true }),
        );
        const failedInitial = yield* templates.catalog({ fetchMode: "initial_if_empty" });
        expect(failedInitial.entries).toHaveLength(0);
        expect(failedInitial.cachedAt).toBeNull();
        expect(failedInitial.fetchError).toBe("GitHub 403 rate limit exceeded");

        // 2. Daemon 422 template_incompatible returns structured allowed:false with normalized reasonCode.
        const blockedInstall = yield* templates.previewInstall({
          entryKey: "xhs-book-cards@open-artifacts",
        });
        expect(blockedInstall.allowed).toBe(false);
        expect(blockedInstall.reasonCode).toBe("declares_network");
        expect(blockedInstall.id).toBe("xhs-book-cards");
        expect(blockedInstall.base).toBe("design");

        // 2b. Daemon 403 unsupported (host.json packageRefusal) also maps cleanly to structured allowed:false.
        previewMode = "403";
        const hostRefusedInstall = yield* templates.previewInstall({
          entryKey: "xhs-book-cards@open-artifacts",
        });
        expect(hostRefusedInstall.allowed).toBe(false);
        expect(hostRefusedInstall.reasonCode).toBe("starter_contains_script_or_external_resource");
        expect(hostRefusedInstall.reasonMessage).toContain("without code of their own");

        // 3. Compatible update parses daemon { skill: { changed: false, lines: null } } accurately.
        const cleanUpdate = yield* templates.previewUpdate({ id: "podcast-digest" });
        expect(cleanUpdate.allowed).toBe(true);
        expect(cleanUpdate.changes?.skillChanged).toBe(false);
        expect(cleanUpdate.changes?.summary).toEqual([]);

        // 4. Incompatible update (daemon 422) returns structured allowed:false for Update Blocked UI.
        updateMode = "blocked";
        const blockedUpdate = yield* templates.previewUpdate({ id: "podcast-digest" });
        expect(blockedUpdate.allowed).toBe(false);
        expect(blockedUpdate.reasonCode).toBe("package_contains_script_file");
        expect(blockedUpdate.fromVersion).toBe("2.7.0");
        expect(blockedUpdate.toVersion).toBe("2.9.0");

        // 5. Host-blocked or disabled installed templates are excluded from usable installed()
        //    and getInstalledById(), stay marked installed+incompatible in catalog(), and can still uninstall.
        yield* Effect.promise(() =>
          NodeFSP.writeFile(
            NodePath.join(marketplaceDir, "read.json"),
            JSON.stringify({
              readAt: "2026-12-26T10:00:00.000Z",
              entries: [
                {
                  slug: "podcast-digest",
                  uid: "uid-podcast",
                  name: "Podcast Digest",
                  version: "2.8.0",
                  digest: "digest-2-8-0",
                  ref: { source: "./templates/podcast-digest" },
                  base: "docs",
                  network: [],
                  capabilities: [],
                  files: [{ path: "artifact-type.json", size: 120 }],
                },
              ],
            }),
          ),
        );
        installedHostState = "blocked";
        expect((yield* templates.installed()).templates).toEqual([]);
        expect(yield* templates.getInstalledById("podcast-digest")).toBeNull();
        const blockedCatalog = yield* templates.catalog({ fetchMode: "cache_only" });
        expect(blockedCatalog.entries[0]).toMatchObject({
          slug: "podcast-digest",
          installed: true,
          updateAvailable: false,
          compatibility: { status: "incompatible" },
        });

        installedHostState = "disabled";
        expect((yield* templates.installed()).templates).toEqual([]);
        expect(yield* templates.getInstalledById("podcast-digest")).toBeNull();

        // Also covers installed folders omitted entirely by daemon GET /types (e.g. non-runnable or policy-rejected).
        installedHostState = "omitted";
        expect((yield* templates.installed()).templates).toEqual([]);
        expect(yield* templates.getInstalledById("podcast-digest")).toBeNull();
        const omittedCatalog = yield* templates.catalog({ fetchMode: "cache_only" });
        expect(omittedCatalog.entries[0]).toMatchObject({
          slug: "podcast-digest",
          installed: true,
          updateAvailable: false,
          compatibility: { status: "incompatible" },
        });

        const uninstalled = yield* templates.uninstall({ id: "podcast-digest" });
        expect(uninstalled.uninstalledId).toBe("podcast-digest");
        expect(uninstalledIds).toEqual(["podcast-digest"]);
      }).pipe(Effect.provide(serviceLayer));
    }).pipe(Effect.provide(NodeServices.layer)),
);
