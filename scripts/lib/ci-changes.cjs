/**
 * [INPUT]: The workspace manifest, dependency graph, and changed paths.
 * [OUTPUT]: Workspace discovery and affected-package/suite selection for check:changed and CI.
 * [POS]: Shared change-gating logic imported by scripts/check-changed.ts and invoked by .github/workflows/ci.yml.
 * [PROTOCOL]: Update this header when making changes.
 */
// Unknown paths run every job; recognized packages pull in their dependents.
// scripts/check-changed.ts shares these decisions so local checks match CI.
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "../..");

const INERT = [
  /^docs\//,
  /^\.(agents|cursor|vscode|devcontainer|macroscope|repos)\//,
  /^[^/]+\.md$/,
  /^LICENSE$/,
];

// CI skips test suites only for documentation paths; skills and evals run the full suite.
// The website is a leaf package: its changes run its own job, not the product suites.
const CI_DOCS_ONLY = [/^docs\//, /^[^/]+\.md$/, /^\.agents\//];
const CI_FULL_SUITE = [
  /^apps\/server\/skills\//,
  /^skills\//,
  /^evals\//,
  /^scripts\/(ci-linux-deps\.sh|lib\/ci-changes\.cjs)$/,
];

// Shared test setup and vendored mobile dependencies affect every package.
const RUNS_EVERYTHING = [
  /^packages\/shared\/src\/(HostProcess|testing\/(longTempDir|providerEnv|gitEnv|gitRepositoryEnv))\.ts$/,
  /^apps\/mobile\/deps\//,
];

// Includes cross-package reads absent from package.json dependencies.
const EXTRA_OWNERS = [
  // Vite configs and tsconfigs of these apps import scripts/lib directly.
  [/^scripts\/lib\//, ["@t3tools/desktop", "@t3tools/mobile", "@t3tools/web", "bottega"]],
  // scripts/build-desktop-artifact.ts reads the GNOME extension manifest.
  [/^apps\/desktop\/gnome-extension\//, ["@t3tools/scripts"]],
  [/^native\/browser-secret\//, ["@t3tools/desktop"]],
  [/^native\/kde-snap-shot\//, ["@t3tools/desktop"]],
  [/^native\/libghostty-vt\//, ["@t3tools/web"]],
  // apps/server/src/cloud/ConnectReachability.test.ts checks the guide's headings.
  [/^docs\/bottega\/connection-troubleshooting\.md$/, ["bottega"]],
  // Mobile app config, Metro config, and chrome read these Web files directly.
  [
    /^apps\/web\/public\/\.well-known\/(apple-app-site-association|assetlinks)\.json$/,
    ["@t3tools/mobile"],
  ],
  [/^apps\/web\/src\/bottega\/sidebar\/wordmark\.png$/, ["@t3tools/mobile"]],
  [/^apps\/web\/scripts\/build-sketch-webview\.mts$/, ["@t3tools/mobile"]],
];
const RUST = /^native\/(resource-monitor|kde-snap-shot|hyprland-snap-shot)\//;

// These tests read other packages without declaring dependencies.
const TEST_ONLY_DEPS = {
  // Evals import the server's source to test its real model-facing text.
  "@t3tools/evals": ["bottega"],
  "@t3tools/provider-pi": ["@t3tools/client-runtime"],
  // packages/ssh/src/launcherTestHarness.ts imports apps/server/src/cli/sshHelper.ts.
  "@t3tools/ssh": ["bottega"],
  // apps/web/vite.config.ts runs apps/base browser tests inside the Web browser suites.
  "@t3tools/web": ["@bottega/base"],
  "@t3tools/scripts": [
    "@t3tools/desktop",
    "@t3tools/mobile",
    "@t3tools/web",
    "bottega",
    "@t3tools/provider-cursor",
  ],
};
// The server bundles the web build without importing it.
const BUILD_ONLY_DEPS = { bottega: ["@t3tools/web"] };

const MOBILE_NATIVE =
  /^apps\/mobile\/.*\.(swift|kt|kts)$|^apps\/mobile\/(\.swiftlint\.yml|detekt\.yml|\.editorconfig|Brewfile)$|^scripts\/mobile-native-static-check\.ts$|^package\.json$|^\.github\/workflows\/ci\.yml$|^\.github\/scripts\/ci-changes\.cjs$|^\.github\/actions\/ci-changes\//;

// Startup, migration, settlement, and sidebar paths that decide whether an upgraded user's
// threads show after launch. Build runs scripts/smoke-desktop-app.ts for them, so they do not
// first fail in the release launch check.
const DESKTOP_LAUNCH = [
  /^apps\/desktop\/src\/((main|boot|compileCache|serverCompileCache)\.ts$|(app|backend|window)\/)/,
  /^apps\/desktop\/src\/electron\/(ElectronApp|ElectronProtocol|ElectronWindow)\.ts$/,
  /^apps\/web\/src\/((main|AppRoot|appInit)\.tsx|(bootstrap|router)\.ts)$/,
  /^apps\/web\/src\/.*sidebar/i,
  /^apps\/server\/src\/(bin|binMain|server|serverRuntimeStartup)\.ts$/,
  /^apps\/server\/src\/persistence\/Migrations/,
  /^apps\/server\/src\/orchestration-v2\/((ThreadSettlementService|ProjectionStore)\.ts$|legacy\/)/,
  /^packages\/contracts\/src\/settings\.ts$/,
  /^scripts\/(smoke-desktop-app\.ts|fixtures\/desktop-launch\/)/,
];

const OWN_TEST_JOB = new Set(["bottega", "@t3tools/web", "@t3tools/monorepo"]);
const CI_APP_PACKAGES = new Set([
  "bottega",
  "@t3tools/web",
  "@t3tools/desktop",
  "@t3tools/mobile",
  "@t3tools/monorepo",
]);
// The six Web browser batches pair up so that each job runs about 165 seconds of tests.
const CI_WORKSPACE_SUITES = {
  webUnit: { suite: "web-unit", timeout: 12, test_timeout: 9 },
  webBrowser1: { suite: "web-browser-1", browser_batches: "1 5", timeout: 10, test_timeout: 7 },
  webBrowser2: { suite: "web-browser-2", browser_batches: "2 6", timeout: 10, test_timeout: 7 },
  webBrowser3: { suite: "web-browser-3", browser_batches: "3 4", timeout: 10, test_timeout: 7 },
  desktop: { suite: "desktop", timeout: 8, test_timeout: 5 },
  mobile: { suite: "mobile", timeout: 10, test_timeout: 7 },
};
// These three take as long together on a runner as the other packages, so they get a job.
const CI_HEAVY_PACKAGES = new Set([
  "@t3tools/client-runtime",
  "@t3tools/oxlint-plugin-t3code",
  "@t3tools/shared",
]);

function readWorkspace() {
  const patterns = [];
  let inPackages = false;
  for (const line of fs.readFileSync(path.join(root, "pnpm-workspace.yaml"), "utf8").split("\n")) {
    if (/^\S/.test(line)) inPackages = line.startsWith("packages:");
    const entry = inPackages && line.match(/^\s+-\s+["']?([^"'\s]+)/);
    if (entry) patterns.push(entry[1]);
  }

  const dirs = patterns.flatMap((pattern) => {
    if (!pattern.endsWith("/*")) return [pattern];
    const parent = pattern.slice(0, -2);
    return fs.readdirSync(path.join(root, parent)).map((name) => `${parent}/${name}`);
  });

  const packages = [];
  for (const dir of dirs) {
    const manifestPath = path.join(root, dir, "package.json");
    if (!fs.existsSync(manifestPath)) continue;
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    const deps = {
      ...manifest.dependencies,
      ...manifest.devDependencies,
      ...manifest.peerDependencies,
    };
    packages.push({
      name: manifest.name,
      dir,
      hasTest: Boolean(manifest.scripts?.test),
      deps: Object.keys(deps).filter(
        (dep) =>
          String(deps[dep]).startsWith("workspace:") &&
          !BUILD_ONLY_DEPS[manifest.name]?.includes(dep),
      ),
    });
  }
  return packages;
}

// [] means inert; null means unknown and requires every job.
function ownersOf(file, packages, inertPatterns = INERT, fullSuitePatterns = []) {
  if (fullSuitePatterns.some((pattern) => pattern.test(file))) return null;
  const extra = EXTRA_OWNERS.flatMap(([pattern, names]) => (pattern.test(file) ? names : []));
  if (inertPatterns.some((pattern) => pattern.test(file))) return extra;
  // A manifest can change dependencies or versions other packages read.
  if (path.posix.basename(file) === "package.json") return null;
  if (RUNS_EVERYTHING.some((pattern) => pattern.test(file))) return null;
  // scripts/build-desktop-artifact.test.ts reads the crates' sources.
  if (RUST.test(file)) return ["@t3tools/scripts", ...extra];

  const owner = packages
    .filter((pkg) => file.startsWith(`${pkg.dir}/`))
    .sort((a, b) => b.dir.length - a.dir.length)[0];
  if (owner) return [owner.name, ...extra];
  return extra.length > 0 ? extra : null;
}

function expandAffected(affected, packages) {
  let grew = true;
  while (grew) {
    grew = false;
    for (const pkg of packages) {
      if (!affected.has(pkg.name) && pkg.deps.some((dep) => affected.has(dep))) {
        affected.add(pkg.name);
        grew = true;
      }
    }
  }
  const scriptsChanged = affected.has("@t3tools/scripts");
  const propagated = new Set(affected);
  for (const [name, deps] of Object.entries(TEST_ONLY_DEPS)) {
    if (deps.some((dep) => propagated.has(dep))) affected.add(name);
  }
  return scriptsChanged;
}

function decide(files, packages, full) {
  const all = new Set(packages.map((pkg) => pkg.name));
  let affected = new Set();
  let everything = full || files === null;
  let rust = false;

  for (const file of files ?? []) {
    if (RUST.test(file)) rust = true;
    const owners = ownersOf(file, packages);
    if (owners === null) {
      everything = true;
      console.error(`Runs everything: ${file}`);
    } else {
      for (const owner of owners) affected.add(owner);
    }
  }

  // Release smoke reads scripts/ itself, not what the scripts tests read.
  let scriptsChanged = everything;
  if (everything) {
    affected = all;
  } else {
    scriptsChanged = expandAffected(affected, packages);
  }

  const tested = packages.filter(
    (pkg) => pkg.hasTest && !OWN_TEST_JOB.has(pkg.name) && affected.has(pkg.name),
  );
  const has = (name) => affected.has(name);
  const desktopLaunch =
    everything ||
    files.some(
      (file) => !/\.test\.tsx?$/.test(file) && DESKTOP_LAUNCH.some((pattern) => pattern.test(file)),
    );

  return {
    affected: [...affected].sort(),
    outputs: {
      typecheck: affected.size > 0,
      build: has("@t3tools/desktop") || has("bottega") || has("@t3tools/web") || desktopLaunch,
      desktop_launch: desktopLaunch,
      test: tested.length > 0,
      // Empty means every package the Test job covers.
      test_packages: everything ? "" : tested.map((pkg) => pkg.name).join(" "),
      test_web: has("@t3tools/web"),
      test_server: has("bottega"),
      rust: everything || rust,
      release_smoke: scriptsChanged,
      mobile_native: files === null || files.some((file) => MOBILE_NATIVE.test(file)),
    },
  };
}

function decideCi(files, packages, full) {
  const all = new Set(packages.map((pkg) => pkg.name));
  let affected = new Set();
  let everything = full || files === null || files.length === 0;

  if (!everything) {
    for (const file of files) {
      const owners = ownersOf(file, packages, CI_DOCS_ONLY, CI_FULL_SUITE);
      if (owners === null) {
        everything = true;
        console.error(`Runs everything: ${file}`);
      } else {
        for (const owner of owners) affected.add(owner);
      }
    }
  }

  if (everything) {
    affected = all;
  } else {
    expandAffected(affected, packages);
  }

  const docsOnly = !everything && affected.size === 0;
  const has = (name) => everything || affected.has(name);
  const testWeb = has("@t3tools/web");
  const testDesktop = has("@t3tools/desktop");
  const testMobile = has("@t3tools/mobile");
  const nonAppTested = packages
    .filter((pkg) => pkg.hasTest && !CI_APP_PACKAGES.has(pkg.name) && affected.has(pkg.name))
    .map((pkg) => pkg.name)
    .sort();
  const testPackages = nonAppTested.length > 0;
  const testServer = has("bottega");
  const acceptance = testServer || testDesktop;

  const suites = [];
  if (testWeb) {
    suites.push(
      CI_WORKSPACE_SUITES.webUnit,
      CI_WORKSPACE_SUITES.webBrowser1,
      CI_WORKSPACE_SUITES.webBrowser2,
      CI_WORKSPACE_SUITES.webBrowser3,
    );
  }
  if (testDesktop) suites.push(CI_WORKSPACE_SUITES.desktop);
  if (testMobile) suites.push(CI_WORKSPACE_SUITES.mobile);
  for (const [suite, heavy] of [
    ["packages-1", true],
    ["packages-2", false],
  ]) {
    const names = nonAppTested.filter((name) => CI_HEAVY_PACKAGES.has(name) === heavy);
    if (names.length > 0) {
      suites.push({ suite, package_filters: names.join(" "), timeout: 10, test_timeout: 7 });
    }
  }

  return {
    affected: [...affected].sort(),
    outputs: {
      docs_only: docsOnly,
      has_workspace_tests: suites.length > 0,
      workspace_suites: JSON.stringify(suites),
      test_web: testWeb,
      test_desktop: testDesktop,
      test_mobile: testMobile,
      test_packages: testPackages,
      test_server: testServer,
      acceptance,
      test_website: has("bottega-website"),
    },
  };
}

function main() {
  const args = process.argv.slice(2);
  const pathsIndex = args.indexOf("--paths");
  const separator = args.includes("--nul") ? "\0" : "\n";
  const files =
    pathsIndex === -1
      ? null
      : fs
          .readFileSync(args[pathsIndex + 1], "utf8")
          .split(separator)
          .filter(Boolean);
  const decision = args.includes("--ci")
    ? decideCi(files, readWorkspace(), args.includes("--full"))
    : decide(files, readWorkspace(), args.includes("--full"));

  console.error(`Affected packages: ${decision.affected.join(", ") || "none"}`);
  for (const [key, value] of Object.entries(decision.outputs)) console.log(`${key}=${value}`);
}

module.exports = { readWorkspace, decide, decideCi };

if (require.main === module) main();
