/**
 * [INPUT]: welcomePage.logic's agent states and ServerProvider fields (including setup capabilities).
 * [OUTPUT]: resolveAgentAction — the one button an agent row shows, its tone, and what the button opens (turnOn, guided, setup, terminal, or manual).
 * [POS]: apps/web/src/bottega/onboarding's rule for agent rows; WelcomePage's AgentsSection and AgentSetupDialog read it.
 * [PROTOCOL]: Update this header when making changes.
 */
import { isProviderAvailable, type ServerProvider } from "@t3tools/contracts/server";
import type { ServerSettings } from "@t3tools/contracts/settings";

import {
  codexNeedsSetup,
  isBrokenCli,
  isBrokenVersion,
  welcomeAgentState,
} from "../../onboarding/welcomePage.logic";

type ComputerSettings = Pick<ServerSettings, "providerInstances" | "projectSettingsOverrides">;

// Bottega can install and sign in to these from its own terminal.
const TERMINAL_DRIVERS = ["codex", "claudeAgent"] as const;
type TerminalDriver = (typeof TERMINAL_DRIVERS)[number];
export const isTerminalDriver = (driver: string): driver is TerminalDriver =>
  (TERMINAL_DRIVERS as ReadonlyArray<string>).includes(driver);

export type AgentActionLabel = "turnOn" | "setUp" | "install" | "signIn" | "update" | "fix";

export type AgentAction = {
  readonly label: AgentActionLabel;
  // The button's color and icon: neutral, a step left to take, or something broken.
  readonly tone: "none" | "warn" | "err";
  /**
   * turnOn: saves at once. guided: unified in-app install & sign-in dialog. setup: managed Codex's
   * own ChatGPT setup card. terminal: runs `command` in a terminal. manual: Bottega cannot do it,
   * so the dialog shows the reason and Check again.
   */
  readonly opens: "turnOn" | "guided" | "setup" | "terminal" | "manual";
  // For `terminal`: sign in with the agent's login command, else install (also updates).
  readonly command?: "login" | "install";
};

/** The action for an agent row, or null when the row shows Ready or Checking instead. */
export function resolveAgentAction(
  provider: ServerProvider,
  settings: ComputerSettings | null | undefined,
): AgentAction | null {
  const state = welcomeAgentState(provider, settings);
  if (state === "ready" || state === "checking") return null;
  if (state === "disabled") return { label: "turnOn", tone: "none", opens: "turnOn" };
  const terminal = isTerminalDriver(provider.driver);
  // Installing again over a broken version updates it.
  if (isBrokenVersion(provider)) {
    return terminal
      ? { label: "update", tone: "warn", opens: "terminal", command: "install" }
      : { label: "update", tone: "warn", opens: "manual" };
  }
  // Managed Codex keeps its dedicated ChatGPT setup dialog.
  if (codexNeedsSetup(provider, settings)) {
    return {
      label: "setUp",
      tone: state === "attention" ? "err" : state === "signIn" ? "warn" : "none",
      opens: "setup",
    };
  }
  if (state === "install") {
    if (provider.setup?.canInstall) {
      return { label: "setUp", tone: "none", opens: "guided" };
    }
    return terminal
      ? { label: "install", tone: "none", opens: "terminal", command: "install" }
      : { label: "install", tone: "none", opens: "manual" };
  }
  if (state === "signIn") {
    if (provider.setup?.canAuthenticate) {
      return { label: "signIn", tone: "warn", opens: "guided" };
    }
    return terminal
      ? { label: "signIn", tone: "warn", opens: "terminal", command: "login" }
      : { label: "signIn", tone: "warn", opens: "manual" };
  }
  // An installed Antigravity that isn't authenticated yet can recover through guided sign-in.
  if (
    provider.driver === "antigravity" &&
    provider.setup?.canAuthenticate &&
    provider.auth.status !== "authenticated" &&
    isProviderAvailable(provider)
  ) {
    return { label: "setUp", tone: "err", opens: "guided" };
  }
  // A CLI that is installed but cannot start is installed again.
  return terminal && isBrokenCli(provider)
    ? { label: "fix", tone: "err", opens: "terminal", command: "install" }
    : { label: "fix", tone: "err", opens: "manual" };
}
