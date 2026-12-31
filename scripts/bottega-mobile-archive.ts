/**
 * [INPUT]: A validated desktop release, a fresh staging directory and the mobile build target.
 * [OUTPUT]: A verified source archive with the desktop version and Connect login mode in EAS.
 * [POS]: Shared by device APKs and store builds for iOS and Android.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- The release commands stage a local Git archive.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import type { mobileRelease } from "./bottega-mobile-release.ts";

export function buildId(id: unknown): string {
  if (typeof id !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) {
    throw new Error("Missing or invalid EAS build ID.");
  }
  return id;
}

function git(...args: string[]) {
  return NodeChildProcess.execFileSync(
    "git",
    ["--no-lazy-fetch", "--no-replace-objects", ...args],
    {
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
    },
  );
}

function verifySource(root: string, commit: string, override?: string) {
  const blobs = git("ls-tree", "--full-tree", "-rz", commit).split("\0").filter(Boolean);
  const expectedFiles = new Set<string>();
  for (const entry of blobs) {
    const match = /^(100644|100755|120000) blob ([a-f0-9]{40})\t(.+)$/.exec(entry);
    if (!match) throw new Error("Unexpected entry in the frozen source.");
    const [, mode, expected, name] = match;
    if (
      !name ||
      /(^|\/)(\.env(?!\.example$)(\..*)?|\.npmrc|credentials\.json|.*\.(jks|keystore|p12))$/i.test(
        name,
      )
    ) {
      throw new Error("Refusing to upload private configuration.");
    }
    const file = NodePath.join(root, name);
    expectedFiles.add(file);
    const link = mode === "120000";
    if (
      NodeFS.lstatSync(file).isSymbolicLink() !== link ||
      !NodeFS.realpathSync(file).startsWith(root + NodePath.sep)
    ) {
      throw new Error(`Link leaves the frozen source: ${name}`);
    }
    const bytes = link ? NodeFS.readlinkSync(file, "buffer") : NodeFS.readFileSync(file);
    if (override && name === "apps/mobile/eas.json") {
      if (bytes.toString() !== override) throw new Error("Unexpected EAS build profile.");
      continue;
    }
    const digest = NodeCrypto.createHash("sha1")
      .update(`blob ${bytes.length}\0`)
      .update(bytes)
      .digest("hex");
    if (digest !== expected) throw new Error(`Source mismatch: ${name}`);
  }
  // The EAS no-VCS client always excludes node_modules. Reject every other extra file.
  function checkDirectory(dir: string) {
    for (const entry of NodeFS.readdirSync(dir, { withFileTypes: true })) {
      const file = NodePath.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== "node_modules") checkDirectory(file);
      } else if (!expectedFiles.has(file)) throw new Error(`Unexpected upload file: ${entry.name}`);
    }
  }
  checkDirectory(root);
  return blobs.length;
}

export function prepareMobileSource(
  { version, commit }: ReturnType<typeof mobileRelease>,
  directory: string,
  target: "stage" | "android" | "ios" | "all" | "device-apk",
) {
  const root = NodePath.join(NodeFS.realpathSync(directory), "source");
  const archive = NodePath.join(directory, "source.tar");
  NodeFS.mkdirSync(root);
  git("archive", "--format=tar", `--output=${archive}`, commit);
  NodeChildProcess.execFileSync("tar", ["-xf", archive, "-C", root]);
  const verifiedTrackedBlobsBeforePackaging = verifySource(root, commit);
  const mobile = NodePath.join(root, "apps/mobile");
  const configFile = NodePath.join(mobile, "eas.json");
  const config = JSON.parse(NodeFS.readFileSync(configFile, "utf8"));
  if (
    config.cli.appVersionSource !== "remote" ||
    config.build.production.env.APP_VARIANT !== "production"
  ) {
    throw new Error("Expected the production profile with remote build numbers.");
  }
  // An older EAS environment can still select a named template without a login ID.
  const releaseEnv = { T3CODE_MOBILE_VERSION: version, T3CODE_CLERK_JWT_TEMPLATE: "@session" };
  if (target !== "device-apk") {
    const { production, testflight } = config.build;
    const useTestFlight = target === "ios" || target === "stage";
    const overrides = [
      ...(target === "android" ? [] : [production.ios]),
      ...(target === "ios" ? [] : [production.android]),
      ...(useTestFlight ? [testflight, testflight?.ios] : []),
    ];
    if (
      production.autoIncrement !== true ||
      (useTestFlight && testflight?.extends !== "production") ||
      overrides.some(
        (profile) =>
          (profile?.autoIncrement ?? true) !== true ||
          Object.keys(releaseEnv).some((key) => profile?.env?.[key] !== undefined),
      )
    ) {
      throw new Error(
        "The selected profiles must inherit the production version, Connect session mode and automatic build numbers.",
      );
    }
    Object.assign(production.env, releaseEnv);
  } else {
    config.build[target] = {
      extends: "production",
      environment: "production",
      distribution: "internal",
      autoIncrement: true,
      credentialsSource: "remote",
      env: releaseEnv,
      android: {
        buildType: "apk",
        gradleCommand: ":app:assembleRelease -x lintVitalAnalyzeRelease -x lintVitalRelease",
      },
    };
  }
  const configBytes = JSON.stringify(config, null, 2) + "\n";
  NodeFS.writeFileSync(configFile, configBytes);
  const source = {
    version,
    commit,
    gitTree: git("rev-parse", `${commit}^{tree}`).trim(),
    verifiedTrackedBlobsBeforePackaging,
    buildOnlyOverride:
      target !== "device-apk"
        ? "apps/mobile/eas.json production.env release version and Connect session token mode"
        : "apps/mobile/eas.json device-apk profile extends production",
    easConfigSHA256: NodeCrypto.createHash("sha256").update(configBytes).digest("hex"),
  };
  const { PATH, HOME, TMPDIR, LANG } = process.env;
  const env = { PATH, HOME, TMPDIR, LANG, CI: "1" };
  function install() {
    NodeChildProcess.execFileSync(
      "vp",
      [
        "install",
        "--frozen-lockfile",
        "--ignore-scripts",
        "--prefer-offline",
        "--filter",
        "@t3tools/mobile...",
      ],
      {
        cwd: root,
        env,
        stdio: "pipe",
      },
    );
    verifySource(root, commit, configBytes);
  }
  const easEnv = {
    ...env,
    EXPO_TOKEN: process.env.EXPO_TOKEN,
    EXPO_NO_TELEMETRY: "1",
    EXPO_NO_DOTENV: "1",
    EAS_PROJECT_ROOT: root,
    EAS_NO_VCS: "1",
    NODE_USE_SYSTEM_CA: "1",
  };
  return { mobile, source, easEnv, install };
}
