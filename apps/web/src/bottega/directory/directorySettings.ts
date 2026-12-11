/**
 * [INPUT]: Client storage, the developer App routes, and their saved list preferences.
 * [OUTPUT]: Developer App entry IDs, list and settings links, and client-local sidebar preferences.
 * [POS]: Shared by the App directory, listings, and pinned developer App rows.
 * [PROTOCOL]: Update this header when making changes.
 */

import { linkOptions } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { readIssueListPreferences } from "~/components/issue/issueListPreferences";
import { readPullRequestListPreferences } from "~/components/pullRequest/pullRequestListPreferences";
import { useLocalStorage } from "~/hooks/useLocalStorage";
import { developerAppSettingsPaths } from "./settings/paths";

export const DEVELOPER_APP_ENTRIES = ["pull-requests", "issues"] as const;
export type DevEntry = (typeof DEVELOPER_APP_ENTRIES)[number];
export type DirectorySidebarEntry = "space" | DevEntry;

export const developerAppLinks = {
  "pull-requests": linkOptions({
    to: "/pull-requests",
    search: () => readPullRequestListPreferences(),
  }),
  issues: linkOptions({ to: "/issues", search: readIssueListPreferences }),
};

export const developerAppSettingsLinks = {
  "pull-requests": linkOptions({
    to: developerAppSettingsPaths["pull-requests"],
  }),
  issues: linkOptions({ to: developerAppSettingsPaths.issues }),
};

export function useDirectorySidebarEntry(entry: DirectorySidebarEntry) {
  return useLocalStorage(`bottega.directory.${entry}`, false, Schema.Boolean);
}
