/**
 * [INPUT]: A dedicated local cache root, development build inputs, and a simulator builder.
 * [OUTPUT]: A verified arm64 BottegaDev.app with its original build duration.
 * [POS]: Optional reuse between mobile acceptance runs with separate home directories.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Clock from "effect/Clock";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

import type { hashBundle, NativePlatform, SimulatorHost } from "./mobile-native-client.ts";

type Hash = typeof hashBundle;
const encodeInputs = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));
class InvalidSimulatorApp extends Schema.TaggedError<InvalidSimulatorApp>()("InvalidSimulatorApp", {
  message: Schema.String,
}) {}

// Expo omits generated projects, version numbers and toolchain details. CocoaPods
// compiles the worktree modules, which can differ from the copies in node_modules.
export const simulatorInputs = Effect.fn("simulatorInputs")(function* (
  mobile: string,
  hash: Hash,
  tools: { xcode: string; sdk: string; pods: string },
) {
  const path = yield* Path.Path;
  const fs = yield* FileSystem.FileSystem;
  const env = yield* HostProcess.Environment;
  const flags = [
    "T3CODE_MOBILE_VERSION",
    "T3_SHOWCASE_CAPTURE_BUILD",
    "USE_FRAMEWORKS",
    "RCT_NEW_ARCH_ENABLED",
    "RCT_USE_PREBUILT_RNCORE",
    "RCT_USE_RN_DEP",
    "EXPO_USE_PRECOMPILED_MODULES",
    "USE_HERMES",
    "IPHONEOS_DEPLOYMENT_TARGET",
    "OTHER_CFLAGS",
    "OTHER_SWIFT_FLAGS",
    "OTHER_LDFLAGS",
    "SWIFT_ACTIVE_COMPILATION_CONDITIONS",
  ];
  return yield* encodeInputs({
    target: "BottegaDev/Debug/iphonesimulator/arm64",
    host: yield* HostProcess.Architecture,
    tools,
    flags: flags.map((name) => [name, env[name]]),
    modules: yield* hash(path.join(mobile, "modules")),
    plugins: yield* hash(path.join(mobile, "plugins")),
    // Prebuild can reference a resource by path without including its contents in Expo's hash.
    assets: yield* hash(path.join(mobile, "assets")),
    icons: yield* hash(path.join(mobile, "../../assets/dev")),
    widgets: yield* hash(path.join(mobile, "src/widgets")),
    clerkTheme: yield* fs.readFileString(path.join(mobile, "clerk-theme.json")),
  });
});

const receiptSchema = Schema.fromJsonString(
  Schema.Struct({
    key: Schema.String,
    digest: Schema.String,
    buildMs: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  }),
);
const decode = Schema.decodeUnknownEffect(receiptSchema);
const encode = Schema.encodeEffect(receiptSchema);

export const simulatorNamespace = "bottega-ios-simulator-v1";

// A byte digest alone cannot detect a lost executable bit.
const appDigest = Effect.fn("simulatorAppDigest")(function* (app: string, hash: Hash) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  if ((yield* fs.lstat(app)).type !== "Directory") return null;
  const executable = yield* fs.lstat(path.join(app, "BottegaDev"));
  const plist = yield* fs.lstat(path.join(app, "Info.plist"));
  if (
    executable.type !== "File" ||
    (executable.mode & 0o111) === 0 ||
    !executable.size ||
    plist.type !== "File" ||
    !plist.size
  )
    return null;
  return yield* hash(app);
});

export const verifySimulatorArtifact = Effect.fn("verifySimulatorArtifact")(function* (
  directory: string,
  key: string,
  hash: Hash,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const file = path.join(directory, "BottegaDev.app");
  const receipt = path.join(directory, "build.json");
  if (
    (yield* fs.lstat(directory)).type !== "Directory" ||
    (yield* fs.lstat(receipt)).type !== "File"
  )
    return null;
  const manifest = yield* decode(yield* fs.readFileString(receipt));
  if (manifest.key !== key || (yield* appDigest(file, hash)) !== manifest.digest) return null;
  return {
    directory,
    file,
    source: "local" as const,
    buildMs: manifest.buildMs,
    digest: manifest.digest,
  };
});

export const simulatorArtifact = Effect.fn("simulatorArtifact")(function* <E, R>(
  root: string,
  key: string,
  hash: Hash,
  build: (directory: string) => Effect.Effect<void, E, R>,
  prune: (
    parent: string,
    keep: string,
  ) => Effect.Effect<void, never, FileSystem.FileSystem | Path.Path>,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const parent = path.join(root, simulatorNamespace);
  const directory = path.join(parent, key);
  const file = path.join(directory, "BottegaDev.app");
  const metadata = "build.json";
  const verify = verifySimulatorArtifact(directory, key, hash);
  yield* fs.makeDirectory(parent, { recursive: true });
  if ((yield* fs.lstat(parent)).type !== "Directory")
    return yield* new InvalidSimulatorApp({
      message: "Expected a dedicated simulator cache directory.",
    });
  const existing = yield* fs.exists(directory);
  if (existing) {
    const cached = yield* verify.pipe(
      Effect.catchTags({ SchemaError: () => Effect.succeed(null) }),
      Effect.catchIf(
        (error) => error.reason._tag === "NotFound",
        () => Effect.succeed(null),
      ),
    );
    if (cached) {
      const now = (yield* Clock.currentTimeMillis) / 1000;
      yield* fs.utimes(directory, now, now);
      yield* Console.error(`Using verified iOS simulator client ${key}.`);
      return cached;
    }
  }
  const temporary = yield* fs.makeTempDirectoryScoped({ directory: parent, prefix: ".build-" });
  if (existing) {
    yield* Console.error(`Discarding invalid iOS simulator client ${key}.`);
    yield* fs.rename(directory, path.join(temporary, "invalid"));
  }
  const staged = path.join(temporary, "client");
  const started = yield* Clock.currentTimeMillis;
  yield* build(staged);
  const buildMs = (yield* Clock.currentTimeMillis) - started;
  const digest = yield* appDigest(path.join(staged, "BottegaDev.app"), hash);
  if (!digest) return yield* new InvalidSimulatorApp({ message: "Incomplete simulator app." });
  yield* fs.writeFileString(path.join(staged, metadata), yield* encode({ key, digest, buildMs }));
  // A single rename publishes the app and receipt together. Only use a concurrent winner after verification.
  const published = yield* fs.rename(staged, directory).pipe(
    Effect.as(true),
    Effect.catchIf(
      (error) => error.reason._tag === "AlreadyExists" || error.reason._tag === "DirectoryNotEmpty",
      () => Effect.succeed(false),
    ),
  );
  if (!published) {
    const winner = yield* verify;
    if (winner) return winner;
    return yield* new InvalidSimulatorApp({
      message: "Concurrent simulator build failed verification.",
    });
  }
  yield* prune(parent, key);
  return { directory, file, source: "build" as const, buildMs: 0 };
}, Effect.scoped);

/** A release always uses the local Xcode build, with no cloud fallback. */
export const simulatorProfile = Effect.fn("simulatorProfile")(function* (
  host: SimulatorHost,
  home: string,
  platform: NativePlatform,
) {
  if (platform !== "ios") return null;
  const env = yield* HostProcess.Environment;
  const root = env.BOTTEGA_IOS_SIMULATOR_CACHE_DIR;
  if (root === undefined) return null;
  const { NativeClientError, command } = host;
  if (!(yield* Path.Path).isAbsolute(root))
    return yield* new NativeClientError({
      message: "BOTTEGA_IOS_SIMULATOR_CACHE_DIR must be an absolute path.",
    });
  if ((yield* host.nativeBuildMode(home)).mode === "remote" || !(yield* host.hasXcode))
    return yield* new NativeClientError({
      message:
        "The simulator cache requires local builds with Xcode. No cloud build was requested.",
    });
  const mobile = (yield* host.roots).mobile;
  const currentInputs = Effect.gen(function* () {
    return yield* simulatorInputs(mobile, host.hashBundle, {
      xcode: yield* command("xcrun", ["xcodebuild", "-version"]),
      sdk: yield* command("xcrun", ["--sdk", "iphonesimulator", "--show-sdk-build-version"]),
      pods: yield* command("pod", ["--version"]),
    });
  });
  const inputs = yield* currentInputs;
  const resolve = Effect.fn("resolveSimulatorClient")(function* (fingerprint: string) {
    const key = yield* host.digest(yield* encodeInputs([fingerprint, inputs]));
    return yield* simulatorArtifact(
      root,
      key,
      host.hashBundle,
      Effect.fn(function* (target: string) {
        yield* host.build("ios", null, target, fingerprint, true);
        if ((yield* currentInputs) !== inputs)
          return yield* new NativeClientError({
            message: "Simulator inputs changed during the build.",
          });
      }),
      // Release attempts must not evict the last accepted client before publication.
      (parent, keep) => (env.BOTTEGA_M7_REPORT_DIR ? Effect.void : host.prune(parent, keep, true)),
    ).pipe(
      Effect.mapError((cause) => new NativeClientError({ message: host.describe(cause), cause })),
    );
  });
  return { inputs, resolve };
});
