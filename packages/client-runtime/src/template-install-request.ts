/**
 * [INPUT]: `template_install_request` Orchestration V2 turn items, visibility scope, i18n message resolver, and RPC error shapes.
 * [OUTPUT]: Shared display state (`pending`, `pending-elsewhere`, `answered` with collapsed `WorkLogRow` labels), RPC answer builder, and safe error messaging for Web, Desktop, and Mobile.
 * [POS]: Mirrors `secretRequest.ts` so in-chat official template installation cards behave identically across all clients.
 * [PROTOCOL]: Update this header when making changes.
 */

import type {
  OpenArtifactTemplateAnswerInstallRequestInput,
  OpenArtifactTemplateInstallDecision,
} from "@t3tools/contracts/bottega";
import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";
import { mSource, msg, type M } from "gt-i18n";
import { errorDisplayMessage } from "./errors/translatable.ts";

export type TemplateInstallRequestItem = Extract<
  OrchestrationV2TurnItem,
  { readonly type: "template_install_request" }
>;

export type TemplateInstallRequestDisplay =
  | { readonly kind: "pending" }
  | { readonly kind: "pending-elsewhere"; readonly label: string }
  | {
      readonly kind: "answered";
      readonly outcome: "installed" | "auto_installed" | "declined" | "ended" | "failed";
      readonly label: string;
      readonly workLogLabel: string;
    };

const PENDING_DISPLAY: TemplateInstallRequestDisplay = { kind: "pending" };

/**
 * Computes the presentation state for an in-chat `template_install_request` item.
 * Inherited items (in a fork) cannot be answered outside the thread where the agent asked.
 */
export function templateInstallRequestDisplay(
  item: Pick<
    TemplateInstallRequestItem,
    "name" | "version" | "hostLabel" | "installStatus" | "installedVersion" | "error"
  >,
  visibility: "local" | "inherited" | "synthetic",
  resolve: M = mSource,
): TemplateInstallRequestDisplay {
  const effectiveVersion = item.installedVersion ?? item.version;
  const host = item.hostLabel.trim();

  switch (item.installStatus) {
    case "pending":
      return visibility === "local"
        ? PENDING_DISPLAY
        : {
            kind: "pending-elsewhere",
            label: resolve(msg("Waiting for an answer in the original thread")),
          };
    case "installed": {
      const detail =
        host.length > 0
          ? resolve(msg`Installed v${{ version: effectiveVersion }} on ${{ host }}`)
          : resolve(msg`Installed v${{ version: effectiveVersion }}`);
      return {
        kind: "answered",
        outcome: "installed",
        label: detail,
        workLogLabel: resolve(
          msg`Install official template "${{ name: item.name }}" · ${{ detail }}`,
        ),
      };
    }
    case "auto_installed": {
      const detail =
        host.length > 0
          ? resolve(msg`Auto-installed v${{ version: effectiveVersion }} on ${{ host }}`)
          : resolve(msg`Auto-installed v${{ version: effectiveVersion }}`);
      return {
        kind: "answered",
        outcome: "auto_installed",
        label: detail,
        workLogLabel: resolve(
          msg`Install official template "${{ name: item.name }}" · ${{ detail }}`,
        ),
      };
    }
    case "declined": {
      const detail = resolve(msg("Declined"));
      return {
        kind: "answered",
        outcome: "declined",
        label: detail,
        workLogLabel: resolve(
          msg`Install official template "${{ name: item.name }}" · ${{ detail }}`,
        ),
      };
    }
    case "cancelled": {
      const detail = resolve(msg("Request ended"));
      return {
        kind: "answered",
        outcome: "ended",
        label: detail,
        workLogLabel: resolve(
          msg`Install official template "${{ name: item.name }}" · ${{ detail }}`,
        ),
      };
    }
    case "failed": {
      const detail =
        item.error && item.error.trim().length > 0
          ? item.error.trim()
          : resolve(msg("Installation failed"));
      return {
        kind: "answered",
        outcome: "failed",
        label: detail,
        workLogLabel: resolve(
          msg`Install official template "${{ name: item.name }}" · ${{ detail }}`,
        ),
      };
    }
  }
}

export function templateInstallRequestAnswerInput(
  item: Pick<TemplateInstallRequestItem, "id" | "threadId">,
  decision: OpenArtifactTemplateInstallDecision,
): OpenArtifactTemplateAnswerInstallRequestInput {
  return {
    threadId: item.threadId,
    turnItemId: item.id,
    decision,
  };
}

const USER_FACING_FAILURE_TAGS = new Set([
  "OpenArtifactTemplateError",
  "EnvironmentAuthorizationError",
]);

export function templateInstallRequestFailureMessage(
  failure: unknown,
  resolve: M = mSource,
): string {
  if (
    typeof failure === "object" &&
    failure !== null &&
    "_tag" in failure &&
    typeof failure._tag === "string" &&
    USER_FACING_FAILURE_TAGS.has(failure._tag) &&
    "message" in failure &&
    typeof failure.message === "string" &&
    failure.message.trim().length > 0
  ) {
    return errorDisplayMessage(failure, resolve) ?? failure.message;
  }
  return resolve(msg("Could not answer the template install request. Try again."));
}
