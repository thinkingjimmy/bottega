# Bottega Mobile

[Mobile Apps](./src/features/apps/) includes the native project home, App screen, and SDK bridge.
[Browser previews](./src/features/browser/ThreadBrowserFloat.tsx) connect native controls to a thread's live browser.

[LaunchSplash](./src/features/launch/LaunchSplash.tsx) manages the handoff from the native splash screen to the first app frame. [Android launch artwork](./assets/android-launch/) supplies its assets.
[MCP sign-in notices](./src/features/threads/mcp-sign-in/McpSignInNotice.tsx) keep login and diagnostic disclosure separate in the thread feed.
[Thread notices](./src/features/threads/notices/ThreadNotice.tsx) share status labels and full-width diagnostics.
[Slash menu](./src/features/threads/slashMenu/ComposerSlashMenu.tsx) opens native command categories above the composer.

The [thread feed](./src/lib/threadActivity.ts) groups completed compactions with turn details and keeps standalone compaction results visible. Its work log uses muted labels and regular weight for standalone thought headings.
The [model switch row](./src/features/threads/thread-handoff-row.tsx) displays a provider icon beside each label in the [context divider](./src/features/threads/thread-context-divider.tsx).

The [mobile workspace](./src/features/apps/workspace/) shares thread-list, composer, and inspector
styles across Android and iOS. Wide windows show the thread list beside the conversation.
[Workspace navigation](./src/features/layout/workspace/workspace-tab-navigation.ts) opens Environments
beside the Settings list when the window has room for both.
The [Settings list](./src/features/settings/SettingsRouteScreen.tsx) follows the desktop group order.
Open [Usage](./src/features/usage/UsageRouteScreen.tsx) under Agents to view costs, tokens, and limits.
The [thread inspector](./src/features/apps/workspace/inspector/) opens beside the chat in wide windows and uses a sheet in compact windows.

[First environment setup](./src/features/connection/onboarding/README.md) covers the full-screen connection flow.

## Quickstart

> [!NOTE]
> Uses native modules so using Expo Go is not supported. You need to use the Expo Dev Client.

This app has three variants:

- `development`: Expo dev client, installable side-by-side as `Bottega Dev`
- `preview`: persistent internal preview build, installable side-by-side as `Bottega Preview`
- `production`: store/release build as `Bottega`

Run commands from `apps/mobile`.

Bottega Connect is optional and disabled in a fresh clone. Public configuration belongs in the
repository-root `.env` or `.env.local`, not an `apps/mobile/.env` file. See
[`../../.env.example`](../../.env.example).

## Development

For simulator, emulator, or Android phone development, boot or connect a device, then install the
native client that matches this checkout before starting Metro:

```bash
vp run mobile:install ios [simulator-udid]
# Or: vp run mobile:install android [emulator-or-phone-serial]
vp run dev:client
```

The device argument can be omitted when exactly one device is booted or connected. The helper
compares this checkout's Expo fingerprint and the installed binary with its last install record,
and reuses a matching client. Otherwise it installs the build for that fingerprint from
`~/.cache/t3code/native-clients/artifacts`, then the shared task cache, and builds only when
neither has it. A build runs in the `Mobile Dev Client` workflow (Blacksmith runners with warm
Gradle and ccache state, and a macOS runner for iOS) when `gh` may dispatch workflows on
`pingdotgg/t3code` and HEAD is pushed; the helper waits for the client in the shared cache.
Otherwise, or when HEAD lacks your native edits or `T3_NATIVE_CLIENT_BUILD=local` is set, it builds
on this machine. Main's client is built there on every native change, so most checkouts hit. One iOS simulator build serves every iPhone and iPad simulator, and one APK per
ABI (x86_64 or arm64-v8a) serves every emulator and phone of that ABI. Build output goes to the
log file it prints (`T3_NATIVE_CLIENT_VERBOSE=1` streams it instead). Bottega configures no shared
cache (the repository has no `.task-cache.json`), so the helper uses the local artifacts or builds
on this machine. Physical iPhones still use `vp run ios:dev`.

A machine that must never build native clients (one short on memory, or shared with other work)
can make this helper remote-only: create an empty `~/.config/t3-task-cache/remote-only` file, or set
`T3_NATIVE_CLIENT_BUILD=remote`. The file wins over `T3_NATIVE_CLIENT_BUILD=local`, and a file the
helper cannot check counts as present. It still uses installed clients, local and shared cache hits,
and Blacksmith builds (which need the task-cache login and a `gh` that may dispatch the workflow).
When those miss, it fails with the next steps instead of building here or on EAS. Running
`vp run android:dev`, `expo run`, or `./gradlew` directly is not affected.

`--session <name>` installs into an agent-device session opened elsewhere, such as a device pool
or a cloud simulator, instead of a local device: `vp run mobile:install android --session pool-1
--metro http://<this-machine>:8081`. Android defaults to x86_64. Use `--abi arm64-v8a` for ARM.
With a `ci-reader` login, the session host can download the client directly from the shared cache.
If that login is missing or the download fails, the helper resolves the client as for a local
install and sends it to the device. The writer token stays on the caller's machine.
Use `--prepare` to resolve the client before starting a device lease.

For a read-only decision, run `node ../../scripts/mobile-native-client.ts check <ios|android>
[device]`: exit 0 means compatible, 2 means an install is needed, and 1 means an operational error.
An externally installed client is unverified until the helper installs it once.

Start Metro for an already verified dev client:

```bash
vp run dev:client
```

Metro keeps its transform cache between ordinary starts. If the cache itself is causing stale or
invalid output, clear it for one development-client start:

```bash
vp run dev:client:reset
```

Run that reset once after installing or changing the Uniwind dependency patch. Cached transforms
can otherwise reference its previous pnpm package path. Ordinary Metro starts still keep the cache.

Component edits use Fast Refresh. See [mobile development lifecycle](../../docs/internals/mobile-development.md)
before changing runtime ownership or refresh behavior.

Build and run the local iOS dev client:

```bash
vp run ios:dev
```

After changing a native dependency patch, rerun CocoaPods before rebuilding an existing iOS
project. pnpm gives each patch hash a new package path; Pods can otherwise keep compiling the
previous directory.

If your Xcode account only has a Personal Team, use a bundle identifier you control and opt into the
reduced-capability local build. Personal Team builds omit the widget and share extensions, push
entitlement, and native Sign in with Apple entitlement; builds without this opt-in are unchanged.

```bash
T3CODE_IOS_PERSONAL_TEAM=1 \
T3CODE_IOS_PERSONAL_TEAM_BUNDLE_ID=com.example.t3code.dev \
vp run ios:dev
```

Build and install a self-contained Release app that does not need Metro:

```bash
vp run ios:release
```

The Personal Team equivalent also needs a unique bundle identifier:

```bash
T3CODE_IOS_PERSONAL_TEAM=1 \
T3CODE_IOS_PERSONAL_TEAM_BUNDLE_ID=com.example.t3code \
vp run ios:release
```

Build and run the local iOS preview app:

```bash
vp run ios:preview
```

Inspect the resolved Expo config for a variant:

```bash
vp run config:dev
vp run config:preview
```

Run static checks for mobile native code:

```bash
node ../../scripts/mobile-native-static-check.ts
```

The native lint task runs SwiftLint for Swift plus ktlint and detekt for Kotlin. Missing native tools are reported as warnings and skipped locally. CI installs the default toolset from `apps/mobile/Brewfile` before running the native checks.

## EAS Builds

The Expo project is `@getbottega/bottega-mobile`. Every stable desktop release starts [external TestFlight delivery](../../docs/operations/release.md#automatic-testflight) from its tag. For additional packages, run **Bottega Mobile Build** on `main` in GitHub Actions. Select `android` to build only the AAB. The manual workflow builds the [latest published desktop tag](../../docs/operations/release.md#mobile-versions-and-store-builds) with the same visible version and independent iOS and Android build numbers. The workflow needs the repository `EXPO_TOKEN` secret and signing credentials in EAS. Production uses the `app.getbottega.mobile` identifier on both platforms. Builds wait for EAS to finish and are available in the Expo project.

From this directory, `vp run eas:ios:prod`, `vp run eas:android:prod` and `vp run eas:prod` use the same release script. Sign in with `gh` and `eas` first. Local edits stay out of the build.

The first installable Bottega release follows the production relay privacy deployment. Verify signed App Links and check the native bundle contains no `expo-observe` module before distribution. Expo updates are disabled. All variants derive their Expo runtime version from the app version so EAS-injected files do not change it. The local dev-client installer fingerprints native dependencies separately when it checks whether an installed client matches the checkout.

For preview or production EAS environments, set `T3CODE_CLERK_PUBLISHABLE_KEY`,
`T3CODE_CLERK_JWT_TEMPLATE`, and `T3CODE_RELAY_URL`
as EAS environment variables. Expo config maps the canonical values into the mobile build.

Create a PR preview dev-client build manually:

```bash
vp run eas:ios:preview:dev
```

Create a cloud dev-client build:

```bash
vp run eas:ios:dev
```

Create a persistent preview build:

```bash
vp run eas:ios:preview
```

Android equivalents:

```bash
vp run eas:android:dev
vp run eas:android:preview:dev
vp run eas:android:preview
```

The thread status row and its details sheet show commands from earlier turns. On a host that supports Codex terminal control, Stop ends the listed commands while the foreground reply or question stays open.

[PROTOCOL]: Update this header when making changes.
