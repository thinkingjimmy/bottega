/**
 * [INPUT]: Signed asset URL issuance (issueAssetUrl), layerAssetRoute, and filePreviewHtmlResponse.
 * [OUTPUT]: Server route tests verifying draft absolute-path, outside-workspace media-file, and inline attachment HTML preview injection while keeping raw source fetches, exact-file grants, and downloads untouched.
 * [POS]: Integration coverage beside apps/server/src/bottega/filePreviewHtmlResponse.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeHttpPlatform from "@effect/platform-node/NodeHttpPlatform";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { ThreadId } from "@t3tools/contracts/baseSchemas";
import { FILE_PREVIEW_FRAME_PARAM } from "@t3tools/shared/bottega/filePreviewLinks";
import { FILE_PREVIEW_SCROLL_SCRIPT } from "@t3tools/shared/htmlRender";
import { it, expect } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as TestClock from "effect/testing/TestClock";
import * as HttpRouter from "effect/http/HttpRouter";

import { issueAssetUrl } from "../assets/AssetAccess.ts";
import * as AssetSigner from "../assets/AssetSigner.ts";
import * as NativeAppIconResolver from "../assets/NativeAppIconResolver.ts";
import * as WorkspacePreviewRevisions from "../assets/WorkspacePreviewRevisions.ts";
import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as ServerConfig from "../config.ts";
import { layerAssetRoute } from "../http.ts";
import * as Orchestrator from "../orchestration-v2/Orchestrator.ts";
import * as ProviderAdapterRegistry from "../orchestration-v2/ProviderAdapterRegistry.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ProjectFaviconResolver from "../project/ProjectFaviconResolver.ts";
import * as RepositoryIdentityResolver from "../project/RepositoryIdentityResolver.ts";
import * as T3ProjectFileLoader from "../project/T3ProjectFileLoader.ts";
import * as BuiltInDrivers from "../sourceControl/builtInDrivers.ts";
import * as WorkspacePaths from "../workspace/WorkspacePaths.ts";
import * as ProviderReplayHarness from "../../testkit/ProviderReplayHarness.ts";

const layerConfig = ServerConfig.ServerConfig.layerTest(process.cwd(), {
  prefix: "t3-file-preview-html-test-",
});

const layerOrchestrator = ProviderReplayHarness.layerWithRegistry(
  { name: "file-preview-html" },
  ProviderAdapterRegistry.layerFromAdapters([]),
  { databaseLayer: SqlitePersistence.layerMemory, runEffectWorker: false },
).pipe(Layer.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)));

const layerAssetTest = Layer.mergeAll(
  TestClock.layer(),
  NodeHttpPlatform.layer,
  Layer.succeed(BuiltInDrivers.SourceControlDrivers, BuiltInDrivers.fromInstances([])),
  RepositoryIdentityResolver.layer,
  layerConfig,
  WorkspacePaths.layer,
  ProjectFaviconResolver.layer.pipe(
    Layer.provide(WorkspacePaths.layer),
    Layer.provide(T3ProjectFileLoader.layer),
  ),
  NativeAppIconResolver.layer.pipe(Layer.provide(layerConfig)),
  AssetSigner.layer.pipe(
    Layer.provideMerge(ServerSecretStore.layer.pipe(Layer.provide(layerConfig))),
  ),
  WorkspacePreviewRevisions.layer,
).pipe(Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)));

it.layer(layerOrchestrator, { excludeTestServices: true })("filePreviewHtmlResponse", (it) => {
  it.effect(
    "injects the file-preview script for draft, outside-workspace, and inline attachment HTML while preserving raw fetches, exact grants, and downloads",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const base = yield* fs.makeTempDirectoryScoped({ prefix: "t3-asset-html-sources-" });
          const workspaceRoot = path.join(base, "repo");
          const outsideDir = path.join(base, "outside");
          yield* fs.makeDirectory(workspaceRoot, { recursive: true });
          yield* fs.makeDirectory(outsideDir, { recursive: true });

          const draftHtmlPath = path.join(workspaceRoot, "draft.html");
          const draftSiblingPath = path.join(workspaceRoot, "secret.css");
          const outsideHtmlPath = path.join(outsideDir, "brief.html");
          const draftHtml =
            '<!doctype html><html><body><a href="https://example.com/draft">Draft</a></body></html>';
          const outsideHtml =
            '<!doctype html><html><body><a href="https://example.com/outside">Outside</a></body></html>';
          const attachmentHtml =
            '<!doctype html><html><body><a href="https://example.com/att">Att</a></body></html>';
          yield* fs.writeFileString(draftHtmlPath, draftHtml);
          yield* fs.writeFileString(draftSiblingPath, "body{color:red}");
          yield* fs.writeFileString(outsideHtmlPath, outsideHtml);

          const orchestrator = yield* Orchestrator.OrchestratorV2;
          const shared = yield* Layer.build(
            Layer.mergeAll(
              layerAssetTest,
              Layer.succeed(Orchestrator.OrchestratorV2, orchestrator),
            ),
          );
          const { handler, dispose } = HttpRouter.toWebHandler(
            layerAssetRoute.pipe(Layer.provideMerge(Layer.succeedContext(shared))),
            { disableLogger: true },
          );
          yield* Effect.addFinalizer(() => Effect.promise(dispose));

          const draftIssued = yield* issueAssetUrl({
            resource: {
              _tag: "draft-workspace-file",
              cwd: workspaceRoot,
              path: draftHtmlPath,
            },
            workspaceRoot,
          }).pipe(Effect.provide(shared));
          // Raw fetch (HTML source view / draft Save) stays untouched; FileDocument preview query injects the bridge.
          const rawDraftResponse = yield* Effect.promise(() =>
            handler(new Request(`http://localhost${draftIssued.relativeUrl}`)),
          );
          expect(rawDraftResponse.status).toBe(200);
          expect(yield* Effect.promise(() => rawDraftResponse.text())).toBe(draftHtml);

          const draftPreviewResponse = yield* Effect.promise(() =>
            handler(
              new Request(
                `http://localhost${draftIssued.relativeUrl}?${FILE_PREVIEW_FRAME_PARAM}=1`,
              ),
            ),
          );
          expect(draftPreviewResponse.status).toBe(200);
          expect(draftPreviewResponse.headers.get("cache-control")).toBe("private, no-cache");
          expect(yield* Effect.promise(() => draftPreviewResponse.text())).toBe(
            draftHtml + FILE_PREVIEW_SCROLL_SCRIPT,
          );

          // Exact-file draft grant still denies sibling workspace files.
          const siblingUrl = new URL("secret.css", `http://localhost${draftIssued.relativeUrl}`);
          const siblingResponse = yield* Effect.promise(() => handler(new Request(siblingUrl)));
          expect(siblingResponse.status).toBe(404);

          const draftDownloadIssued = yield* issueAssetUrl({
            resource: {
              _tag: "draft-workspace-file",
              cwd: workspaceRoot,
              path: draftHtmlPath,
              disposition: "attachment",
            },
            workspaceRoot,
          }).pipe(Effect.provide(shared));
          const draftDownloadResponse = yield* Effect.promise(() =>
            handler(
              new Request(
                `http://localhost${draftDownloadIssued.relativeUrl}?${FILE_PREVIEW_FRAME_PARAM}=1`,
              ),
            ),
          );
          expect(draftDownloadResponse.status).toBe(200);
          expect(yield* Effect.promise(() => draftDownloadResponse.text())).toBe(draftHtml);

          const outsideIssued = yield* issueAssetUrl({
            resource: {
              _tag: "media-file",
              threadId: ThreadId.make("thread-1"),
              path: outsideHtmlPath,
            },
            workspaceRoot,
          }).pipe(Effect.provide(shared));
          const rawOutsideResponse = yield* Effect.promise(() =>
            handler(new Request(`http://localhost${outsideIssued.relativeUrl}`)),
          );
          expect(rawOutsideResponse.status).toBe(200);
          expect(yield* Effect.promise(() => rawOutsideResponse.text())).toBe(outsideHtml);

          const outsidePreviewResponse = yield* Effect.promise(() =>
            handler(
              new Request(
                `http://localhost${outsideIssued.relativeUrl}?${FILE_PREVIEW_FRAME_PARAM}=1`,
              ),
            ),
          );
          expect(outsidePreviewResponse.status).toBe(200);
          expect(yield* Effect.promise(() => outsidePreviewResponse.text())).toBe(
            outsideHtml + FILE_PREVIEW_SCROLL_SCRIPT,
          );

          const attachmentId = "thread-1-00000000-0000-4000-8000-000000000099-html";
          const attachmentIssued = yield* Effect.gen(function* () {
            const config = yield* ServerConfig.ServerConfig;
            yield* fs.makeDirectory(config.attachmentsDir, { recursive: true });
            yield* fs.writeFileString(
              path.join(config.attachmentsDir, `${attachmentId}.html`),
              attachmentHtml,
            );
            return yield* issueAssetUrl({
              resource: {
                _tag: "attachment",
                attachmentId,
                fileName: "brief.html",
                mimeType: "text/html",
                disposition: "inline",
              },
            });
          }).pipe(Effect.provide(shared));

          // Raw attachment fetch (e.g. HTML source view) returns untouched bytes; frame-preview query appends the bridge.
          const rawAttachmentResponse = yield* Effect.promise(() =>
            handler(new Request(`http://localhost${attachmentIssued.relativeUrl}`)),
          );
          expect(rawAttachmentResponse.status).toBe(200);
          expect(yield* Effect.promise(() => rawAttachmentResponse.text())).toBe(attachmentHtml);

          const previewAttachmentResponse = yield* Effect.promise(() =>
            handler(
              new Request(
                `http://localhost${attachmentIssued.relativeUrl}?${FILE_PREVIEW_FRAME_PARAM}=1`,
              ),
            ),
          );
          expect(previewAttachmentResponse.status).toBe(200);
          expect(yield* Effect.promise(() => previewAttachmentResponse.text())).toBe(
            attachmentHtml + FILE_PREVIEW_SCROLL_SCRIPT,
          );
        }),
      ).pipe(Effect.provide(NodeServices.layer)),
  );
});
