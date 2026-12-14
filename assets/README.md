# Brand icons

> L2 | Parent: [Repository README](../README.md)

- `dev/app-icon.icon`, `nightly/app-icon.icon`, and `prod/app-icon.icon`: Icon Composer source projects for the three channels.
- `prod/logo.svg`: Monochrome Bottega mark used for documentation and native chrome.
- `prod/wordmark.svg`: Horizontal brush wordmark. Its translucent brush stays lighter than the lettering when a client applies the mask.
- PNG and ICO files: Tracked assets for the desktop, mobile, and Web clients.

Run `pnpm run icons:export` to regenerate the iOS, macOS, Linux, Windows, Web, widget, website, and sidebar assets. The exporter places the native macOS artwork inside the 824px safe area and copies the development Web icons to `apps/web/public`. Run `pnpm run icons:check` to compare the tracked icons to the source.

The export uses Icon Composer 2 or later on macOS for the platform masks. The native `.icon` bundles layer `Assets/b.svg` over `Assets/brush.svg` on a channel vertical gradient for iOS Liquid Glass; the flat exporter composites those layers over the matching `Assets/sky.png` gradient for macOS, Linux, Windows, Web, website, and mobile fallback assets (keeping `*-ios-1024.png` as a full-bleed opaque square for mobile stores and launchers while desktop and Web renditions keep the rounded mask). Set `ICON_COMPOSER_TOOL` to the path of `ictool` if it is outside a standard Xcode installation.

Run `pnpm run icons:export:android` to regenerate the adaptive launcher, notification, and system splash resources in `apps/mobile/assets`. The Android launcher composites `Assets/brush.svg` and `Assets/b.svg` over the channel gradient in `Assets/sky.png`, while keeping the Material You monochrome icon at 44dp. Android applies the launcher mask.

[PROTOCOL]: Update this header when making changes.
