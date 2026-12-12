/**
 * [INPUT]: A saved design board with an uploaded cover but no thumbnail in the isolated Space library.
 * [OUTPUT]: A browser check of the board's colors on its card before anyone opens it.
 * [POS]: Exercises the gallery, signed thumbnail route and managed editor together.
 * [PROTOCOL]: Update this header when making changes.
 */
import { expect } from "e2e";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

import { T3_HOME } from "../e2e.config.ts";
import { rpcClient, runPromise, test, WEB } from "./t3.ts";

const encodeCanvas = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

test(
  "Space previews a saved design without opening it",
  WEB,
  async ({ t3, app, screen, browser }) => {
    await t3.project("Studio");
    const title = "Field journal";
    const id = await runPromise(
      Effect.gen(function* () {
        const client = yield* rpcClient(T3_HOME, app.baseUrl ?? "");
        const design = yield* client["openArtifacts.create"]({ type: "design", title });
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const project = path.join(design.root, "project");
        const upload = "0123456789abcdef0123456789abcdef";
        const blobs = path.join(design.root, "_blobs");
        yield* fs.makeDirectory(blobs, { recursive: true });
        yield* fs.writeFileString(
          path.join(blobs, `${upload}.svg`),
          '<svg xmlns="http://www.w3.org/2000/svg" width="960" height="480"><rect width="960" height="480" fill="#075947"/></svg>',
        );
        const file = "cover.dc.html";
        yield* fs.writeFileString(
          path.join(project, file),
          `<!doctype html><style>body { margin: 0 }</style><body>
        <x-dc><div style="width:960px;height:480px;box-sizing:border-box;background:url(/_blob/${upload});color:#fff8d7;font:bold 76px Georgia;padding:90px">
          <div style="font:18px system-ui;letter-spacing:5px;margin-bottom:24px">BOTANICAL STUDIES</div>
          Field journal
        </div></x-dc>
        <script type="text/x-dc" data-dc-script>class Component extends DCLogic {}</script>`,
        );
        yield* fs.writeFileString(
          path.join(project, "canvas.json"),
          yield* encodeCanvas({
            v: 3,
            createdOnFiles: { v: 1, at: design.createdAt },
            title,
            launch: { view: "canvas", page: "main" },
            pages: [{ id: "main", name: "Main" }],
            boards: { [file]: { x: 0, y: 0, w: 960, h: 480, title: "Cover", page: "main" } },
            order: [file],
            notes: {},
            designSystems: [],
          }),
        );
        return design.id;
      }).pipe(Effect.scoped),
    );

    await t3.open("/apps/space");
    await screen.getByText(title).first().waitFor();
    const image = browser.locator('img[src*="/api/open-artifacts/thumbnail/"]');
    try {
      await expect(image).toBeVisible({ timeout: 15_000 });
      const color = await browser.evaluate(async () => {
        const preview = document.querySelector<HTMLImageElement>(
          'img[src*="/api/open-artifacts/thumbnail/"]',
        )!;
        await preview.decode();
        const canvas = document.createElement("canvas");
        const context = canvas.getContext("2d")!;
        context.drawImage(preview, 0, 0, 1, 1);
        return Array.from(context.getImageData(0, 0, 1, 1).data);
      });
      expect(color[1]).toBeGreaterThan(color[0]! + 40);
    } finally {
      await app.screenshot("space-design");
    }
    const openedAt = await runPromise(
      Effect.gen(function* () {
        const client = yield* rpcClient(T3_HOME, app.baseUrl ?? "");
        const list = yield* client["openArtifacts.list"]({});
        return list.artifacts.find((item) => item.id === id)?.openedAt;
      }).pipe(Effect.scoped),
    );
    expect(openedAt).toBeNull();
  },
);
