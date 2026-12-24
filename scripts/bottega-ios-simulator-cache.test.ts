/**
 * [INPUT]: Isolated build homes, native resources and local simulator app fixtures.
 * [OUTPUT]: Regression checks for cache eligibility, invalidation, integrity and atomic publication.
 * [POS]: Release simulator cache tests without a live simulator or cloud submission.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as FetchHttpClient from "effect/http/FetchHttpClient";

import { simulatorArtifact, simulatorInputs } from "./bottega-ios-simulator-cache.ts";
import { hashBundle, resolveArtifact } from "./mobile-native-client.ts";

const isolatedHome = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const home = yield* fs.makeTempDirectoryScoped();
  return { fs, path, home };
});

const simulatorFixture = Effect.gen(function* () {
  const { fs, path, home: root } = yield* isolatedHome;
  const build = (value: string) =>
    Effect.fn(function* (target: string) {
      const file = path.join(target, "BottegaDev.app");
      yield* fs.makeDirectory(file, { recursive: true });
      yield* fs.writeFileString(path.join(file, "BottegaDev"), value, { mode: 0o755 });
      yield* fs.writeFileString(path.join(file, "Info.plist"), value);
    });
  const resolve = (builder = build("clean")) =>
    simulatorArtifact(root, "a".repeat(64), hashBundle, builder, () => Effect.void);
  return { fs, path, root, resolve, build };
});

it.layer(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, FetchHttpClient.layer))(
  "local iOS simulator cache",
  (it) => {
    it.effect("rejects a relative path, a remote-only host and a host without Xcode", () =>
      Effect.gen(function* () {
        const { home, fs, path } = yield* isolatedHome;
        const fingerprint = "b".repeat(40);
        const cached = path.join(
          home,
          ".cache/t3code/native-clients/artifacts/ios/development",
          fingerprint,
          "BottegaDev.app",
        );
        yield* fs.makeDirectory(cached, { recursive: true });
        const rejection = (root: string, platform: NodeJS.Platform) =>
          resolveArtifact(home, "ios", null, fingerprint).pipe(
            Effect.provideService(HostProcess.Environment, {
              HOME: home,
              PATH: "",
              BOTTEGA_IOS_SIMULATOR_CACHE_DIR: root,
            }),
            Effect.provideService(HostProcess.Platform, platform),
            Effect.flip,
          );
        assert.include((yield* rejection("relative", "darwin")).message, "absolute");
        assert.include((yield* rejection(home, "linux")).message, "Xcode");
        yield* fs.makeDirectory(path.join(home, ".config/t3-task-cache"), { recursive: true });
        yield* fs.writeFileString(path.join(home, ".config/t3-task-cache/remote-only"), "");
        assert.include((yield* rejection(home, "darwin")).message, "Xcode");
      }),
    );

    it.effect("distinguishes toolchains, native edits and build flags while ignoring HOME", () =>
      Effect.gen(function* () {
        const { fs, path, home: root } = yield* isolatedHome;
        const home = path.join(root, "apps/mobile");
        for (const dir of ["assets/widget", "src/widgets", "../../assets/dev"]) {
          yield* fs.makeDirectory(path.join(home, dir), { recursive: true });
        }
        const theme = path.join(home, "clerk-theme.json");
        yield* fs.writeFileString(theme, "{}");
        const tools = { xcode: "26.1", sdk: "23A", pods: "1.16" };
        const inputs = (env: Record<string, string> = {}, overrides = {}) =>
          simulatorInputs(home, hashBundle, { ...tools, ...overrides }).pipe(
            Effect.provideService(HostProcess.Environment, env),
          );
        yield* fs.makeDirectory(path.join(home, "modules"));
        yield* fs.makeDirectory(path.join(home, "plugins"));
        const module = path.join(home, "modules", "Control.swift");
        yield* fs.writeFileString(module, "struct Control {}");
        const original = yield* inputs();
        assert.strictEqual(yield* inputs({ HOME: "/another-home" }), original);
        assert.notStrictEqual(yield* inputs({ RCT_NEW_ARCH_ENABLED: "0" }), original);
        assert.notStrictEqual(yield* inputs({}, { xcode: "26.2" }), original);
        assert.notStrictEqual(yield* inputs({}, { sdk: "23B" }), original);
        yield* fs.writeFileString(path.join(home, "assets/widget/T3Mark.svg"), "<svg />");
        const widget = yield* inputs();
        assert.notStrictEqual(widget, original);
        yield* fs.writeFileString(theme, '{"theme":"dark"}');
        const themed = yield* inputs();
        assert.notStrictEqual(themed, widget);
        yield* fs.writeFileString(module, "struct Changed {}");
        assert.notStrictEqual(yield* inputs(), themed);
      }),
    );

    it.effect(
      "reuses verified apps across homes and rebuilds on missing receipts or broken contents",
      () =>
        Effect.gen(function* () {
          const { fs, path, resolve } = yield* simulatorFixture;
          const first = yield* resolve();
          assert.strictEqual(first.source, "build");
          const { home } = yield* isolatedHome;
          const hit = yield* resolve().pipe(
            Effect.provideService(HostProcess.Environment, { HOME: home }),
          );
          assert.strictEqual(hit.source, "local");
          for (const damage of [
            fs.remove(path.join(hit.directory, "build.json")),
            fs.writeFileString(path.join(hit.directory, "build.json"), "{}"),
            fs.writeFileString(path.join(hit.directory, "build.json"), "{"),
            fs.writeFileString(path.join(hit.file, "Info.plist"), "changed"),
            fs.chmod(path.join(hit.file, "BottegaDev"), 0o644),
          ]) {
            yield* damage;
            assert.strictEqual((yield* resolve()).source, "build");
          }
        }),
    );

    it.effect("does not follow a redirected cache namespace into another directory", () =>
      Effect.gen(function* () {
        const { fs, path, root, resolve } = yield* simulatorFixture;
        const external = yield* fs.makeTempDirectoryScoped();
        yield* fs.symlink(external, path.join(root, "bottega-ios-simulator-v1"));
        const failure = yield* resolve().pipe(Effect.flip);
        assert.include(failure.message, "directory");
        assert.deepStrictEqual(yield* fs.readDirectory(external), []);
      }),
    );

    it.effect("publishes one complete app when another builder finishes first", () =>
      Effect.gen(function* () {
        const { fs, path, root, resolve, build } = yield* simulatorFixture;
        const result = yield* simulatorArtifact(
          root,
          "a".repeat(64),
          hashBundle,
          Effect.fn(function* (target: string) {
            yield* build("late")(target);
            yield* resolve(build("early"));
          }),
          () => Effect.void,
        );
        for (const name of ["BottegaDev", "Info.plist"]) {
          assert.strictEqual(yield* fs.readFileString(path.join(result.file, name)), "early");
        }
        assert.strictEqual((yield* resolve()).source, "local");
      }),
    );
  },
);
