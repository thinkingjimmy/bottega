/**
 * [INPUT]: BundleVerifier, default X package bounds, and adversarial ZIP fixtures.
 * [OUTPUT]: Security tests verifying strict static checks, traversal/symlink/duplicate/zip-bomb rejection, manifest bounds, and external script/CDN rejection.
 * [POS]: Unit test suite for Stage 3 release package verification.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it } from "vite-plus/test";
import { InstalledAppError } from "@t3tools/contracts/bottega";
import { sha256Hex, verifyInstalledAppArchive } from "./BundleVerifier.ts";
import { DEFAULT_OFFICIAL_APP_ALLOWLIST, WRITE_APP_ENTRY } from "./OfficialAppAllowlist.ts";
import { buildTestZip } from "./testZipHelper.ts";

const X_ALLOWLIST_ENTRY = DEFAULT_OFFICIAL_APP_ALLOWLIST[0]!;

function makeValidManifest(overrides: Record<string, unknown> = {}) {
  return {
    version: 1,
    id: "x-reader",
    name: "X",
    description: "Browse X with searchable local reading history.",
    icon: "globe",
    entry: "index.html",
    tables: ["x_history"],
    sdk: "1",
    minClientVersion: "0.1.0",
    schemaVersion: 1,
    browser: {
      origin: "https://x.com",
      startPath: "/home",
      detailPaths: ["/{handle}/status/{digits}"],
      panelTitle: "Recently viewed",
      observe: {
        paths: ["/home"],
        scope: "main",
        items: ['article[data-testid="tweet"]', 'div[role="article"][data-href]'],
        allowedLinks: ["/{handle}/status/{digits}"],
        nodeMarkers: [{ tag: "promoted", attr: "id", suffix: "-promoted" }],
        maxSnapshotBytes: 32768,
        thumbnails: {
          origin: "https://pbs.twimg.com",
          paths: [{ prefix: "/media", kind: "image" }],
        },
      },
    },
    ...overrides,
  };
}

function makeValidZip(
  manifestOverrides: Record<string, unknown> = {},
  extraEntries: Parameters<typeof buildTestZip>[0] = [],
) {
  return buildTestZip([
    { name: "app.json", content: JSON.stringify(makeValidManifest(manifestOverrides)) },
    {
      name: "index.html",
      content:
        '<!doctype html><html><head><link rel="stylesheet" href="./styles.css"></head><body><div id="app"></div><script type="module" src="./app.js"></script></body></html>',
    },
    {
      name: "app.js",
      content:
        'export function postUrl(handle, id) { return "https://x.com/" + handle + "/status/" + id; }\n',
    },
    { name: "styles.css", content: "body { color: var(--fg); }" },
    ...extraEntries,
  ]);
}

async function expectBundleFailure(
  promise: Promise<unknown>,
  expectedCode: InstalledAppError["code"],
  pattern: RegExp,
) {
  let caught: unknown;
  try {
    await promise;
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(InstalledAppError);
  const err = caught as InstalledAppError;
  expect(err.code).toBe(expectedCode);
  expect(err.message).toMatch(pattern);
}

describe("BundleVerifier", () => {
  it("checks the actual project ZIP against its own table, client, function and script policy", async () => {
    const policy = WRITE_APP_ENTRY.project!;
    const check = (
      overrides: Record<string, unknown> = {},
      code = "export const note='eval()'; // new Function()",
      tables: unknown = policy.tables,
      html = '<script type="module" src="./note.js"></script>',
    ) =>
      verifyInstalledAppArchive({
        allowlistEntry: WRITE_APP_ENTRY,
        archiveBytes: buildTestZip([
          {
            name: "app.json",
            content: JSON.stringify(
              makeValidManifest({
                id: "zhuanxie",
                tables: policy.tables.map((t) => t.name),
                browser: undefined,
                projectFiles: { read: ["."], write: ["content/zh"] },
                supportedClients: ["desktop"],
                ...overrides,
              }),
            ),
          },
          { name: "base-schema.json", content: JSON.stringify({ version: 1, tables }) },
          { name: "index.html", content: html },
          { name: "note.js", content: code, deflate: true },
        ]),
      });
    expect((await check()).manifest.supportedClients).toEqual(["desktop"]);
    for (const supportedClients of [
      undefined,
      [],
      ["desktop", "desktop"],
      ["web"],
      ["desktop", "cli"],
      "desktop",
    ]) {
      await expect(check({ supportedClients })).rejects.toMatchObject({ code: "bundle_invalid" });
    }
    for (const projectFiles of [
      { read: [".", "../"] },
      { read: ["notes"], write: ["notes2"] },
      { read: [".ENV.local"] },
    ]) {
      await expect(check({ projectFiles })).rejects.toMatchObject({ code: "bundle_invalid" });
    }
    await expect(check({ browser: makeValidManifest().browser })).rejects.toMatchObject({
      code: "bundle_invalid",
    });
    await expect(check({}, undefined, policy.tables.slice(1))).rejects.toMatchObject({
      code: "bundle_invalid",
    });
    const fn = {
      name: "proofread",
      description: "Check text",
      prompt: "Check",
      input: { type: "object" },
      output: { type: "object" },
      access: "none",
    };
    expect((await check({ ai: { functions: [fn] } })).manifest.ai?.functions).toHaveLength(1);
    for (const access of [undefined, "read-project"]) {
      await expect(check({ ai: { functions: [{ ...fn, access }] } })).rejects.toMatchObject({
        code: "bundle_invalid",
      });
    }
    for (const code of ["eval('')", "new Function('')", "Function('')", "let ="]) {
      await expect(check({}, code)).rejects.toMatchObject({ code: "bundle_invalid" });
    }
    await expect(
      check({}, undefined, undefined, '<button onclick="eval()"></button>'),
    ).rejects.toMatchObject({ code: "bundle_invalid" });
  });
  it("accepts a clean self-contained x-reader bundle and computes its SHA-256 and fingerprint", async () => {
    const zip = makeValidZip();
    const expectedSha256 = sha256Hex(zip);
    const verified = await verifyInstalledAppArchive({
      archiveBytes: zip,
      allowlistEntry: X_ALLOWLIST_ENTRY,
      expectedSha256,
    });
    expect(verified.sha256).toBe(expectedSha256);
    expect(verified.manifest.id).toBe("x-reader");
    expect(verified.minClientVersion).toBe("0.1.0");
    expect(verified.schemaVersion).toBe(1);
    expect(verified.manifest.browser?.observe?.thumbnails?.origin).toBe("https://pbs.twimg.com");
    expect(verified.observeFingerprint).toContain("https://x.com");
    expect(verified.files.has("index.html")).toBe(true);
    expect(verified.files.has("app.js")).toBe(true);
  });

  it("restricts card thumbnails to the package's approved image origin", async () => {
    const { browser } = makeValidManifest();
    const verify = (origin: string) =>
      verifyInstalledAppArchive({
        allowlistEntry: X_ALLOWLIST_ENTRY,
        archiveBytes: makeValidZip({
          browser: {
            ...browser,
            observe: {
              ...browser.observe,
              thumbnails: { origin, paths: [{ prefix: "/media", kind: "image" }] },
            },
          },
        }),
      });
    const approved = await verify("https://pbs.twimg.com");
    expect(approved.observeFingerprint).toContain("https://pbs.twimg.com");
    await expectBundleFailure(
      verify("https://other.example"),
      "bundle_invalid",
      /thumbnail origin/i,
    );
  });

  it("rejects SHA-256 checksum mismatches", async () => {
    const zip = makeValidZip();
    await expectBundleFailure(
      verifyInstalledAppArchive({
        archiveBytes: zip,
        allowlistEntry: X_ALLOWLIST_ENTRY,
        expectedSha256: "0".repeat(64),
      }),
      "checksum_mismatch",
      /SHA-256/i,
    );
  });

  it("rejects directory traversal, absolute paths, and hidden directories (.git/.bottega)", async () => {
    for (const badPath of [
      "../escape.js",
      "/etc/passwd",
      "sub/../escape.js",
      ".git/config",
      ".bottega/state.json",
    ]) {
      const zip = makeValidZip({}, [{ name: badPath, content: "bad" }]);
      await expectBundleFailure(
        verifyInstalledAppArchive({ archiveBytes: zip, allowlistEntry: X_ALLOWLIST_ENTRY }),
        "bundle_invalid",
        /disallowed path/i,
      );
    }
  });

  it("rejects Unix symbolic links inside the archive", async () => {
    const zip = makeValidZip({}, [
      { name: "evil-link.js", content: "/etc/passwd", unixMode: 0o120777 },
    ]);
    await expectBundleFailure(
      verifyInstalledAppArchive({ archiveBytes: zip, allowlistEntry: X_ALLOWLIST_ENTRY }),
      "bundle_invalid",
      /Symbolic links/i,
    );
  });

  it("rejects duplicate filenames (including case-insensitive collisions)", async () => {
    const zip = makeValidZip({}, [{ name: "APP.JS", content: "console.log(1);" }]);
    await expectBundleFailure(
      verifyInstalledAppArchive({ archiveBytes: zip, allowlistEntry: X_ALLOWLIST_ENTRY }),
      "bundle_invalid",
      /Duplicate file path/i,
    );
  });

  it("rejects high-ratio zip bombs exceeding maxUncompressedBytes", async () => {
    const bombPayload = Buffer.alloc(256 * 1024, "A");
    const zip = buildTestZip([
      { name: "app.json", content: JSON.stringify(makeValidManifest()) },
      { name: "index.html", content: "<html></html>" },
      { name: "huge.txt", content: bombPayload, deflate: true },
    ]);
    await expectBundleFailure(
      verifyInstalledAppArchive({
        archiveBytes: zip,
        allowlistEntry: { ...X_ALLOWLIST_ENTRY, maxUncompressedBytes: 32 * 1024 },
      }),
      "bundle_invalid",
      /uncompressed size/i,
    );
  });

  it("rejects external script, CDN, stylesheet, meta-refresh, and external JS imports", async () => {
    const badBundles: Array<[string, Parameters<typeof buildTestZip>[0]]> = [
      [
        "HTML external script",
        [
          { name: "app.json", content: JSON.stringify(makeValidManifest()) },
          { name: "index.html", content: '<script src="https://esm.sh/react"></script>' },
        ],
      ],
      [
        "HTML cdn.jsdelivr link",
        [
          { name: "app.json", content: JSON.stringify(makeValidManifest()) },
          {
            name: "index.html",
            content: '<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/x/a.css">',
          },
        ],
      ],
      [
        "HTML meta refresh",
        [
          { name: "app.json", content: JSON.stringify(makeValidManifest()) },
          {
            name: "index.html",
            content: '<meta http-equiv="refresh" content="0;url=https://evil.example">',
          },
        ],
      ],
      [
        "JS external dynamic import",
        [
          { name: "app.json", content: JSON.stringify(makeValidManifest()) },
          { name: "index.html", content: '<script type="module" src="./app.js"></script>' },
          { name: "app.js", content: 'const m = await import("https://evil.example/x.js");' },
        ],
      ],
      [
        "JS esm.sh reference",
        [
          { name: "app.json", content: JSON.stringify(makeValidManifest()) },
          { name: "index.html", content: '<script type="module" src="./app.js"></script>' },
          { name: "app.js", content: 'const url = "https://esm.sh/preact";' },
        ],
      ],
      [
        "CSS external @import",
        [
          { name: "app.json", content: JSON.stringify(makeValidManifest()) },
          { name: "index.html", content: '<link rel="stylesheet" href="./s.css">' },
          {
            name: "s.css",
            content: '@import url("https://fonts.googleapis.com/css2?family=Inter");',
          },
        ],
      ],
    ];

    for (const [label, entries] of badBundles) {
      const zip = buildTestZip(entries);
      await expectBundleFailure(
        verifyInstalledAppArchive({ archiveBytes: zip, allowlistEntry: X_ALLOWLIST_ENTRY }),
        "bundle_invalid",
        /forbidden|Disallowed/i,
      ).catch((error) => {
        throw new Error(`Case "${label}" failed: ${String(error)}`);
      });
    }
  });

  it("rejects unknown capabilities, disallowed manifest fields, wrong origin, and unsupported version", async () => {
    await expectBundleFailure(
      verifyInstalledAppArchive({
        archiveBytes: makeValidZip({ unknownCap: true }),
        allowlistEntry: X_ALLOWLIST_ENTRY,
      }),
      "bundle_invalid",
      /Unsupported or disallowed manifest capability/i,
    );
    await expectBundleFailure(
      verifyInstalledAppArchive({
        archiveBytes: makeValidZip({ version: 2 }),
        allowlistEntry: X_ALLOWLIST_ENTRY,
      }),
      "bundle_invalid",
      /manifest version/i,
    );
    await expectBundleFailure(
      verifyInstalledAppArchive({
        archiveBytes: makeValidZip({
          network: ["https://evil.example"],
        }),
        allowlistEntry: X_ALLOWLIST_ENTRY,
      }),
      "bundle_invalid",
      /Unsupported or disallowed manifest capability/i,
    );
    await expectBundleFailure(
      verifyInstalledAppArchive({
        archiveBytes: makeValidZip({
          browser: {
            origin: "https://evil.example",
            startPath: "/home",
          },
        }),
        allowlistEntry: X_ALLOWLIST_ENTRY,
      }),
      "bundle_invalid",
      /does not match allowlisted origin/i,
    );
    const { browser } = makeValidManifest();
    browser.observe.thumbnails.origin = "https://other.example";
    await expectBundleFailure(
      verifyInstalledAppArchive({
        archiveBytes: makeValidZip({ browser }),
        allowlistEntry: X_ALLOWLIST_ENTRY,
      }),
      "bundle_invalid",
      /thumbnail origin/i,
    );
    await expectBundleFailure(
      verifyInstalledAppArchive({
        archiveBytes: makeValidZip({
          browser: {
            origin: "https://x.com",
            startPath: "/home",
            observe: {
              paths: ["/messages"],
              scope: "main",
              items: ['article[data-testid="tweet"]'],
              allowedLinks: ["/{handle}/status/{digits}"],
            },
          },
        }),
        allowlistEntry: X_ALLOWLIST_ENTRY,
      }),
      "bundle_invalid",
      /outside the allowlisted scope/i,
    );
  });
});
