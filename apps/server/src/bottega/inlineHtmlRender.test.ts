/**
 * [INPUT]: Temporary attachment storage, ServerConfig, AssetSigner, and RpcAuthorization rules.
 * [OUTPUT]: Unit tests covering inline HTML WS reads, size-cap fallback signing, rejection paths, and scope checks.
 * [POS]: Verifies the server boundary for single-RTT remote HTML render delivery.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { AuthOrchestrationReadScope } from "@t3tools/contracts/auth";
import { INLINE_HTML_RENDER_RPC_MAX_BYTES } from "@t3tools/contracts/bottega";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";

import * as AssetSigner from "../assets/AssetSigner.ts";
import { ASSET_ROUTE_PREFIX } from "../assets/AssetAccess.ts";
import * as NativeAppIconResolver from "../assets/NativeAppIconResolver.ts";
import * as WorkspacePreviewRevisions from "../assets/WorkspacePreviewRevisions.ts";
import { requiredScopeForRpcMethod } from "../auth/RpcAuthorization.ts";
import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import { createAttachmentId } from "../attachmentStore.ts";
import * as ServerConfig from "../config.ts";
import * as Orchestrator from "../orchestration-v2/Orchestrator.ts";
import * as ProjectFaviconResolver from "../project/ProjectFaviconResolver.ts";
import * as T3ProjectFileLoader from "../project/T3ProjectFileLoader.ts";
import * as BuiltInDrivers from "../sourceControl/builtInDrivers.ts";
import * as WorkspacePaths from "../workspace/WorkspacePaths.ts";
import { readInlineHtmlAttachment } from "./inlineHtmlRender.ts";

const layerConfig = ServerConfig.ServerConfig.layerTest(process.cwd(), {
  prefix: "bottega-inline-html-test-",
});

const stubOrchestrator = Layer.succeed(
  Orchestrator.OrchestratorV2,
  {} as Orchestrator.OrchestratorV2["Service"],
);

const layerTest = Layer.mergeAll(
  layerConfig,
  stubOrchestrator,
  Layer.succeed(BuiltInDrivers.SourceControlDrivers, BuiltInDrivers.fromInstances([])),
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

describe("readInlineHtmlAttachment", () => {
  it.effect("returns UTF-8 HTML inline for attachments at or below the RPC byte cap", () =>
    Effect.gen(function* () {
      const config = yield* ServerConfig.ServerConfig;
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const attachmentId = createAttachmentId("thread-inline", "html")!;
      const html = "<!doctype html><html><body><h1>Hello Bottega 你好</h1></body></html>";
      yield* fs.makeDirectory(config.attachmentsDir, { recursive: true });
      yield* fs.writeFileString(path.join(config.attachmentsDir, `${attachmentId}.html`), html);

      const result = yield* readInlineHtmlAttachment({
        attachmentId,
        fileName: "preview.html",
      });

      expect(result).toEqual({
        kind: "inline",
        html,
        sizeBytes: new TextEncoder().encode(html).byteLength,
      });
    }).pipe(Effect.provide(layerTest)),
  );

  it.effect("returns a signed fallback URL in the same call when exceeding the RPC byte cap", () =>
    Effect.gen(function* () {
      const config = yield* ServerConfig.ServerConfig;
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const attachmentId = createAttachmentId("thread-large", "html")!;
      const oversized = `<!doctype html><html><body>${"x".repeat(INLINE_HTML_RENDER_RPC_MAX_BYTES)}</body></html>`;
      const expectedBytes = new TextEncoder().encode(oversized).byteLength;
      yield* fs.makeDirectory(config.attachmentsDir, { recursive: true });
      yield* fs.writeFileString(
        path.join(config.attachmentsDir, `${attachmentId}.html`),
        oversized,
      );

      const result = yield* readInlineHtmlAttachment({
        attachmentId,
        fileName: "large-chart.html",
      });

      expect(result.kind).toBe("too_large");
      if (result.kind !== "too_large") return;
      expect(result.sizeBytes).toBe(expectedBytes);
      expect(result.relativeUrl.startsWith(`${ASSET_ROUTE_PREFIX}/`)).toBe(true);
      expect(result.expiresAt).toBeGreaterThan(0);
    }).pipe(Effect.provide(layerTest)),
  );

  it.effect(
    "returns external_resources with a signed URL when the HTML references external scripts or stylesheets",
    () =>
      Effect.gen(function* () {
        const config = yield* ServerConfig.ServerConfig;
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const attachmentId = createAttachmentId("thread-cdn", "html")!;
        const html = `<!doctype html><html><head><script src="https://cdn.example.com/chart.js"></script></head><body><canvas></canvas></body></html>`;
        yield* fs.makeDirectory(config.attachmentsDir, { recursive: true });
        yield* fs.writeFileString(path.join(config.attachmentsDir, `${attachmentId}.html`), html);

        const result = yield* readInlineHtmlAttachment({
          attachmentId,
          fileName: "cdn-chart.html",
        });

        expect(result.kind).toBe("external_resources");
        if (result.kind !== "external_resources") return;
        expect(result.sizeBytes).toBe(new TextEncoder().encode(html).byteLength);
        expect(result.relativeUrl.startsWith(`${ASSET_ROUTE_PREFIX}/`)).toBe(true);
        expect(result.expiresAt).toBeGreaterThan(0);
      }).pipe(Effect.provide(layerTest)),
  );

  it.effect("rejects non-HTML attachments, invalid IDs, and missing files", () =>
    Effect.gen(function* () {
      const config = yield* ServerConfig.ServerConfig;
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const pngAttachmentId = createAttachmentId("thread-image", "png")!;
      yield* fs.makeDirectory(config.attachmentsDir, { recursive: true });
      yield* fs.writeFileString(
        path.join(config.attachmentsDir, `${pngAttachmentId}.png`),
        "not-html",
      );

      const nonHtmlError = yield* readInlineHtmlAttachment({
        attachmentId: pngAttachmentId,
      }).pipe(Effect.flip);
      expect(nonHtmlError._tag).toBe("AssetAttachmentNotFoundError");

      const traversalError = yield* readInlineHtmlAttachment({
        attachmentId: "../secret.html",
      }).pipe(Effect.flip);
      expect(traversalError._tag).toBe("AssetAttachmentNotFoundError");

      const missingError = yield* readInlineHtmlAttachment({
        attachmentId: createAttachmentId("thread-missing", "html")!,
      }).pipe(Effect.flip);
      expect(missingError._tag).toBe("AssetAttachmentNotFoundError");
    }).pipe(Effect.provide(layerTest)),
  );

  it("requires orchestration read scope in RPC authorization", () => {
    expect(requiredScopeForRpcMethod(WS_METHODS.assetsReadInlineHtml)).toBe(
      AuthOrchestrationReadScope,
    );
  });
});
