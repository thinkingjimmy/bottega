/**
 * [INPUT]: Pure source-control and issue-tracker classification, partitioning, overview aggregation, and CLI guidance helpers.
 * [OUTPUT]: Unit test assertions verifying all provider states, switch visibility, diagnostic handling, and CLI extraction rules.
 * [POS]: Unit test suite for sourceControlSettings.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { IssueTrackerKind, type IssueTrackerConnection } from "@t3tools/contracts/issue";
import {
  SourceControlProviderKind,
  type SourceControlProviderDiscoveryItem,
} from "@t3tools/contracts/sourceControl";
import * as Option from "effect/Option";
import { describe, expect, it } from "vite-plus/test";

import {
  classifyIssueTrackerStatus,
  classifySourceControlProvider,
  extractProviderCliGuidance,
  partitionMachineProviders,
  shouldShowProviderOfferedSwitch,
  summarizeOverviewProviders,
} from "./sourceControlSettings.logic";

function providerItem(
  overrides: Omit<Partial<SourceControlProviderDiscoveryItem>, "kind"> & {
    readonly kind: string;
    readonly label: string;
  },
): SourceControlProviderDiscoveryItem {
  return {
    label: overrides.label,
    kind: SourceControlProviderKind.make(overrides.kind),
    ...(overrides.executable !== undefined ? { executable: overrides.executable } : {}),
    status: overrides.status ?? "available",
    version: overrides.version ?? Option.none(),
    installHint: overrides.installHint ?? "Install CLI.",
    detail: overrides.detail ?? Option.none(),
    auth: overrides.auth ?? {
      status: "unauthenticated",
      account: Option.none(),
      host: Option.none(),
      detail: Option.none(),
    },
    ...(overrides.appSignIn !== undefined ? { appSignIn: overrides.appSignIn } : {}),
  };
}

describe("classifySourceControlProvider", () => {
  it("classifies all provider states including rejected saved credentials without an installed CLI", () => {
    expect(
      classifySourceControlProvider(
        providerItem({
          kind: "github",
          label: "GitHub",
          executable: "gh",
          status: "available",
          version: Option.some("gh version 2.96.0"),
          auth: {
            status: "authenticated",
            account: Option.some("thinkingjimmy"),
            host: Option.some("github.com"),
            detail: Option.none(),
          },
        }),
      ),
    ).toMatchObject({
      category: "authenticated",
      tone: "ready",
      account: "thinkingjimmy",
      version: "gh version 2.96.0",
      cliInstalled: true,
    });

    // Unconfigured Bitbucket reports a setup-prompt auth detail (`Add a Bitbucket token...`)
    // without an installed CLI; it must stay `needs-token`, not `credentials-rejected`.
    expect(
      classifySourceControlProvider(
        providerItem({
          kind: "bitbucket",
          label: "Bitbucket",
          status: "available",
          auth: {
            status: "unauthenticated",
            account: Option.none(),
            host: Option.some("bitbucket.org"),
            detail: Option.some(
              "Add a Bitbucket token in Settings → Source control & issues, or set the T3CODE_BITBUCKET_* environment variables on the server.",
            ),
          },
        }),
      ),
    ).toMatchObject({ category: "needs-token", tone: "neutral", cliInstalled: false });

    // Unconfigured Bitbucket Data Center reports a NOT_CONFIGURED setup prompt (`...isn't connected. Add your server URL...`)
    // without an installed CLI; it must stay `needs-token`, not `credentials-rejected`.
    expect(
      classifySourceControlProvider(
        providerItem({
          kind: "bitbucket-data-center",
          label: "Bitbucket Data Center",
          status: "available",
          auth: {
            status: "unauthenticated",
            account: Option.none(),
            host: Option.none(),
            detail: Option.some(
              "Bitbucket Data Center isn't connected. Add your server URL and an HTTP access token in Settings → Source control & issues.",
            ),
          },
        }),
      ),
    ).toMatchObject({ category: "needs-token", tone: "neutral", cliInstalled: false });

    // Rejected Bitbucket Data Center credentials must surface as an error.
    expect(
      classifySourceControlProvider(
        providerItem({
          kind: "bitbucket-data-center",
          label: "Bitbucket Data Center",
          status: "available",
          auth: {
            status: "unauthenticated",
            account: Option.none(),
            host: Option.some("bitbucket.example.com"),
            detail: Option.some(
              "Bitbucket rejected the HTTP access token. It may have expired or been revoked. Save a new one in Settings → Source control & issues.",
            ),
          },
        }),
      ),
    ).toMatchObject({ category: "credentials-rejected", tone: "error", cliInstalled: false });

    // An API-only provider whose saved secret fails to resolve must surface as an error.
    expect(
      classifySourceControlProvider(
        providerItem({
          kind: "bitbucket",
          label: "Bitbucket",
          status: "available",
          auth: {
            status: "unauthenticated",
            account: Option.none(),
            host: Option.some("bitbucket.org"),
            detail: Option.some("Could not resolve secret from 1Password."),
          },
        }),
      ),
    ).toMatchObject({ category: "credentials-rejected", tone: "error", cliInstalled: false });

    // GitHub reports available + executable: "gh" even when `gh` is absent if a saved token failed.
    expect(
      classifySourceControlProvider(
        providerItem({
          kind: "github",
          label: "GitHub",
          executable: "gh",
          status: "available",
          version: Option.none(),
          auth: {
            status: "unauthenticated",
            account: Option.none(),
            host: Option.some("github.com"),
            detail: Option.some(
              "GitHub refused the token saved in Settings. Replace or remove it in Settings → Source control & issues.",
            ),
          },
        }),
      ),
    ).toMatchObject({ category: "credentials-rejected", tone: "error", cliInstalled: false });

    // Even when `gh` is installed and signed in, a refused saved token takes precedence over CLI accounts.
    expect(
      classifySourceControlProvider(
        providerItem({
          kind: "github",
          label: "GitHub",
          executable: "gh",
          status: "available",
          version: Option.some("gh version 2.96.0"),
          auth: {
            status: "unauthenticated",
            account: Option.none(),
            host: Option.some("github.com"),
            detail: Option.some(
              "GitHub refused the token saved in Settings. Replace or remove it in Settings → Source control & issues.",
            ),
            accounts: [{ host: "github.com", account: "alice", active: true, authenticated: true }],
          },
        }),
      ),
    ).toMatchObject({ category: "credentials-rejected", tone: "error", cliInstalled: true });

    // Even when `gh` is installed, an unreadable saved secret-provider token takes precedence over CLI login.
    expect(
      classifySourceControlProvider(
        providerItem({
          kind: "github",
          label: "GitHub",
          executable: "gh",
          status: "available",
          version: Option.some("gh version 2.96.0"),
          auth: {
            status: "unauthenticated",
            account: Option.none(),
            host: Option.some("github.com"),
            detail: Option.some(
              'Could not read the credential from the secret provider "1Password". Unlock or fix it in Settings, then try again.',
            ),
          },
        }),
      ),
    ).toMatchObject({ category: "credentials-rejected", tone: "error", cliInstalled: true });

    expect(
      classifySourceControlProvider(
        providerItem({
          kind: "gitlab",
          label: "GitLab",
          executable: "glab",
          status: "available",
          version: Option.some("glab version 1.54.0"),
          auth: {
            status: "unauthenticated",
            account: Option.none(),
            host: Option.none(),
            detail: Option.none(),
          },
        }),
      ),
    ).toMatchObject({ category: "unauthenticated-cli", tone: "warn", cliInstalled: true });

    expect(
      classifySourceControlProvider(
        providerItem({
          kind: "github",
          label: "GitHub",
          executable: "gh",
          status: "available",
          version: Option.some("gh version 2.96.0"),
          auth: {
            status: "unauthenticated",
            account: Option.none(),
            host: Option.none(),
            detail: Option.none(),
            accounts: [
              { host: "github.com", account: "alice", active: false, authenticated: true },
            ],
          },
        }),
      ),
    ).toMatchObject({ category: "hosts-disabled", tone: "warn", cliInstalled: true });

    expect(
      classifySourceControlProvider(
        providerItem({
          kind: "gitcafe",
          label: "GitCafe",
          executable: "cafe",
          status: "available",
          version: Option.some("cafe 0.12.3"),
          auth: {
            status: "unknown",
            account: Option.none(),
            host: Option.none(),
            detail: Option.some("HTTP 401"),
          },
        }),
      ),
    ).toMatchObject({ category: "verification-failed", tone: "error", authDetail: "HTTP 401" });

    expect(
      classifySourceControlProvider(
        providerItem({
          kind: "cursor-origin",
          label: "Cursor Origin",
          executable: "origin",
          status: "missing",
        }),
      ),
    ).toMatchObject({ category: "unavailable", tone: "muted", cliInstalled: false });
  });
});

describe("partitionMachineProviders", () => {
  it("separates unavailable items and orders available ones by actionability", () => {
    const result = partitionMachineProviders([
      providerItem({ kind: "bitbucket", label: "Bitbucket", status: "available" }),
      providerItem({ kind: "cursor-origin", label: "Cursor Origin", status: "missing" }),
      providerItem({
        kind: "gitlab",
        label: "GitLab",
        executable: "glab",
        status: "available",
        version: Option.some("glab 1.54.0"),
      }),
      providerItem({
        kind: "gitcafe",
        label: "GitCafe",
        executable: "cafe",
        status: "available",
        version: Option.some("cafe 0.12.3"),
        auth: {
          status: "unknown",
          account: Option.none(),
          host: Option.none(),
          detail: Option.some("Timeout"),
        },
      }),
      providerItem({
        kind: "github",
        label: "GitHub",
        executable: "gh",
        status: "available",
        version: Option.some("gh version 2.96.0"),
        auth: {
          status: "authenticated",
          account: Option.some("jimmy"),
          host: Option.none(),
          detail: Option.none(),
        },
      }),
    ]);

    expect(result.available.map((entry) => entry.item.kind)).toEqual([
      "github",
      "gitcafe",
      "gitlab",
      "bitbucket",
    ]);
    expect(result.unavailable.map((entry) => entry.item.kind)).toEqual(["cursor-origin"]);
    expect(result.authenticatedCount).toBe(1);
    expect(result.attentionCount).toBe(2);
    expect(result.configurableCount).toBe(1);
    expect(result.unavailableCount).toBe(1);
  });
});

describe("summarizeOverviewProviders", () => {
  it("aggregates authenticated and attention-needed providers across computers and omits unconfigured Bitbucket or missing CLIs", () => {
    const mbp = EnvironmentId.make("env-mbp");
    const mini = EnvironmentId.make("env-mini");
    const linux = EnvironmentId.make("env-linux");

    const summaries = summarizeOverviewProviders([
      {
        environmentId: mbp,
        environmentLabel: "MacBook Pro",
        items: [
          providerItem({
            kind: "github",
            label: "GitHub",
            executable: "gh",
            status: "available",
            version: Option.some("gh version 2.96.0"),
            auth: {
              status: "authenticated",
              account: Option.some("thinkingjimmy"),
              host: Option.none(),
              detail: Option.none(),
            },
          }),
          providerItem({ kind: "bitbucket", label: "Bitbucket", status: "available" }),
          providerItem({ kind: "gitlab", label: "GitLab", executable: "glab", status: "missing" }),
        ],
      },
      {
        environmentId: mini,
        environmentLabel: "Mac mini",
        items: [
          providerItem({
            kind: "github",
            label: "GitHub",
            executable: "gh",
            status: "available",
            version: Option.some("gh version 2.102.0"),
            auth: {
              status: "authenticated",
              account: Option.some("thinkingjimmy"),
              host: Option.none(),
              detail: Option.none(),
            },
          }),
          providerItem({ kind: "bitbucket", label: "Bitbucket", status: "available" }),
        ],
      },
      {
        environmentId: linux,
        environmentLabel: "Ubuntu Dev Box",
        items: [
          providerItem({
            kind: "gitlab",
            label: "GitLab",
            executable: "glab",
            status: "available",
            version: Option.some("glab 1.54.0"),
          }),
          providerItem({ kind: "bitbucket", label: "Bitbucket", status: "available" }),
        ],
      },
    ]);

    expect(summaries).toEqual([
      {
        kind: "github",
        label: "GitHub",
        statusKind: "authenticated",
        tone: "ready",
        readyCount: 2,
        attentionCount: 0,
        accounts: ["thinkingjimmy"],
        attentionEnvironmentLabels: [],
        directTarget: null,
      },
      {
        kind: "gitlab",
        label: "GitLab",
        statusKind: "unauthenticated-cli",
        tone: "warn",
        readyCount: 0,
        attentionCount: 1,
        accounts: [],
        attentionEnvironmentLabels: ["Ubuntu Dev Box"],
        directTarget: { environmentId: linux, kind: SourceControlProviderKind.make("gitlab") },
      },
    ]);
  });
});

describe("shouldShowProviderOfferedSwitch", () => {
  it("keeps the switch hidden for non-offered unavailable/unauthenticated providers and visible whenever ready or currently offered", () => {
    const missingGitHub = providerItem({
      kind: "github",
      label: "GitHub",
      executable: "gh",
      status: "missing",
    });
    const missingGitLab = providerItem({
      kind: "gitlab",
      label: "GitLab",
      executable: "glab",
      status: "missing",
    });
    const unauthGitLab = providerItem({
      kind: "gitlab",
      label: "GitLab",
      executable: "glab",
      status: "available",
      version: Option.some("glab 1.54.0"),
    });
    const readyGitHub = providerItem({
      kind: "github",
      label: "GitHub",
      executable: "gh",
      status: "available",
      version: Option.some("gh version 2.96.0"),
      auth: {
        status: "authenticated",
        account: Option.some("jimmy"),
        host: Option.none(),
        detail: Option.none(),
      },
    });

    // GitHub is offered by default until turned off, so users must be able to turn it off even when missing.
    expect(shouldShowProviderOfferedSwitch(missingGitHub, undefined)).toBe(true);
    expect(shouldShowProviderOfferedSwitch(missingGitHub, { github: false })).toBe(false);
    expect(shouldShowProviderOfferedSwitch(missingGitLab, undefined)).toBe(false);
    expect(shouldShowProviderOfferedSwitch(missingGitLab, { gitlab: true })).toBe(true);
    expect(shouldShowProviderOfferedSwitch(unauthGitLab, {})).toBe(false);
    expect(shouldShowProviderOfferedSwitch(unauthGitLab, { gitlab: true })).toBe(true);
    expect(shouldShowProviderOfferedSwitch(readyGitHub, { github: false })).toBe(true);
  });
});

describe("extractProviderCliGuidance", () => {
  it("parses install commands, login commands, and docs URLs across standard hints and preserves probe/credential diagnostics", () => {
    expect(
      extractProviderCliGuidance(
        providerItem({
          kind: "github",
          label: "GitHub",
          executable: "gh",
          status: "missing",
          installHint:
            "Install the GitHub command-line tool (`gh`) via https://cli.github.com/ or your package manager (for example `brew install gh`).",
        }),
        { credentials: { loginCommand: "gh auth login" } },
      ),
    ).toEqual({
      isProbeDiagnostic: false,
      installCommand: "brew install gh",
      loginCommand: null,
      docsUrl: "https://cli.github.com/",
      supportsInAppCredentials: true,
    });

    // A timed-out `gh --version` probe supplies a repair hint; never treat `gh --version` as an install command.
    expect(
      extractProviderCliGuidance(
        providerItem({
          kind: "github",
          label: "GitHub",
          executable: "gh",
          status: "missing",
          installHint:
            "`gh --version` timed out after 5000ms. Check the `gh` that the server's PATH resolves.",
          detail: Option.some("Timed out after 5000ms"),
        }),
        { credentials: { loginCommand: "gh auth login" } },
      ),
    ).toEqual({
      isProbeDiagnostic: true,
      installCommand: null,
      loginCommand: null,
      docsUrl: null,
      supportsInAppCredentials: true,
    });

    // When a saved Settings token is refused (with or without `gh` installed), do not recommend `gh auth login`.
    expect(
      extractProviderCliGuidance(
        providerItem({
          kind: "github",
          label: "GitHub",
          executable: "gh",
          status: "available",
          version: Option.none(),
          auth: {
            status: "unauthenticated",
            account: Option.none(),
            host: Option.some("github.com"),
            detail: Option.some(
              "GitHub refused the token saved in Settings. Replace or remove it in Settings → Source control & issues.",
            ),
          },
        }),
        { credentials: { loginCommand: "gh auth login" } },
      ),
    ).toEqual({
      isProbeDiagnostic: false,
      installCommand: null,
      loginCommand: null,
      docsUrl: null,
      supportsInAppCredentials: true,
    });

    expect(
      extractProviderCliGuidance(
        providerItem({
          kind: "github",
          label: "GitHub",
          executable: "gh",
          status: "available",
          version: Option.some("gh version 2.96.0"),
          auth: {
            status: "unauthenticated",
            account: Option.none(),
            host: Option.some("github.com"),
            detail: Option.some(
              "GitHub refused the token saved in Settings. Replace or remove it in Settings → Source control & issues.",
            ),
          },
        }),
        { credentials: { loginCommand: "gh auth login" } },
      ),
    ).toEqual({
      isProbeDiagnostic: false,
      installCommand: null,
      loginCommand: null,
      docsUrl: null,
      supportsInAppCredentials: true,
    });

    // When `gh` is installed but a saved secret-provider token is unreadable, do not recommend `gh auth login`.
    expect(
      extractProviderCliGuidance(
        providerItem({
          kind: "github",
          label: "GitHub",
          executable: "gh",
          status: "available",
          version: Option.some("gh version 2.96.0"),
          auth: {
            status: "unauthenticated",
            account: Option.none(),
            host: Option.some("github.com"),
            detail: Option.some(
              'Could not read the credential from the secret provider "1Password". Unlock or fix it in Settings, then try again.',
            ),
          },
        }),
        { credentials: { loginCommand: "gh auth login" } },
      ),
    ).toEqual({
      isProbeDiagnostic: false,
      installCommand: null,
      loginCommand: null,
      docsUrl: null,
      supportsInAppCredentials: true,
    });

    // Installed CLI with a plain stderr auth detail (e.g. GitCafe) still surfaces its login command.
    expect(
      extractProviderCliGuidance(
        providerItem({
          kind: "gitcafe",
          label: "GitCafe",
          executable: "cafe",
          status: "available",
          version: Option.some("cafe 0.12.3"),
          installHint:
            "Install the GitCafe CLI with `bun install -g @gitcafe/cli`, then run `cafe auth login --host https://git.cafe/api`, save a token in Settings, or set CAFE_TOKEN on the server.",
          auth: {
            status: "unauthenticated",
            account: Option.none(),
            host: Option.some("git.cafe"),
            detail: Option.some("Authentication required"),
          },
        }),
        { credentials: { loginCommand: "cafe auth login --host https://git.cafe/api" } },
      ),
    ).toEqual({
      isProbeDiagnostic: false,
      installCommand: "bun install -g @gitcafe/cli",
      loginCommand: "cafe auth login --host https://git.cafe/api",
      docsUrl: null,
      supportsInAppCredentials: true,
    });

    expect(
      extractProviderCliGuidance(
        providerItem({
          kind: "gitlab",
          label: "GitLab",
          executable: "glab",
          status: "available",
          version: Option.some("glab version 1.54.0"),
          installHint:
            "Install the GitLab command-line tool (`glab`) from https://gitlab.com/gitlab-org/cli or your package manager (for example `brew install glab`).",
        }),
        undefined,
      ),
    ).toEqual({
      isProbeDiagnostic: false,
      installCommand: "brew install glab",
      loginCommand: "glab auth login",
      docsUrl: "https://gitlab.com/gitlab-org/cli",
      supportsInAppCredentials: false,
    });

    expect(
      extractProviderCliGuidance(
        providerItem({
          kind: "cursor-origin",
          label: "Cursor Origin",
          executable: "origin",
          status: "missing",
          installHint:
            "Install the Origin CLI with `curl -fsSL https://downloads.cursor.com/origin/install.sh | sh`, then run `origin auth login`.",
        }),
        undefined,
      ),
    ).toEqual({
      isProbeDiagnostic: false,
      installCommand: "curl -fsSL https://downloads.cursor.com/origin/install.sh | sh",
      loginCommand: null,
      docsUrl: null,
      supportsInAppCredentials: false,
    });

    expect(
      extractProviderCliGuidance(
        providerItem({
          kind: "forgejo",
          label: "Forgejo",
          executable: "fj",
          status: "missing",
          installHint:
            "Install `fj` 0.6 or later from https://codeberg.org/forgejo-contrib/forgejo-cli and run `fj --host <server-url> auth add-token`, or install `gt` 2.0 or later from https://gitea.com/gitea/cli and run `gt auth login --host <server-url>` for each Forgejo or Gitea server.",
        }),
        undefined,
      ),
    ).toEqual({
      isProbeDiagnostic: false,
      installCommand: null,
      loginCommand: null,
      docsUrl: "https://codeberg.org/forgejo-contrib/forgejo-cli",
      supportsInAppCredentials: false,
    });

    // When Graphite's `gt` is on PATH, Forgejo returns its standard install hint alongside probe detail;
    // preserve the install docs link instead of treating it as a broken-CLI diagnostic.
    expect(
      extractProviderCliGuidance(
        providerItem({
          kind: "forgejo",
          label: "Forgejo",
          executable: "gt",
          status: "missing",
          detail: Option.some("gt version exited with status 1"),
          installHint:
            "Install `fj` 0.6 or later from https://codeberg.org/forgejo-contrib/forgejo-cli and run `fj --host <server-url> auth add-token`, or install `gt` 2.0 or later from https://gitea.com/gitea/cli and run `gt auth login --host <server-url>` for each Forgejo or Gitea server.",
        }),
        undefined,
      ),
    ).toEqual({
      isProbeDiagnostic: false,
      installCommand: null,
      loginCommand: null,
      docsUrl: "https://codeberg.org/forgejo-contrib/forgejo-cli",
      supportsInAppCredentials: false,
    });

    expect(
      extractProviderCliGuidance(
        providerItem({
          kind: "azure-devops",
          label: "Azure DevOps",
          executable: "az",
          status: "available",
          version: Option.some("azure-cli 2.67.0"),
          installHint:
            "Install the Azure command-line tools (`az`), then enable Azure DevOps support with `az extension add --name azure-devops`.",
        }),
        undefined,
      ),
    ).toEqual({
      isProbeDiagnostic: false,
      installCommand: "az extension add --name azure-devops",
      loginCommand: "az login",
      docsUrl: null,
      supportsInAppCredentials: false,
    });
  });
});

describe("classifyIssueTrackerStatus", () => {
  const linearKind = IssueTrackerKind.make("linear");
  const baseTracker: IssueTrackerConnection = {
    tracker: linearKind,
    displayName: "Linear",
    host: "linear.app",
    connected: false,
    account: null,
    detail: null,
    scopeNoun: "team",
    scopes: [],
    credential: { label: "Personal API key", helpUrl: null },
  };

  it("classifies disconnected, rejected, unlinked, and linked issue trackers", () => {
    expect(classifyIssueTrackerStatus(baseTracker, {})).toEqual({
      status: "disconnected",
      tone: "neutral",
      linkedCount: 0,
    });

    expect(
      classifyIssueTrackerStatus({ ...baseTracker, connected: true, account: null }, {}),
    ).toEqual({
      status: "rejected",
      tone: "error",
      linkedCount: 0,
    });

    const connected = { ...baseTracker, connected: true, account: "jimmy@bottega.dev" };
    expect(classifyIssueTrackerStatus(connected, {})).toEqual({
      status: "no-projects",
      tone: "warn",
      linkedCount: 0,
    });

    const projectA = ProjectId.make("p1");
    const projectB = ProjectId.make("p2");
    expect(
      classifyIssueTrackerStatus(connected, {
        [projectA]: { tracker: linearKind, scope: "ENG" },
        [projectB]: { tracker: linearKind, scope: "APP" },
      }),
    ).toEqual({
      status: "linked",
      tone: "ready",
      linkedCount: 2,
    });
  });
});
