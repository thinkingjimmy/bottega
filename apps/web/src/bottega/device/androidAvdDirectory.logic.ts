/**
 * [INPUT]: Saved localAndroidAvdDirectory setting for one environment and inspection results from the host.
 * [OUTPUT]: Pure path normalization, browse-start resolution, option-selection, save-value, and validation helpers for Android AVD directory settings.
 * [POS]: Logic module backing BottegaAndroidAvdDirectoryDialog and DeviceSourcesSettings.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  ensureBrowseDirectoryPath,
  getBrowseParentPath,
  isFilesystemBrowseQuery,
} from "@t3tools/client-runtime/state/projects";
import type { DeviceInspectAndroidAvdDirectoryResult } from "@t3tools/contracts/bottega";

export type AndroidAvdDirectoryOptionId = "env" | "default" | "custom";

export function normalizeCustomAndroidAvdPath(rawPath: string): string {
  const trimmed = rawPath.trim();
  if (trimmed.length === 0) return "";
  if (/^\/+$/.test(trimmed)) return "/";
  if (/^[a-zA-Z]:[\\/]+$/.test(trimmed)) return `${trimmed.slice(0, 2)}${trimmed[2]}`;
  return trimmed.replace(/[\\/]+$/, "");
}

export function resolveInitialAndroidAvdBrowsePath(
  customDraft: string,
  inspection: DeviceInspectAndroidAvdDirectoryResult | null,
  platform: string,
): string {
  const trimmed = customDraft.trim();
  if (trimmed.length > 0 && isFilesystemBrowseQuery(trimmed, platform)) {
    return ensureBrowseDirectoryPath(trimmed);
  }
  const defaultChoice = inspection?.choices.find((choice) => choice.id === "default");
  if (defaultChoice) {
    // Default AVD path is `<home>/.android/avd`; start at `<home>/` so users can also step up to `/Volumes`, etc.
    const dotAndroid = getBrowseParentPath(defaultChoice.path);
    const home = dotAndroid ? getBrowseParentPath(dotAndroid) : null;
    if (home) return home;
    if (dotAndroid) return dotAndroid;
  }
  return "~/";
}

export function resolveInitialAndroidAvdSelection(
  savedValue: string,
  inspection: DeviceInspectAndroidAvdDirectoryResult | null,
): { readonly selection: AndroidAvdDirectoryOptionId; readonly customDraft: string } {
  const trimmed = savedValue.trim();
  if (trimmed === "") {
    if (inspection?.emptyInheritsEnv && inspection.choices.some((choice) => choice.id === "env")) {
      return { selection: "env", customDraft: "" };
    }
    return { selection: "default", customDraft: "" };
  }
  const matchingChoice = inspection?.choices.find((choice) => choice.path === trimmed);
  if (matchingChoice) {
    return { selection: matchingChoice.id, customDraft: "" };
  }
  return { selection: "custom", customDraft: trimmed };
}

export function resolveAndroidAvdSaveValue(
  selection: AndroidAvdDirectoryOptionId,
  customDraft: string,
  inspection: DeviceInspectAndroidAvdDirectoryResult | null,
): string {
  if (selection === "env") {
    return "";
  }
  if (selection === "default") {
    if (inspection?.emptyInheritsEnv) {
      const defaultChoice = inspection.choices.find((choice) => choice.id === "default");
      if (defaultChoice) {
        return defaultChoice.path;
      }
    }
    return "";
  }
  return normalizeCustomAndroidAvdPath(customDraft);
}

export function canSaveAndroidAvdDirectory(params: {
  readonly savedValue: string;
  readonly selection: AndroidAvdDirectoryOptionId;
  readonly customDraft: string;
  readonly inspection: DeviceInspectAndroidAvdDirectoryResult | null;
  readonly customInspection: DeviceInspectAndroidAvdDirectoryResult["inspected"] | undefined;
  readonly customInspectError: string | null;
  readonly canInspect: boolean;
  readonly inspectingCustom: boolean;
  readonly busy: boolean;
}): boolean {
  if (params.busy) return false;
  const nextValue = resolveAndroidAvdSaveValue(
    params.selection,
    params.customDraft,
    params.inspection,
  );
  // Persisting any non-empty directory validates host paths on the server and requires filesystem read access.
  if (!params.canInspect && nextValue.length > 0) {
    return false;
  }
  if (params.selection === "custom") {
    const normalized = normalizeCustomAndroidAvdPath(params.customDraft);
    if (normalized.length === 0) return false;
    if (params.inspectingCustom) return false;
    if (params.customInspectError !== null) return false;
    if (!params.customInspection || params.customInspection.inputPath !== normalized) {
      return false;
    }
    if (params.customInspection.error !== undefined) return false;
  }
  const normalizedSaved = normalizeCustomAndroidAvdPath(params.savedValue);
  if (nextValue === normalizedSaved) {
    return false;
  }
  return true;
}
