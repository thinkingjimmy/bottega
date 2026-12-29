/**
 * [INPUT]: publishVersion, restoreVersion and validateAppAiInput against temporary working folders.
 * [OUTPUT]: Checks publishing, version retention, staging cleanup, path validation, schema checks, fingerprint gating, and concurrent publication.
 * [POS]: The unit test for AppVersions.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- The versions store is a real directory tree.
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { ThreadId } from "@t3tools/contracts/baseSchemas";
import { expect, it } from "vite-plus/test";
import {
  copyWorkingDirectory,
  createWorkingDirectory,
  listVersions,
  publishVersion,
  readCurrent,
  removeApp,
  restoreVersion,
  validateAppAiInput,
  workingFingerprint,
} from "./AppVersions.ts";

const manifest = {
  version: 1,
  id: "hello-app",
  name: "Hello Ledger",
  description: "Keep a shared list of entries.",
  icon: "notebook-pen",
  entry: "index.html",
  tables: ["entries"],
  sdk: "1",
};

async function makeWorkspace(files: AsyncDisposableStack) {
  const root = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "bottega-versions-"));
  files.defer(() => NodeFSP.rm(root, { recursive: true, force: true }));
  const working = NodePath.join(root, ".bottega", "apps", manifest.id);
  await NodeFSP.mkdir(working, { recursive: true });
  await NodeFSP.writeFile(NodePath.join(working, "app.json"), JSON.stringify(manifest));
  await NodeFSP.writeFile(NodePath.join(working, "index.html"), "<h1>Ledger</h1>");
  return { root, working };
}

const versionsDir = (root: string) => NodePath.join(root, ".bottega", "app-versions", manifest.id);

async function currentSnapshot(root: string) {
  return (await NodeFSP.readFile(NodePath.join(versionsDir(root), "current"), "utf8")).trim();
}

async function snapshotLabels(root: string) {
  return (await NodeFSP.readdir(versionsDir(root), { withFileTypes: true }))
    .filter((entry) => entry.isDirectory() && entry.name.match(/^[0-9]{4}(?:-.+)?$/))
    .map((entry) => entry.name);
}

const publishedAt = "2026-01-01T00:00:00.000Z";

it("publishes the working folder into a switched snapshot that serves its files", async () => {
  await using files = new AsyncDisposableStack();
  const { root } = await makeWorkspace(files);

  const { version } = await publishVersion(root, manifest.id, publishedAt);
  expect(version).toBe(1);

  const label = await currentSnapshot(root);
  const snapshot = NodePath.join(versionsDir(root), label);
  expect(await NodeFSP.readFile(NodePath.join(snapshot, "index.html"), "utf8")).toBe(
    "<h1>Ledger</h1>",
  );
  const record = JSON.parse(
    await NodeFSP.readFile(NodePath.join(snapshot, "version.json"), "utf8"),
  );
  expect(record).toEqual({ version: 1, publishedAt, sourceThreadId: null });
});

it("limits published file Apps to supported clients without widening an explicit list", async () => {
  await using files = new AsyncDisposableStack();
  const { root, working } = await makeWorkspace(files);
  const publish = async (supportedClients: string[], projectFiles?: { read: string[] }) => {
    await NodeFSP.writeFile(
      NodePath.join(working, "app.json"),
      JSON.stringify({ ...manifest, supportedClients, projectFiles }),
    );
    await publishVersion(root, manifest.id, publishedAt);
    return (await readCurrent(root, manifest.id))?.manifest.supportedClients;
  };
  expect(await publish(["mobile"])).toEqual(["mobile"]);
  expect(await publish(["web", "mobile"], { read: ["."] })).toEqual(["web"]);
  await expect(publish(["mobile"], { read: ["."] })).rejects.toMatchObject({
    code: "unsupported_client",
  });
});

it("keeps five snapshots and drops the oldest when the sixth is published", async () => {
  await using files = new AsyncDisposableStack();
  const { root, working } = await makeWorkspace(files);

  for (let round = 1; round <= 6; round++) {
    await NodeFSP.writeFile(NodePath.join(working, "index.html"), `<h1>round ${round}</h1>`);
    await publishVersion(root, manifest.id, publishedAt);
  }

  const labels = await snapshotLabels(root);
  expect(labels).toHaveLength(5);
  const label = await currentSnapshot(root);
  expect(
    await NodeFSP.readFile(NodePath.join(versionsDir(root), label, "index.html"), "utf8"),
  ).toBe("<h1>round 6</h1>");
  for (const kept of labels) {
    const record = JSON.parse(
      await NodeFSP.readFile(NodePath.join(versionsDir(root), kept, "version.json"), "utf8"),
    );
    expect(record.version).toBeGreaterThanOrEqual(2);
  }
});

it("removes abandoned staging directories and stray pointers before publishing", async () => {
  await using files = new AsyncDisposableStack();
  const { root } = await makeWorkspace(files);

  await publishVersion(root, manifest.id, publishedAt);
  const versions = versionsDir(root);
  const uuid = NodeCrypto.randomUUID();
  await NodeFSP.mkdir(NodePath.join(versions, ".0002-00000000-0000-4000-8000-000000000000.tmp"));
  await NodeFSP.writeFile(NodePath.join(versions, `.current-${uuid}`), "{}");

  await publishVersion(root, manifest.id, publishedAt);
  const entries = await NodeFSP.readdir(versions);
  expect(entries.filter((entry) => entry.endsWith(".tmp"))).toEqual([]);
  expect(entries.filter((entry) => entry.startsWith(".current-"))).toEqual([]);
  expect(entries).toContain("current");
});

it("skips Finder metadata but rejects a path the assets schema forbids", async () => {
  await using files = new AsyncDisposableStack();
  const { root, working } = await makeWorkspace(files);

  const setIcon = (icon: string) =>
    NodeFSP.writeFile(NodePath.join(working, "app.json"), JSON.stringify({ ...manifest, icon }));
  for (const path of [
    "../outside.png",
    "/private.png",
    "https://example.com/icon.png",
    "icon.svg",
  ]) {
    await setIcon(path);
    await expect(publishVersion(root, manifest.id, publishedAt)).rejects.toThrow(/manifest/);
  }
  await setIcon("assets/icon.png");
  await NodeFSP.writeFile(NodePath.join(working, ".DS_Store"), "finder");
  await publishVersion(root, manifest.id, publishedAt);
  const label = await currentSnapshot(root);
  const entries = await NodeFSP.readdir(NodePath.join(versionsDir(root), label));
  expect(entries).not.toContain(".DS_Store");

  await NodeFSP.writeFile(NodePath.join(working, "has space?.txt"), "bad");
  await expect(publishVersion(root, manifest.id, publishedAt)).rejects.toThrow(/invalid path/);
});

it("rejects an invalid AI function schema at publication", async () => {
  await using files = new AsyncDisposableStack();
  const { root, working } = await makeWorkspace(files);

  await publishVersion(root, manifest.id, publishedAt);

  const broken = {
    ...manifest,
    ai: {
      functions: [
        {
          name: "categorize",
          description: "Categorize an entry.",
          prompt: "Categorize.",
          input: { type: "object", properties: { bad: { $ref: "#/definitions/missing" } } },
          output: { type: "object" },
        },
      ],
    },
  };
  await NodeFSP.writeFile(NodePath.join(working, "app.json"), JSON.stringify(broken));
  await expect(publishVersion(root, manifest.id, publishedAt)).rejects.toThrow(
    /invalid input JSON Schema/,
  );
});

it("serializes concurrent publications into consecutive versions", async () => {
  await using files = new AsyncDisposableStack();
  const { root } = await makeWorkspace(files);

  const [first, second] = await Promise.all([
    publishVersion(root, manifest.id, publishedAt),
    publishVersion(root, manifest.id, publishedAt),
  ]);
  expect(new Set([first.version, second.version])).toEqual(new Set([1, 2]));
  expect(await snapshotLabels(root)).toHaveLength(2);
});

it("validates AI function input against the declared schema", async () => {
  const withFunction = {
    ...manifest,
    ai: {
      functions: [
        {
          name: "categorize",
          description: "Categorize an entry.",
          prompt: "Categorize.",
          input: {
            type: "object",
            properties: { amount: { type: "number" } },
            required: ["amount"],
          },
          output: { type: "object" },
        },
      ],
    },
  } as never;

  expect(validateAppAiInput(withFunction, "categorize", { amount: 4 }).name).toBe("categorize");
  expect(() => validateAppAiInput(withFunction, "categorize", {})).toThrow(/does not match/);
  expect(() => validateAppAiInput(withFunction, "missing", { amount: 4 })).toThrow(
    /has not declared/,
  );
});

it("copies a working directory within the size budget and rejects a symlink", async () => {
  await using files = new AsyncDisposableStack();
  const root = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "bottega-copy-"));
  files.defer(() => NodeFSP.rm(root, { recursive: true, force: true }));
  const source = NodePath.join(root, "source");
  const target = NodePath.join(root, "target");
  await NodeFSP.mkdir(source);
  await NodeFSP.writeFile(NodePath.join(source, "index.html"), "ok");

  await copyWorkingDirectory(source, target);
  expect(await NodeFSP.readFile(NodePath.join(target, "index.html"), "utf8")).toBe("ok");

  await NodeFSP.symlink("index.html", NodePath.join(source, "linked.html"));
  await expect(copyWorkingDirectory(source, NodePath.join(root, "target2"))).rejects.toThrow();
});

it("keeps the published snapshot readable and the current pointer intact until a checked build can publish", async () => {
  await using temp = await NodeFSP.mkdtempDisposable(
    NodePath.join(NodeOS.tmpdir(), "app-version-"),
  );
  const root = temp.path;
  const appId = "expenses";
  const at = "2026-12-02T00:00:00Z";
  const { path: work } = await createWorkingDirectory(root, {
    id: appId,
    name: "Expenses",
    description: "Record expenses",
  });
  const entry = NodePath.join(work, "index.html");
  await NodeFSP.writeFile(entry, "<h1>First version</h1>");
  await publishVersion(root, appId, at);
  const first = (await readCurrent(root, appId))!;

  const draft = NodePath.join(work, "draft.html");
  await NodeFSP.rename(entry, draft);
  await expect(publishVersion(root, appId, at)).rejects.toThrow("manifest");
  expect((await readCurrent(root, appId))?.snapshotId).toBe(first.snapshotId);
  await NodeFSP.rename(draft, entry);

  await NodeFSP.writeFile(entry, "<h1>Checked version</h1>");
  const checked = {
    fingerprint: await workingFingerprint(work),
    sourceThreadId: ThreadId.make("publish-test"),
  };
  await NodeFSP.writeFile(entry, "<h1>Changed after check</h1>");

  await expect(publishVersion(root, appId, at, checked)).rejects.toThrow("changed after");
  expect((await readCurrent(root, appId))?.snapshotId).toBe(first.snapshotId);
  expect(await NodeFSP.readFile(NodePath.join(first.directory, "index.html"), "utf8")).toBe(
    "<h1>First version</h1>",
  );
  expect(await listVersions(root, appId)).toMatchObject([{ version: 1 }]);

  await NodeFSP.writeFile(entry, "<h1>Checked version</h1>");
  expect(await publishVersion(root, appId, at, checked)).toMatchObject({
    version: 2,
    previousSnapshotId: first.snapshotId,
  });
  await restoreVersion(root, appId, first.snapshotId);
  expect(await NodeFSP.readFile(entry, "utf8")).toBe("<h1>First version</h1>");
  expect((await readCurrent(root, appId))?.snapshotId).toBe(first.snapshotId);
});

it("discovers a published snapshot laid down with an imported project", async () => {
  await using files = new AsyncDisposableStack();
  const root = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "bottega-import-"));
  files.defer(() => NodeFSP.rm(root, { recursive: true, force: true }));
  const snapshot = NodePath.join(versionsDir(root), "0001");
  await NodeFSP.mkdir(snapshot, { recursive: true });
  await NodeFSP.writeFile(NodePath.join(snapshot, "app.json"), JSON.stringify(manifest));
  await NodeFSP.writeFile(NodePath.join(snapshot, "index.html"), "<h1>Imported</h1>");
  await NodeFSP.writeFile(
    NodePath.join(snapshot, "version.json"),
    JSON.stringify({ version: 1, publishedAt, sourceThreadId: null }),
  );
  await NodeFSP.writeFile(NodePath.join(versionsDir(root), "current"), "0001\n");

  const current = await readCurrent(root, manifest.id);
  expect(current?.version).toBe(1);
  expect(current?.manifest.name).toBe("Hello Ledger");
  expect(current?.pinned).toBe(true);
  expect(await listVersions(root, manifest.id)).toMatchObject([{ version: 1 }]);
});

it("removeApp deletes the working folder and versions but leaves other project data untouched", async () => {
  await using files = new AsyncDisposableStack();
  const { root } = await makeWorkspace(files);
  await publishVersion(root, manifest.id, publishedAt);
  const data = NodePath.join(root, ".bottega", "data");
  await NodeFSP.mkdir(data, { recursive: true });
  const database = NodePath.join(data, "entries.db");
  await NodeFSP.writeFile(database, "rows");

  await removeApp(root, manifest.id);

  await expect(NodeFSP.stat(versionsDir(root))).rejects.toThrow();
  await expect(
    NodeFSP.stat(NodePath.join(root, ".bottega", "apps", manifest.id)),
  ).rejects.toThrow();
  expect(await NodeFSP.readFile(database, "utf8")).toBe("rows");
});

it("keeps the restored snapshot inside the five retained versions when publishing continues", async () => {
  await using files = new AsyncDisposableStack();
  const { root } = await makeWorkspace(files);
  for (let index = 1; index <= 5; index++) await publishVersion(root, manifest.id, publishedAt);
  const first = (await listVersions(root, manifest.id)).find(({ version }) => version === 1)!;

  await restoreVersion(root, manifest.id, first.snapshotId);
  expect((await readCurrent(root, manifest.id))?.version).toBe(1);
  await publishVersion(root, manifest.id, publishedAt);

  expect((await listVersions(root, manifest.id)).map(({ version }) => version)).toEqual([
    6, 5, 4, 3, 1,
  ]);
  expect((await readCurrent(root, manifest.id))?.version).toBe(6);
});

it("rejects the restore of a snapshot that retention already dropped", async () => {
  await using files = new AsyncDisposableStack();
  const { root } = await makeWorkspace(files);
  await publishVersion(root, manifest.id, publishedAt);
  const first = (await listVersions(root, manifest.id))[0]!;
  for (let index = 2; index <= 6; index++) await publishVersion(root, manifest.id, publishedAt);

  await expect(restoreVersion(root, manifest.id, first.snapshotId)).rejects.toThrow(
    "no longer available",
  );
  expect((await readCurrent(root, manifest.id))?.version).toBe(6);
});

it("accepts a valid browser manifest with nodeMarkers and rejects thumbnail access, unsafe origins, selectors, or snapshot budgets", async () => {
  await using files = new AsyncDisposableStack();
  const { root, working } = await makeWorkspace(files);
  const withBrowser = {
    ...manifest,
    browser: {
      origin: "https://reader.example",
      startPath: "/feed",
      detailPaths: ["/{handle}/item/{digits}"],
      panelTitle: "History",
      observe: {
        paths: ["/feed"],
        scope: "main [data-testid=feed]",
        items: ["article[data-testid=card]", "div[role=article][data-href]"],
        exclude: ["[role=dialog]", "form"],
        allowedLinks: ["/{handle}/item/{digits}"],
        nodeMarkers: [{ tag: "promoted", attr: "id", suffix: "-promoted" }],
        maxSnapshotBytes: 32768,
      },
    },
  };
  await NodeFSP.writeFile(NodePath.join(working, "app.json"), JSON.stringify(withBrowser));
  const published = await publishVersion(root, manifest.id, publishedAt);
  expect(published.version).toBe(1);
  expect((await readCurrent(root, manifest.id))?.manifest.browser?.origin).toBe(
    "https://reader.example",
  );

  for (const invalidBrowser of [
    { ...withBrowser.browser, origin: "http://reader.example" },
    { ...withBrowser.browser, startPath: "/feed?tab=1" },
    {
      ...withBrowser.browser,
      observe: { ...withBrowser.browser.observe, scope: "main:has(input)" },
    },
    {
      ...withBrowser.browser,
      observe: { ...withBrowser.browser.observe, maxSnapshotBytes: 65536 },
    },
    {
      ...withBrowser.browser,
      observe: {
        ...withBrowser.browser.observe,
        thumbnails: {
          origin: "https://images.example",
          paths: [{ prefix: "/media", kind: "image" }],
        },
      },
    },
  ]) {
    await NodeFSP.writeFile(
      NodePath.join(working, "app.json"),
      JSON.stringify({ ...manifest, browser: invalidBrowser }),
    );
    await expect(publishVersion(root, manifest.id, publishedAt)).rejects.toThrow(
      "Check the App manifest",
    );
  }
});
