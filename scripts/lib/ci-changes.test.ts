/**
 * [INPUT]: scripts/lib/ci-changes.cjs and the live workspace manifest graph.
 * [OUTPUT]: Unit tests for every CI file classification rule (docs-only, full-suite, app-scoped, and fail-open), and for the workflow line that prints the changed files.
 * [POS]: Verifies the CI `changes` job gating decisions stay safe and match Bottega's rules.
 * [PROTOCOL]: Update this header when making changes.
 */
// oxlint-disable effecttsgo/node-builtin-import -- Invokes the CLI entrypoint against a temporary path list.
import * as NodeChildProcess from "node:child_process";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { describe, expect, it } from "vite-plus/test";

import { decideCi, readWorkspace } from "./ci-changes.cjs";

const packages = readWorkspace();
const scriptPath = NodePath.resolve(import.meta.dirname, "ci-changes.cjs");

function suiteNames(outputs: ReturnType<typeof decideCi>["outputs"]): Array<string> {
  const suites = JSON.parse(outputs.workspace_suites) as ReadonlyArray<{ readonly suite: string }>;
  return suites.map((entry) => entry.suite);
}

// The packages of each package suite, by suite name.
function packageFilters(outputs: ReturnType<typeof decideCi>["outputs"]): Record<string, string> {
  const suites = JSON.parse(outputs.workspace_suites) as ReadonlyArray<{
    readonly suite: string;
    readonly package_filters?: string;
  }>;
  return Object.fromEntries(
    suites.flatMap((entry) =>
      entry.package_filters === undefined ? [] : [[entry.suite, entry.package_filters]],
    ),
  );
}

const WEB_SUITES = ["web-unit", "web-browser-1", "web-browser-2", "web-browser-3"];
const ALL_SUITES = [...WEB_SUITES, "desktop", "mobile", "packages-1", "packages-2"];
const HEAVY_PACKAGES = "@t3tools/client-runtime @t3tools/oxlint-plugin-t3code @t3tools/shared";
const APP_PACKAGES = [
  "bottega",
  "@t3tools/web",
  "@t3tools/desktop",
  "@t3tools/mobile",
  "@t3tools/monorepo",
];

describe("ci-changes decideCi", () => {
  it.each([
    ["docs/internals/testing.md"],
    ["docs/bottega/interfaces.md"],
    ["docs/bottega/privacy.md"],
    ["README.md"],
    ["AGENTS.md"],
    ["UPSTREAM.md"],
    [".agents/skills/bottega-testing/SKILL.md"],
    [["docs/internals/testing.md", "UPSTREAM.md", ".agents/skills/test-t3-app/SKILL.md"]],
  ])("marks documentation-only changes (%j) as docs_only and skips all test jobs", (input) => {
    const files = Array.isArray(input) ? input : [input];
    const { outputs } = decideCi(files, packages, false);
    expect(outputs.docs_only).toBe(true);
    expect(outputs.has_workspace_tests).toBe(false);
    expect(suiteNames(outputs)).toEqual([]);
    expect(outputs.test_web).toBe(false);
    expect(outputs.test_desktop).toBe(false);
    expect(outputs.test_mobile).toBe(false);
    expect(outputs.test_packages).toBe(false);
    expect(outputs.test_server).toBe(false);
    expect(outputs.acceptance).toBe(false);
  });

  it("keeps server tests and acceptance running when the tested troubleshooting guide changes", () => {
    const { outputs } = decideCi(["docs/bottega/connection-troubleshooting.md"], packages, false);
    expect(outputs.docs_only).toBe(false);
    expect(outputs.test_server).toBe(true);
    expect(outputs.acceptance).toBe(true);
    expect(outputs.test_packages).toBe(true);
    expect(outputs.test_web).toBe(false);
    expect(outputs.test_desktop).toBe(false);
    expect(outputs.test_mobile).toBe(false);
    expect(suiteNames(outputs)).toEqual(["packages-2"]);
  });

  it.each([
    "apps/server/skills/base/SKILL.md",
    "skills/custom/SKILL.md",
    "evals/README.md",
    "evals/mcp-tool-use/README.md",
    ".github/workflows/ci.yml",
    ".github/actions/setup-chromium/action.yml",
    "scripts/ci-linux-deps.sh",
    "scripts/lib/ci-changes.cjs",
    "package.json",
    "apps/server/package.json",
    "pnpm-lock.yaml",
    ".cursor/rules/example.mdc",
    ".vscode/settings.json",
    "LICENSE",
    "packages/shared/src/testing/providerEnv.ts",
    "apps/mobile/deps/custom.tgz",
  ])(
    "runs the full suite for product inputs, CI files, manifests, and non-doc paths (%s)",
    (file) => {
      const { outputs } = decideCi([file], packages, false);
      expect(outputs.docs_only).toBe(false);
      expect(outputs.has_workspace_tests).toBe(true);
      expect(suiteNames(outputs)).toEqual(ALL_SUITES);
      expect(packageFilters(outputs)["packages-1"]).toBe(HEAVY_PACKAGES);
      expect(outputs.test_web).toBe(true);
      expect(outputs.test_desktop).toBe(true);
      expect(outputs.test_mobile).toBe(true);
      expect(outputs.test_packages).toBe(true);
      expect(outputs.test_server).toBe(true);
      expect(outputs.acceptance).toBe(true);
    },
  );

  it("scopes a server-only source change to server-tests, acceptance, and dependent package tests", () => {
    const { outputs } = decideCi(["apps/server/src/ws.ts"], packages, false);
    expect(outputs.docs_only).toBe(false);
    expect(outputs.test_server).toBe(true);
    expect(outputs.acceptance).toBe(true);
    expect(outputs.test_packages).toBe(true);
    expect(packageFilters(outputs)).toEqual({
      "packages-2": "@t3tools/evals @t3tools/scripts @t3tools/ssh",
    });
    expect(outputs.test_web).toBe(false);
    expect(outputs.test_desktop).toBe(false);
    expect(outputs.test_mobile).toBe(false);
    expect(suiteNames(outputs)).toEqual(["packages-2"]);
  });

  it("scopes a web-only change to Web suites and scripts tests, skipping server, desktop, mobile, and acceptance", () => {
    const { outputs } = decideCi(["apps/web/src/components/ChatView.tsx"], packages, false);
    expect(outputs.docs_only).toBe(false);
    expect(outputs.test_web).toBe(true);
    expect(outputs.test_packages).toBe(true);
    expect(packageFilters(outputs)).toEqual({ "packages-2": "@t3tools/scripts" });
    expect(outputs.test_desktop).toBe(false);
    expect(outputs.test_mobile).toBe(false);
    expect(outputs.test_server).toBe(false);
    expect(outputs.acceptance).toBe(false);
    expect(suiteNames(outputs)).toEqual([...WEB_SUITES, "packages-2"]);
  });

  it.each([
    "apps/web/public/.well-known/apple-app-site-association.json",
    "apps/web/public/.well-known/assetlinks.json",
    "apps/web/src/bottega/sidebar/wordmark.png",
    "apps/web/scripts/build-sketch-webview.mts",
  ])("also runs mobile tests when mobile-referenced Web asset %s changes", (file) => {
    const { outputs } = decideCi([file], packages, false);
    expect(outputs.test_web).toBe(true);
    expect(outputs.test_mobile).toBe(true);
    expect(outputs.test_desktop).toBe(false);
    expect(outputs.test_server).toBe(false);
    expect(outputs.acceptance).toBe(false);
    expect(suiteNames(outputs)).toContain("mobile");
  });

  it("runs both Base package tests and Web browser suites when apps/base changes", () => {
    const { outputs } = decideCi(["apps/base/src/ui/views/TableView.tsx"], packages, false);
    expect(outputs.docs_only).toBe(false);
    expect(outputs.test_packages).toBe(true);
    expect(packageFilters(outputs)).toEqual({ "packages-2": "@bottega/base" });
    expect(outputs.test_web).toBe(true);
    expect(outputs.test_desktop).toBe(false);
    expect(outputs.test_mobile).toBe(false);
    expect(outputs.test_server).toBe(false);
    expect(outputs.acceptance).toBe(false);
    expect(suiteNames(outputs)).toEqual([...WEB_SUITES, "packages-2"]);
  });

  it("scopes a desktop-only change to desktop, acceptance, and scripts tests", () => {
    const { outputs } = decideCi(["apps/desktop/src/main.ts"], packages, false);
    expect(outputs.docs_only).toBe(false);
    expect(outputs.test_desktop).toBe(true);
    expect(outputs.acceptance).toBe(true);
    expect(outputs.test_packages).toBe(true);
    expect(packageFilters(outputs)).toEqual({ "packages-2": "@t3tools/scripts" });
    expect(outputs.test_web).toBe(false);
    expect(outputs.test_mobile).toBe(false);
    expect(outputs.test_server).toBe(false);
    expect(suiteNames(outputs)).toEqual(["desktop", "packages-2"]);
  });

  it("scopes a mobile-only change to mobile and scripts tests", () => {
    const { outputs } = decideCi(["apps/mobile/src/App.tsx"], packages, false);
    expect(outputs.docs_only).toBe(false);
    expect(outputs.test_mobile).toBe(true);
    expect(outputs.test_packages).toBe(true);
    expect(packageFilters(outputs)).toEqual({ "packages-2": "@t3tools/scripts" });
    expect(outputs.test_web).toBe(false);
    expect(outputs.test_desktop).toBe(false);
    expect(outputs.test_server).toBe(false);
    expect(outputs.acceptance).toBe(false);
    expect(suiteNames(outputs)).toEqual(["mobile", "packages-2"]);
  });

  it("scopes a client-runtime change to clients and relay without running server-tests", () => {
    const { outputs } = decideCi(["packages/client-runtime/src/index.ts"], packages, false);
    expect(outputs.test_web).toBe(true);
    expect(outputs.test_desktop).toBe(true);
    expect(outputs.test_mobile).toBe(true);
    expect(outputs.test_packages).toBe(true);
    // The heavy packages have their own job, and it runs only the one that changed.
    expect(packageFilters(outputs)["packages-1"]).toBe("@t3tools/client-runtime");
    expect(outputs.acceptance).toBe(true);
    expect(outputs.test_server).toBe(false);
  });

  it("runs every dependent app and server suite when packages/contracts changes", () => {
    const { outputs } = decideCi(["packages/contracts/src/bottega.ts"], packages, false);
    expect(outputs.test_web).toBe(true);
    expect(outputs.test_desktop).toBe(true);
    expect(outputs.test_mobile).toBe(true);
    expect(outputs.test_packages).toBe(true);
    expect(outputs.test_server).toBe(true);
    expect(outputs.acceptance).toBe(true);
  });

  it("scopes an infra/relay change to the relay package suite only", () => {
    const { outputs } = decideCi(["infra/relay/src/worker.ts"], packages, false);
    expect(outputs.test_packages).toBe(true);
    expect(packageFilters(outputs)).toEqual({ "packages-2": "t3code-relay" });
    expect(outputs.test_web).toBe(false);
    expect(outputs.test_desktop).toBe(false);
    expect(outputs.test_mobile).toBe(false);
    expect(outputs.test_server).toBe(false);
    expect(outputs.acceptance).toBe(false);
    expect(suiteNames(outputs)).toEqual(["packages-2"]);
  });

  it.each([
    [["apps/website/app/page.tsx"]],
    [["apps/website/content/blog/post.mdx"]],
    [["apps/website/lib/release.json", "docs/internals/testing.md", "README.md"]],
  ])("skips the product suites and runs the website job for website-only changes (%j)", (files) => {
    const { outputs } = decideCi(files, packages, false);
    expect(outputs.docs_only).toBe(false);
    expect(outputs.has_workspace_tests).toBe(false);
    expect(suiteNames(outputs)).toEqual([]);
    expect(outputs.test_web).toBe(false);
    expect(outputs.test_desktop).toBe(false);
    expect(outputs.test_mobile).toBe(false);
    expect(outputs.test_server).toBe(false);
    expect(outputs.acceptance).toBe(false);
    expect(outputs.test_website).toBe(true);
  });

  it("runs the product suites for a website change mixed with product code", () => {
    const { outputs } = decideCi(
      ["apps/website/app/page.tsx", "apps/server/src/ws.ts"],
      packages,
      false,
    );
    expect(outputs.test_server).toBe(true);
    expect(outputs.acceptance).toBe(true);
    expect(outputs.test_website).toBe(true);
  });

  it("runs everything and the website job when packages/shared changes", () => {
    const { outputs } = decideCi(["packages/shared/src/brand.ts"], packages, false);
    expect(outputs.test_server).toBe(true);
    expect(outputs.acceptance).toBe(true);
    expect(suiteNames(outputs)).toEqual(ALL_SUITES);
    expect(outputs.test_website).toBe(true);
  });

  it("fails open and runs every suite on null, empty, or full manual runs", () => {
    for (const [files, full] of [
      [null, false],
      [[], false],
      [["docs/internals/testing.md"], true],
    ] as const) {
      const { outputs } = decideCi(files, packages, full);
      expect(outputs.docs_only).toBe(false);
      expect(outputs.has_workspace_tests).toBe(true);
      expect(suiteNames(outputs)).toEqual(ALL_SUITES);
      expect(packageFilters(outputs)["packages-1"]).toBe(HEAVY_PACKAGES);
      // The two package suites together run each tested package that has no job of its own, once.
      expect(Object.values(packageFilters(outputs)).join(" ").split(" ").toSorted()).toEqual(
        packages
          .filter((pkg) => pkg.hasTest && !APP_PACKAGES.includes(pkg.name))
          .map((pkg) => pkg.name)
          .toSorted(),
      );
      expect(outputs.test_server).toBe(true);
      expect(outputs.acceptance).toBe(true);
    }
  });

  it("parses NUL-delimited path files via --ci --nul CLI mode", async () => {
    const tmpDir = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "bottega-ci-changes-"));
    const pathsFile = NodePath.join(tmpDir, "paths");
    try {
      await NodeFSP.writeFile(pathsFile, "docs/a b.md\0UPSTREAM.md\0");
      const result = NodeChildProcess.spawnSync(
        process.execPath,
        [scriptPath, "--ci", "--nul", "--paths", pathsFile],
        { encoding: "utf8" },
      );
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).toContain("docs_only=true\n");
      expect(result.stdout).toContain("has_workspace_tests=false\n");
      expect(result.stdout).toContain("test_server=false\n");
    } finally {
      await NodeFSP.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("prints a long list of changed files in the workflow without failing the step", async () => {
    const workflow = await NodeFSP.readFile(
      NodePath.resolve(import.meta.dirname, "../../.github/workflows/ci.yml"),
      "utf8",
    );
    const printLine = workflow
      .split("\n")
      .find((line) => line.includes('< "$RUNNER_TEMP/changed-paths" |'));
    expect(printLine).toBeDefined();
    const tmpDir = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "bottega-ci-changes-"));
    try {
      // More than a pipe holds, so a command that stops reading early breaks the pipe.
      const paths = Array.from({ length: 4000 }, (_, i) => `apps/server/src/a/long/path/${i}.ts\0`);
      await NodeFSP.writeFile(NodePath.join(tmpDir, "changed-paths"), paths.join(""));
      // GitHub runs a step with `bash -eo pipefail`.
      const result = NodeChildProcess.spawnSync(
        "bash",
        ["--noprofile", "--norc", "-eo", "pipefail", "-c", printLine!],
        { encoding: "utf8", env: { ...process.env, RUNNER_TEMP: tmpDir } },
      );
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout.trimEnd().split("\n")).toHaveLength(50);
    } finally {
      await NodeFSP.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
