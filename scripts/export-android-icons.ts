#!/usr/bin/env node

/**
 * [INPUT]: Icon Composer layers, the shared Bottega mark, and Android launch colors.
 * [OUTPUT]: Adaptive launcher, notification, and system splash resources for Android.
 * [POS]: Regenerates the assets consumed by the mobile Expo config.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import {
  BOTTEGA_ANDROID_LAUNCH,
  BOTTEGA_MARK_PATH,
  BOTTEGA_MARK_VIEWBOX,
} from "@t3tools/shared/bottega/mark";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import sharp from "sharp";

type IconVariant = "dev" | "nightly" | "prod";

const ADAPTIVE_CANVAS = 432;
// bottega: Match the Mac icon's proportions in Android's central 72dp viewport.
const ADAPTIVE_VIEWPORT = 288;
const LAUNCHER_MARK_FRACTION = (0.46 * ADAPTIVE_VIEWPORT) / ADAPTIVE_CANVAS;
const NOTIFICATION_MARK_FRACTION = 0.42;
const SPLASH_CANVAS = 288;
const TEXT = { x: 34, y: 27, width: 60, height: 74 };
const SVG_DENSITY = 300;
const OUTPUT_DIRECTORY = "apps/mobile/assets";

export class AndroidIconRenderError extends Schema.TaggedError<AndroidIconRenderError>()(
  "AndroidIconRenderError",
  { layer: Schema.String, cause: Schema.Defect() },
) {}

const wordmarkTransform = (size: number, fraction: number) => {
  const scale = (size * fraction) / TEXT.width;
  const tx = (size - TEXT.width * scale) / 2 - TEXT.x * scale;
  const ty = (size - TEXT.height * scale) / 2 - TEXT.y * scale;
  return `translate(${tx.toFixed(3)} ${ty.toFixed(3)}) scale(${scale.toFixed(4)})`;
};

const canvasSvg = (size: number, inner: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" fill="none">${inner}</svg>`;

const rasterize = (layer: string, svg: string, width: number, height = width) =>
  Effect.tryPromise({
    try: () =>
      sharp(Buffer.from(svg), { density: SVG_DENSITY }).resize(width, height).png().toBuffer(),
    catch: (cause) => new AndroidIconRenderError({ layer, cause }),
  });

const readLayerSource = Effect.fn("androidIcons.readLayerSource")(function* (
  repositoryRoot: string,
  variant: IconVariant,
  file: string,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  return yield* fs.readFileString(
    path.join(repositoryRoot, "assets", variant, "app-icon.icon", "Assets", file),
  );
});

const renderForeground = Effect.fn("androidIcons.renderForeground")(function* (
  repositoryRoot: string,
  variant: IconVariant,
) {
  const text = yield* readLayerSource(repositoryRoot, variant, "text.svg");
  const paths = text.match(/<path[^>]*\/>/g) ?? [];
  return yield* rasterize(
    `${variant}-foreground`,
    canvasSvg(
      ADAPTIVE_CANVAS,
      `<g transform="${wordmarkTransform(ADAPTIVE_CANVAS, LAUNCHER_MARK_FRACTION)}">${paths.join("")}</g>`,
    ),
    ADAPTIVE_CANVAS,
  );
});

const renderMonochrome = Effect.fn("androidIcons.renderMonochrome")(function* (
  repositoryRoot: string,
  size: number,
  fraction: number,
) {
  const logo = yield* readLayerSource(repositoryRoot, "prod", "text.svg");
  const body = logo.match(/<path[^>]*\/>/)?.[0] ?? "";
  const mark = body.replace(/fill="[^"]+"/, 'fill="#ffffff"');
  return yield* rasterize(
    "monochrome",
    canvasSvg(size, `<g transform="${wordmarkTransform(size, fraction)}">${mark}</g>`),
    size,
  );
});

// bottega: Preserve the Mac artwork inside the mask and extend it into the parallax area.
const renderBackground = Effect.fn("androidIcons.renderBackground")(function* (
  repositoryRoot: string,
  variant: IconVariant,
) {
  const path = yield* Path.Path;
  const skyPath = path.join(
    repositoryRoot,
    "assets",
    variant,
    "app-icon.icon",
    "Assets",
    "sky.png",
  );
  const bleed = (ADAPTIVE_CANVAS - ADAPTIVE_VIEWPORT) / 2;
  return yield* Effect.tryPromise({
    try: () =>
      sharp(skyPath)
        .resize(ADAPTIVE_VIEWPORT, ADAPTIVE_VIEWPORT)
        .extend({ top: bleed, left: bleed, bottom: bleed, right: bleed, extendWith: "copy" })
        .png()
        .toBuffer(),
    catch: (cause) => new AndroidIconRenderError({ layer: `${variant}-background`, cause }),
  });
});

// bottega: Use the same mark size as LaunchSplash within Android's 288dp drawable.
function renderSplashMark(color: string) {
  const [x, y, width, height] = BOTTEGA_MARK_VIEWBOX.split(" ").map(Number) as [
    number,
    number,
    number,
    number,
  ];
  const scale = BOTTEGA_ANDROID_LAUNCH.markHeight / height;
  const translateX = (SPLASH_CANVAS - width * scale) / 2 - x * scale;
  const translateY = (SPLASH_CANVAS - height * scale) / 2 - y * scale;
  return `<?xml version="1.0" encoding="utf-8"?>
<!--
  [INPUT]: Shared Bottega mark and Android launch colors.
  [OUTPUT]: A centered mark with a transparent background.
  [POS]: Generated by scripts/export-android-icons.ts for Expo SplashScreen.
  [PROTOCOL]: Update this header when making changes.
-->
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="${SPLASH_CANVAS}dp"
    android:height="${SPLASH_CANVAS}dp"
    android:viewportWidth="${SPLASH_CANVAS}"
    android:viewportHeight="${SPLASH_CANVAS}">
  <group android:scaleX="${scale.toFixed(6)}" android:scaleY="${scale.toFixed(6)}"
      android:translateX="${translateX.toFixed(6)}" android:translateY="${translateY.toFixed(6)}">
    <path android:fillColor="${color}" android:fillType="evenOdd"
        android:pathData="${BOTTEGA_MARK_PATH}" />
  </group>
</vector>
`;
}

const exportAndroidIcons = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const repositoryRoot = path.resolve(import.meta.dirname, "..");
  const outputs = [
    ["android-icon-foreground.png", yield* renderForeground(repositoryRoot, "prod")],
    ["android-icon-foreground-dev.png", yield* renderForeground(repositoryRoot, "dev")],
    ["android-icon-foreground-nightly.png", yield* renderForeground(repositoryRoot, "nightly")],
    ["android-icon-background-dev.png", yield* renderBackground(repositoryRoot, "dev")],
    ["android-icon-background-nightly.png", yield* renderBackground(repositoryRoot, "nightly")],
    ["android-icon-background-prod.png", yield* renderBackground(repositoryRoot, "prod")],
    [
      "android-icon-mark.png",
      yield* renderMonochrome(repositoryRoot, ADAPTIVE_CANVAS, LAUNCHER_MARK_FRACTION),
    ],
    [
      "android-notification-icon.png",
      yield* renderMonochrome(repositoryRoot, 96, NOTIFICATION_MARK_FRACTION),
    ],
    [
      "android-launch/mark-light.xml",
      Buffer.from(renderSplashMark(BOTTEGA_ANDROID_LAUNCH.light.mark)),
    ],
    [
      "android-launch/mark-dark.xml",
      Buffer.from(renderSplashMark(BOTTEGA_ANDROID_LAUNCH.dark.mark)),
    ],
  ] as const;
  for (const [name, contents] of outputs) {
    yield* fs.writeFile(path.join(repositoryRoot, OUTPUT_DIRECTORY, name), contents);
    yield* Console.log(`wrote ${OUTPUT_DIRECTORY}/${name}`);
  }
});

if (import.meta.main) {
  exportAndroidIcons.pipe(Effect.provide(NodeServices.layer), NodeRuntime.runMain);
}
