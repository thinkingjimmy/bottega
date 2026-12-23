/**
 * [INPUT]: Desktop update state, router pathname, persisted dismissed version, desktop bridge availability, and localized message resolver.
 * [OUTPUT]: Pure model selection and dismissal storage key for the Apple Silicon Rosetta warning toast.
 * [POS]: Decides when Bottega's bottom-right toast slot should warn about an Intel build running on Apple Silicon and which update action to offer.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { DesktopUpdateState } from "@t3tools/contracts/ipc";

import {
  getArm64IntelBuildWarningDescription,
  getDesktopUpdateDownloadedVersion,
  resolveDesktopUpdateButtonAction,
  shouldShowArm64IntelBuildWarning,
} from "~/components/desktopUpdate.logic";
import { mSource } from "gt-react";
import type { MessageResolver } from "~/i18n/messages";

export const ARM64_INTEL_WARNING_DISMISSED_VERSION_KEY =
  "bottega:arm64-intel-warning-dismissed-version";

export type DesktopArchitectureToastActionKind = "download" | "install" | null;

export interface DesktopArchitectureToastModel {
  readonly version: string;
  readonly description: string;
  readonly actionKind: DesktopArchitectureToastActionKind;
  readonly downloadedVersion: string | null;
  readonly renderedKey: string;
}

export function resolveDesktopArchitectureToastModel(input: {
  readonly state: DesktopUpdateState | null;
  readonly pathname: string;
  readonly dismissedVersion: string | null;
  readonly hasDesktopBridge: boolean;
  readonly resolve?: MessageResolver;
}): DesktopArchitectureToastModel | null {
  const { state, pathname, dismissedVersion, hasDesktopBridge } = input;
  if (!state || !shouldShowArm64IntelBuildWarning(state)) {
    return null;
  }
  if (pathname === "/welcome") {
    return null;
  }
  if (dismissedVersion !== null && dismissedVersion === state.currentVersion) {
    return null;
  }

  const resolve = input.resolve ?? mSource;
  const description = getArm64IntelBuildWarningDescription(state, resolve);
  const buttonAction = resolveDesktopUpdateButtonAction(state);
  const actionKind: DesktopArchitectureToastActionKind =
    !hasDesktopBridge || state.status === "downloading" || buttonAction === "none"
      ? null
      : buttonAction;
  const downloadedVersion =
    actionKind === "install" ? getDesktopUpdateDownloadedVersion(state) : null;
  const renderedKey = [
    state.currentVersion,
    description,
    actionKind ?? "none",
    downloadedVersion ?? "",
  ].join("\0");

  return {
    version: state.currentVersion,
    description,
    actionKind,
    downloadedVersion,
    renderedKey,
  };
}
