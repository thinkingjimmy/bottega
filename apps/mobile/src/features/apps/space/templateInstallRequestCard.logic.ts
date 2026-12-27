/**
 * [INPUT]: `template_install_request` Orchestration V2 turn items, visibility scope, localized base editor label, and i18n message resolver.
 * [OUTPUT]: Pure presentation models for pending card security dialog details and collapsed single-row timeline records.
 * [POS]: Testable presentation logic powering `TemplateInstallRequestCard.tsx` in the mobile thread feed.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  templateInstallRequestDisplay,
  type TemplateInstallRequestDisplay,
  type TemplateInstallRequestItem,
} from "@t3tools/client-runtime/template-install-request";
import { mSource, msg, type M } from "gt-react-native";

import type { AppSymbolName } from "../../../components/ui/AppSymbol";

export type TemplateInstallRequestCollapsedPresentation = {
  readonly kind: "collapsed";
  readonly icon: AppSymbolName;
  readonly text: string;
  readonly outcome:
    | "pending-elsewhere"
    | "installed"
    | "auto_installed"
    | "declined"
    | "ended"
    | "failed";
};

export type TemplateInstallRequestPresentation =
  | { readonly kind: "pending" }
  | TemplateInstallRequestCollapsedPresentation;

const PACKAGE_SYMBOL: AppSymbolName = "cube";

/**
 * Maps `templateInstallRequestDisplay` into either the interactive pending card state or the
 * compact single-row work-log presentation aligned with `SecretRequestCard`.
 */
export function resolveTemplateInstallRequestPresentation(
  item: Pick<
    TemplateInstallRequestItem,
    "name" | "version" | "hostLabel" | "installStatus" | "installedVersion" | "error"
  >,
  visibility: "local" | "inherited" | "synthetic",
  resolve: M = mSource,
): TemplateInstallRequestPresentation {
  const display: TemplateInstallRequestDisplay = templateInstallRequestDisplay(
    item,
    visibility,
    resolve,
  );
  if (display.kind === "pending") {
    return { kind: "pending" };
  }
  if (display.kind === "pending-elsewhere") {
    return {
      kind: "collapsed",
      icon: PACKAGE_SYMBOL,
      outcome: "pending-elsewhere",
      text: `${item.name} · ${display.label}`,
    };
  }
  const icon: AppSymbolName =
    display.outcome === "installed" || display.outcome === "auto_installed"
      ? "checkmark"
      : display.outcome === "failed"
        ? "exclamationmark.circle"
        : "minus";
  return {
    kind: "collapsed",
    icon,
    outcome: display.outcome,
    text: display.workLogLabel,
  };
}

/** Formats the native security-details Dialog body shown when tapping the safety badge. */
export function formatTemplateInstallSafetyDetails(input: {
  readonly item: Pick<
    TemplateInstallRequestItem,
    "repo" | "version" | "hostLabel" | "safetySummary"
  >;
  readonly baseEditorLabel: string;
  readonly resolve?: M;
}): string {
  const m = input.resolve ?? mSource;
  const host = input.item.hostLabel.trim() || m(msg("This computer"));
  const lines = [
    m(msg`Source: ${{ repo: input.item.repo }}`),
    m(msg`Version: v${{ version: input.item.version }}`),
    m(msg`Editor: ${{ editor: input.baseEditorLabel }}`),
    m(msg`Computer: ${{ host }}`),
  ];
  const summary = input.item.safetySummary.trim();
  if (summary.length > 0) {
    lines.push("", summary);
  }
  return lines.join("\n");
}
