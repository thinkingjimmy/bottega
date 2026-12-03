# Brand icons

> L2 | Parent: [Repository README](../README.md)

- `dev/app-icon.icon`, `nightly/app-icon.icon`, and `prod/app-icon.icon`: Icon Composer source projects for the three channels.
- `prod/logo.svg`: Monochrome Bottega mark used for documentation and native chrome.
- PNG and ICO files: Tracked assets for the desktop, mobile, and Web clients.

Run `pnpm run icons:export` to regenerate the iOS, macOS, Linux, Windows, and Web icons. The exporter places the native macOS artwork inside the 824px safe area and copies the development Web icons to `apps/web/public`. Run `pnpm run icons:check` to compare the tracked icons to the source.

The export uses Icon Composer 2 or later on macOS. Set `ICON_COMPOSER_TOOL` to the path of `ictool` if it is outside a standard Xcode installation.

Run `pnpm run icons:export:android` to regenerate the adaptive launcher, notification, and system splash resources in `apps/mobile/assets`. The Android launcher uses the same Icon Composer mark and sky layers as the matching Mac build. The launcher applies the Android mask.

[PROTOCOL]: Update this header when making changes.
