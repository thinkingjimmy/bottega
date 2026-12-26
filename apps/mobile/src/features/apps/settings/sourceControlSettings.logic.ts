/**
 * [INPUT]: Source control discovery items, offered-provider flags, provider definitions, and issue tracker connections.
 * [OUTPUT]: Pure status classification, multi-environment aggregation, per-computer partitioning, switch visibility, and CLI guidance parsing.
 * [POS]: Powers the redesigned mobile Source control & issues L1/L2/L3 settings screens.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { IssueTrackerConnection, IssueTrackerConnectionList } from "@t3tools/contracts/issue";
import type {
  SourceControlProviderDiscoveryItem,
  SourceControlProviderKind,
} from "@t3tools/contracts/sourceControl";
import {
  isSourceControlProviderOffered,
  type OfferedSourceControlProviders,
} from "@t3tools/client-runtime/operations/projects";
import { sourceControlProviderReady } from "@t3tools/client-runtime/source-control-clients";
import { boundIssueTrackerScopes } from "@t3tools/client-runtime/state/issue-trackers";
import * as Option from "effect/Option";

export type ProviderStatusCategory =
  | "authenticated"
  | "verification-failed"
  | "credentials-rejected"
  | "unauthenticated-cli"
  | "hosts-disabled"
  | "needs-token"
  | "unavailable";

export type ProviderStatusTone = "ready" | "warn" | "error" | "neutral" | "muted";

export interface ClassifiedSourceControlProvider {
  readonly item: SourceControlProviderDiscoveryItem;
  readonly category: ProviderStatusCategory;
  readonly tone: ProviderStatusTone;
  readonly account: string | null;
  readonly authDetail: string | null;
  readonly probeDetail: string | null;
  readonly version: string | null;
  readonly cliInstalled: boolean;
}

const AVAILABLE_CATEGORY_PRIORITY: Readonly<Record<ProviderStatusCategory, number>> = {
  authenticated: 0,
  "verification-failed": 1,
  "credentials-rejected": 2,
  "unauthenticated-cli": 3,
  "hosts-disabled": 4,
  "needs-token": 5,
  unavailable: 6,
};

/**
 * Evidence that the provider's CLI binary actually ran on the server.
 * GitHub can report `status: "available"` with `executable: "gh"` even when `gh` is absent
 * (e.g. a saved Settings token or secret-provider failure); in that case `version` and CLI
 * `accounts` are both absent.
 */
function hasInstalledCli(item: SourceControlProviderDiscoveryItem): boolean {
  if (!item.executable || item.status !== "available") return false;
  return Option.isSome(item.version) || (item.auth.accounts?.length ?? 0) > 0;
}

// Matches unconfigured API-only setup prompts from Bitbucket Cloud (`Add a Bitbucket token...`)
// and Bitbucket Data Center (`Bitbucket Data Center isn't connected. Add your server URL...`).
const SETUP_TOKEN_HINT_PREFIX = /^(?:Add\s|.+?\bisn't connected\.\s+Add\s)/iu;
const SAVED_CREDENTIAL_FAILURE_DETAIL =
  /\brefused\b|secret provider\b|\bCould not (?:read|resolve) (?:the )?(?:credential|secret)\b/iu;
const HOSTS_TURNED_OFF_DETAIL = /\bturned off\b/iu;

export function classifySourceControlProvider(
  item: SourceControlProviderDiscoveryItem,
): ClassifiedSourceControlProvider {
  const account = Option.getOrNull(item.auth.account);
  const authDetail = Option.getOrNull(item.auth.detail);
  const probeDetail = Option.getOrNull(item.detail);
  const version = Option.getOrNull(item.version);
  const cliInstalled = hasInstalledCli(item);

  if (item.status !== "available") {
    return {
      item,
      category: "unavailable",
      tone: "muted",
      account,
      authDetail,
      probeDetail,
      version,
      cliInstalled: false,
    };
  }
  if (item.auth.status === "authenticated") {
    return {
      item,
      category: "authenticated",
      tone: "ready",
      account,
      authDetail,
      probeDetail,
      version,
      cliInstalled,
    };
  }
  if (item.auth.status === "unknown") {
    return {
      item,
      category: "verification-failed",
      tone: "error",
      account,
      authDetail,
      probeDetail,
      version,
      cliInstalled,
    };
  }
  // GitHub retains CLI `accounts` even when a higher-precedence saved/env token is refused, so
  // only treat authenticated accounts as hosts-disabled when the detail isn't a refusal.
  if (
    item.auth.accounts?.some((entry) => entry.authenticated) &&
    (authDetail === null || HOSTS_TURNED_OFF_DETAIL.test(authDetail))
  ) {
    return {
      item,
      category: "hosts-disabled",
      tone: "warn",
      account,
      authDetail,
      probeDetail,
      version,
      cliInstalled,
    };
  }
  // A CLI-backed provider that is available without an installed CLI (e.g. GitHub with a refused
  // or unresolved saved token), an API-only provider with a non-setup auth error, or any provider
  // whose saved/env credential was explicitly refused by the server.
  const hasSavedCredentialFailure =
    authDetail !== null && SAVED_CREDENTIAL_FAILURE_DETAIL.test(authDetail);
  const hasUnresolvedApiError =
    !cliInstalled &&
    (Boolean(item.executable) ||
      (authDetail !== null && !SETUP_TOKEN_HINT_PREFIX.test(authDetail.trim())));
  if (hasSavedCredentialFailure || hasUnresolvedApiError) {
    return {
      item,
      category: "credentials-rejected",
      tone: "error",
      account,
      authDetail,
      probeDetail,
      version,
      cliInstalled,
    };
  }
  if (!cliInstalled) {
    return {
      item,
      category: "needs-token",
      tone: "neutral",
      account,
      authDetail,
      probeDetail,
      version,
      cliInstalled: false,
    };
  }
  return {
    item,
    category: "unauthenticated-cli",
    tone: "warn",
    account,
    authDetail,
    probeDetail,
    version,
    cliInstalled: true,
  };
}

export interface PartitionedMachineProviders {
  readonly available: ReadonlyArray<ClassifiedSourceControlProvider>;
  readonly unavailable: ReadonlyArray<ClassifiedSourceControlProvider>;
  readonly authenticatedCount: number;
  readonly attentionCount: number;
  readonly configurableCount: number;
  readonly unavailableCount: number;
}

export function partitionMachineProviders(
  items: ReadonlyArray<SourceControlProviderDiscoveryItem>,
): PartitionedMachineProviders {
  const classified = items.map(classifySourceControlProvider);
  const available = classified
    .filter((entry) => entry.category !== "unavailable")
    .sort(
      (left, right) =>
        AVAILABLE_CATEGORY_PRIORITY[left.category] - AVAILABLE_CATEGORY_PRIORITY[right.category],
    );
  const unavailable = classified.filter((entry) => entry.category === "unavailable");

  let authenticatedCount = 0;
  let attentionCount = 0;
  let configurableCount = 0;
  for (const entry of available) {
    if (entry.category === "authenticated") authenticatedCount += 1;
    else if (entry.category === "needs-token") configurableCount += 1;
    else attentionCount += 1;
  }

  return {
    available,
    unavailable,
    authenticatedCount,
    attentionCount,
    configurableCount,
    unavailableCount: unavailable.length,
  };
}

export interface EnvironmentProvidersSnapshot {
  readonly environmentId: EnvironmentId;
  readonly environmentLabel: string;
  readonly items: ReadonlyArray<SourceControlProviderDiscoveryItem>;
}

export type OverviewProviderStatusKind =
  | "authenticated"
  | "mixed"
  | "verification-failed"
  | "credentials-rejected"
  | "unauthenticated-cli"
  | "hosts-disabled";

export interface OverviewProviderSummary {
  readonly kind: SourceControlProviderKind;
  readonly label: string;
  readonly statusKind: OverviewProviderStatusKind;
  readonly tone: "ready" | "warn" | "error";
  readonly readyCount: number;
  readonly attentionCount: number;
  readonly accounts: ReadonlyArray<string>;
  readonly attentionEnvironmentLabels: ReadonlyArray<string>;
  /** Set when exactly one environment matches, so tapping jumps straight to L3 detail. */
  readonly directTarget: {
    readonly environmentId: EnvironmentId;
    readonly kind: SourceControlProviderKind;
  } | null;
}

const OVERVIEW_STATUS_PRIORITY: Readonly<Record<OverviewProviderStatusKind, number>> = {
  authenticated: 0,
  mixed: 1,
  "verification-failed": 2,
  "credentials-rejected": 3,
  "unauthenticated-cli": 4,
  "hosts-disabled": 5,
};

/**
 * Aggregates providers across selected environments for L1 overview: keeps authenticated and
 * attention-needed providers visible while leaving unconfigured API hosts and unavailable CLIs
 * inside the L2 "Manage all providers" directory.
 */
export function summarizeOverviewProviders(
  environments: ReadonlyArray<EnvironmentProvidersSnapshot>,
): ReadonlyArray<OverviewProviderSummary> {
  interface Bucket {
    readonly kind: SourceControlProviderKind;
    readonly label: string;
    readonly readyEnvIds: Array<EnvironmentId>;
    readonly accounts: Array<string>;
    readonly attentionEnvIds: Array<EnvironmentId>;
    readonly attentionEnvLabels: Array<string>;
    readonly attentionCategories: Array<ProviderStatusCategory>;
  }

  const buckets = new Map<SourceControlProviderKind, Bucket>();
  const orderedKinds: Array<SourceControlProviderKind> = [];

  for (const env of environments) {
    for (const item of env.items) {
      const classified = classifySourceControlProvider(item);
      if (classified.category === "unavailable" || classified.category === "needs-token") continue;
      let bucket = buckets.get(item.kind);
      if (!bucket) {
        bucket = {
          kind: item.kind,
          label: item.label,
          readyEnvIds: [],
          accounts: [],
          attentionEnvIds: [],
          attentionEnvLabels: [],
          attentionCategories: [],
        };
        buckets.set(item.kind, bucket);
        orderedKinds.push(item.kind);
      }
      if (classified.category === "authenticated") {
        bucket.readyEnvIds.push(env.environmentId);
        if (classified.account && !bucket.accounts.includes(classified.account)) {
          bucket.accounts.push(classified.account);
        }
      } else {
        bucket.attentionEnvIds.push(env.environmentId);
        bucket.attentionEnvLabels.push(env.environmentLabel);
        bucket.attentionCategories.push(classified.category);
      }
    }
  }

  const summaries: Array<OverviewProviderSummary> = orderedKinds.map((kind) => {
    const bucket = buckets.get(kind)!;
    const readyCount = bucket.readyEnvIds.length;
    const attentionCount = bucket.attentionEnvIds.length;
    const hasVerificationError = bucket.attentionCategories.includes("verification-failed");
    const hasRejectedCredentials = bucket.attentionCategories.includes("credentials-rejected");
    const hasError = hasVerificationError || hasRejectedCredentials;
    const allHostsDisabled =
      attentionCount > 0 &&
      bucket.attentionCategories.every((category) => category === "hosts-disabled");

    let statusKind: OverviewProviderStatusKind;
    let tone: "ready" | "warn" | "error";
    if (readyCount > 0 && attentionCount === 0) {
      statusKind = "authenticated";
      tone = "ready";
    } else if (readyCount > 0) {
      statusKind = "mixed";
      tone = hasError ? "error" : "warn";
    } else if (hasVerificationError) {
      statusKind = "verification-failed";
      tone = "error";
    } else if (hasRejectedCredentials) {
      statusKind = "credentials-rejected";
      tone = "error";
    } else if (allHostsDisabled) {
      statusKind = "hosts-disabled";
      tone = "warn";
    } else {
      statusKind = "unauthenticated-cli";
      tone = "warn";
    }

    const matchedEnvIds = [...bucket.readyEnvIds, ...bucket.attentionEnvIds];
    const directTarget =
      matchedEnvIds.length === 1 ? { environmentId: matchedEnvIds[0]!, kind: bucket.kind } : null;

    return {
      kind: bucket.kind,
      label: bucket.label,
      statusKind,
      tone,
      readyCount,
      attentionCount,
      accounts: bucket.accounts,
      attentionEnvironmentLabels: bucket.attentionEnvLabels,
      directTarget,
    };
  });

  return summaries.sort(
    (left, right) =>
      OVERVIEW_STATUS_PRIORITY[left.statusKind] - OVERVIEW_STATUS_PRIORITY[right.statusKind],
  );
}

/**
 * Show the "Show when adding or publishing projects" switch whenever the provider is ready OR
 * currently offered in the project picker (so broken offered targets can still be turned off).
 */
export function shouldShowProviderOfferedSwitch(
  item: SourceControlProviderDiscoveryItem,
  offered: OfferedSourceControlProviders | undefined,
): boolean {
  return sourceControlProviderReady(item) || isSourceControlProviderOffered(offered, item.kind);
}

export interface ProviderCliGuidance {
  /** True when the server returned a repair/probe-failure diagnostic instead of a standard install hint. */
  readonly isProbeDiagnostic: boolean;
  readonly installCommand: string | null;
  readonly loginCommand: string | null;
  readonly docsUrl: string | null;
  readonly supportsInAppCredentials: boolean;
}

const BACKTICK_SNIPPET = /`([^`]+)`/gu;
const KNOWN_INSTALL_COMMAND = /^(?:(?:brew|bun)\s+install\b|curl\s+|az\s+extension\s+add\b)/u;
const AUTH_COMMAND_PATTERN = /\b(?:auth|login)\b/iu;
const EXTERNAL_URL_PATTERN = /https?:\/\/[^\s)>,]+/u;
const STANDARD_INSTALL_HINT_PREFIX = /^(?:Install|Add)\s/u;

function extractBacktickedSnippets(text: string): ReadonlyArray<string> {
  const results: Array<string> = [];
  for (const match of text.matchAll(BACKTICK_SNIPPET)) {
    const snippet = match[1]?.trim();
    if (snippet) results.push(snippet);
  }
  return results;
}

function extractDocsUrlOutsideCode(text: string): string | null {
  const withoutCode = text.replace(BACKTICK_SNIPPET, " ");
  const match = EXTERNAL_URL_PATTERN.exec(withoutCode);
  if (!match) return null;
  return match[0].replace(/[.,;:]+$/u, "");
}

export function extractProviderCliGuidance(
  item: SourceControlProviderDiscoveryItem,
  definition:
    | {
        readonly credentials?: { readonly loginCommand?: string };
        readonly settings?: unknown;
      }
    | undefined,
): ProviderCliGuidance {
  const supportsInAppCredentials = Boolean(definition?.credentials || definition?.settings);
  // Missing/conflicting binaries (e.g. Graphite's `gt` for Forgejo) still keep the standard
  // `Install ...` hint alongside `item.detail`; only non-standard repair hints are probe diagnostics.
  const isProbeDiagnostic =
    item.status !== "available" && !STANDARD_INSTALL_HINT_PREFIX.test(item.installHint.trim());

  const hintSnippets = extractBacktickedSnippets(item.installHint);
  const multiWordHintSnippets = hintSnippets.filter((snippet) => /\s/u.test(snippet));

  // Only surface copyable install commands for known setup steps, never for diagnostic/repair hints.
  const installCommand = isProbeDiagnostic
    ? null
    : (multiWordHintSnippets.find((snippet) => KNOWN_INSTALL_COMMAND.test(snippet)) ?? null);
  const docsUrl = isProbeDiagnostic ? null : extractDocsUrlOutsideCode(item.installHint);

  let loginCommand: string | null = null;
  if (hasInstalledCli(item)) {
    const authDetail = Option.getOrNull(item.auth.detail);
    const detailCommand = authDetail
      ? extractBacktickedSnippets(authDetail).find(
          (snippet) => /\s/u.test(snippet) && AUTH_COMMAND_PATTERN.test(snippet),
        )
      : undefined;

    // When a saved Settings token, secret provider, or sign-in failed and overrides CLI login,
    // do not recommend running CLI login unless the server detail itself names an auth command.
    if (authDetail !== null && SAVED_CREDENTIAL_FAILURE_DETAIL.test(authDetail)) {
      loginCommand = detailCommand ?? null;
    } else if (detailCommand !== undefined) {
      loginCommand = detailCommand;
    } else if (definition?.credentials?.loginCommand) {
      loginCommand = definition.credentials.loginCommand;
    } else {
      const hintLoginCommand = multiWordHintSnippets.find((snippet) =>
        AUTH_COMMAND_PATTERN.test(snippet),
      );
      if (hintLoginCommand) {
        loginCommand = hintLoginCommand;
      } else if (item.executable) {
        loginCommand = item.executable === "az" ? "az login" : `${item.executable} auth login`;
      }
    }
  }

  return {
    isProbeDiagnostic,
    installCommand,
    loginCommand,
    docsUrl,
    supportsInAppCredentials,
  };
}

export type CompactIssueTrackerStatus = "disconnected" | "rejected" | "no-projects" | "linked";

export interface ClassifiedIssueTracker {
  readonly status: CompactIssueTrackerStatus;
  readonly tone: "neutral" | "error" | "warn" | "ready";
  readonly linkedCount: number;
}

export function classifyIssueTrackerStatus(
  tracker: IssueTrackerConnection,
  bindings: IssueTrackerConnectionList["bindings"],
): ClassifiedIssueTracker {
  if (!tracker.connected) {
    return { status: "disconnected", tone: "neutral", linkedCount: 0 };
  }
  if (tracker.account === null) {
    return { status: "rejected", tone: "error", linkedCount: 0 };
  }
  const linkedCount = Object.values(bindings).filter(
    (binding) => boundIssueTrackerScopes(tracker, binding).length > 0,
  ).length;
  if (linkedCount === 0) {
    return { status: "no-projects", tone: "warn", linkedCount: 0 };
  }
  return { status: "linked", tone: "ready", linkedCount };
}
