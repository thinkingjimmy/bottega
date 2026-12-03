/**
 * [INPUT]: The built-in developer App entry IDs.
 * [OUTPUT]: Typed PR and Issue settings paths for App links and search.
 * [POS]: The route addresses shared by the App directory and settings navigation.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { DevEntry } from "../directorySettings";

export const developerAppSettingsPaths = {
  "pull-requests": "/apps/catalog/pull-requests/settings",
  issues: "/apps/catalog/issues/settings",
} as const satisfies Record<DevEntry, string>;

export type DeveloperAppSettingsPath = (typeof developerAppSettingsPaths)[DevEntry];
